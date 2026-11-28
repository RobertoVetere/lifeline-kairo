/**
 * Fuzzer, balance simulator and tick benchmark for real-time games (`RealtimeDefinition`).
 *
 * Fuzzer: every tick each seat issues random commands (`sampleActions`, with probability `actionRate`) or its bot's,
 * and the loop checks at EVERY tick:
 * - validity:     every command a bot or `sampleActions` produces passes `validate`.
 * - purity:       `step` does not mutate its input state or inputs (they are frozen first).
 * - determinism:  the same tick on the same state with the same inputs gives the same state and events.
 * - json:         state (every `checkEvery` ticks), events and views are plain JSON.
 * - bounded:      the state never grows beyond `maxStateBytes` serialized, nor a tick beyond `maxEventsPerTick` events.
 * - termination:  the match has a result before `maxTicks` (turn off with `endless` for sandbox games) and the winners
 *                 are valid seats.
 * - progress:     the world (`progressKey`, by default the state without `rng` and `tick`) never stays identical for
 *                 `stallTicks` ticks in a row while no seat can issue a command (several `sampleActions` tries
 *                 per seat). Games with other clocks in their state pass a `progressKey` that leaves them out.
 * plus the game's own invariants. Stops at the first failure and returns a replay that reproduces it.
 */

import {
  deepEqual,
  deepFreeze,
  findNonJson,
  playRealtimeMatch,
  realtimeBotPolicy,
  realtimeRandomPolicy,
  Rng,
  seedRng,
  sortInputs,
  stableStringify,
  stepChecked,
  type RealtimeDefinition,
  type RealtimePlayOptions,
  type RealtimePolicy,
  type RealtimeReplay,
  type TickInput,
  type TimedInput,
} from '@presepe/core'
import { distribution, type SimReport } from './simulate.ts'

export interface RealtimeInvariantContext<S, A, E> {
  readonly prev: S
  readonly state: S
  readonly tick: number
  readonly inputs: readonly TickInput<A>[]
  readonly events: readonly E[]
}

/** Returns a message if something is wrong; null or nothing if all is fine. */
export type RealtimeInvariant<S, A, E> = (ctx: RealtimeInvariantContext<S, A, E>) => string | null | undefined | void

export interface RealtimeFuzzChecks {
  validity?: boolean
  purity?: boolean
  determinism?: boolean
  json?: boolean
  bounded?: boolean
  termination?: boolean
  progress?: boolean
}

export interface RealtimeFuzzOptions<S, A, E, C> {
  readonly matches?: number
  readonly seed?: number | string
  readonly config?: C | ((rng: Rng) => C)
  /** Tick cap per match (default: 10 minutes of game time). */
  readonly maxTicks?: number
  /** Probability that a seat plays randomly instead of with the bot (default 0.7). */
  readonly randomShare?: number
  /** Probability per tick that a random seat issues commands (default 0.1 ≈ 2 commands/s at 20 Hz). */
  readonly actionRate?: number
  /** Sandbox games without an end: do not require a result before `maxTicks`. */
  readonly endless?: boolean
  /** Serialized state size limit in bytes (default 512 KiB). */
  readonly maxStateBytes?: number
  /** Events per tick limit (default 1000). */
  readonly maxEventsPerTick?: number
  /** Ticks of identical state with nobody able to act that count as stuck (default 30 s). */
  readonly stallTicks?: number
  /** Expensive whole-state checks (json, size) run every this many ticks (default: once per game second). */
  readonly checkEvery?: number
  /** What counts as "the world changed" for `progress` (default: the state without its `rng` and `tick` fields). */
  readonly progressKey?: (state: S) => unknown
  readonly invariants?: Readonly<Record<string, RealtimeInvariant<S, A, E>>>
  readonly checks?: RealtimeFuzzChecks
}

export interface RealtimeFuzzFailure<A, C> {
  readonly check: string
  readonly message: string
  readonly match: number
  readonly tick: number
  /** Replay up to the tick that broke the invariant (included). */
  readonly replay: RealtimeReplay<A, C>
}

export interface RealtimeFuzzReport<A, C> {
  readonly gameId: string
  readonly matches: number
  readonly ticks: number
  readonly failure: RealtimeFuzzFailure<A, C> | null
}

class Broken extends Error {
  readonly check: string
  /** Tick the failure belongs to, when it is not the tick being run. */
  readonly tickOf: number | undefined
  constructor(check: string, message: string, tickOf?: number) {
    super(message)
    this.check = check
    this.tickOf = tickOf
  }
}

/** Default `progressKey`: the state without its randomness and tick counter (they change even in a frozen world). */
function defaultProgressKey(state: unknown): unknown {
  if (state === null || typeof state !== 'object' || Array.isArray(state)) return state
  const { rng: _rng, tick: _tick, ...world } = state as Record<string, unknown>
  return world
}

/** Tries to sample a command for each seat; random sampling may come back empty by chance, so try a few times. */
const SAMPLE_TRIES = 8

/** Runs the real-time fuzzer. */
export function fuzzRealtime<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options: RealtimeFuzzOptions<S, A, E, C> = {},
): RealtimeFuzzReport<A, C> {
  const matches = options.matches ?? 200
  const baseSeed = options.seed ?? 'fuzz'
  const maxTicks = options.maxTicks ?? game.tickRate * 600
  const randomShare = options.randomShare ?? 0.7
  const actionRate = options.actionRate ?? 0.1
  const maxStateBytes = options.maxStateBytes ?? 512 * 1024
  const maxEvents = options.maxEventsPerTick ?? 1000
  const stallTicks = options.stallTicks ?? game.tickRate * 30
  const checkEvery = Math.max(1, options.checkEvery ?? game.tickRate)
  const on = { validity: true, purity: true, determinism: true, json: true, bounded: true, termination: true, progress: true, ...options.checks }
  const invariants = Object.entries(options.invariants ?? {})
  const progressKey = options.progressKey ?? defaultProgressKey
  const bot = realtimeBotPolicy(game)
  const random = realtimeRandomPolicy(game, actionRate)
  let totalTicks = 0

  for (let m = 0; m < matches; m++) {
    const seed = `${String(baseSeed)}:${m}`
    const meta = new Rng(seedRng(`meta:${seed}`))
    const config = typeof options.config === 'function' ? (options.config as (rng: Rng) => C)(meta) : (options.config ?? game.defaultConfig)
    const recorded: TimedInput<A>[] = []
    let tick = 0
    let inTick = false
    const fail = (check: string, message: string, at?: number): RealtimeFuzzReport<A, C> => ({
      gameId: game.id,
      matches: m + 1,
      ticks: totalTicks,
      failure: {
        check,
        message,
        match: m,
        tick: at ?? tick,
        replay: { gameId: game.id, version: game.version, config, seed, ticks: inTick ? tick + 1 : tick, inputs: recorded.slice() },
      },
    })

    try {
      let state = game.setup(config, seed)
      const seats = game.playerCount(state)
      const policies: RealtimePolicy<S, A>[] = Array.from({ length: seats }, () => (meta.chance(randomShare) ? random : bot))
      checkWhole(game, state, seats, on, maxStateBytes, 0)
      let stall = 0

      while (game.result(state) === null) {
        if (tick >= maxTicks) {
          if (on.termination && !options.endless) throw new Broken('termination', `the match has no result after ${maxTicks} ticks`)
          break
        }
        inTick = true
        const issued: TickInput<A>[] = []
        for (let player = 0; player < seats; player++) {
          for (const action of (policies[player] as RealtimePolicy<S, A>)({ state, player, tick, rng: meta })) issued.push({ player, action })
        }
        const inputs = sortInputs(issued)
        // Recorded before validating, so the failure replay contains the offending command and reproduces the error
        for (const input of inputs) recorded.push({ tick, ...input })
        if (on.validity) {
          for (const { player, action } of inputs) {
            const reason = game.validate(state, player, action)
            if (reason !== null) throw new Broken('validity', `a ${policies[player] === bot ? 'bot' : 'sampleActions'} command of player ${player} is not valid (${reason}): ${stableStringify(action)}`)
          }
        }

        const prev = on.purity ? deepFreeze(state) : state
        const frozenInputs = on.purity ? deepFreeze(inputs) : inputs
        const out = stepChecked(game, prev, tick, frozenInputs)
        if (on.determinism) {
          const again = game.step(prev, tick, frozenInputs)
          if (!deepEqual(again.state, out.state) || !deepEqual(again.events, out.events)) {
            throw new Broken('determinism', 'the same tick on the same state gave different results (Math.random, clock or global state?)')
          }
        }
        if (on.bounded && out.events.length > maxEvents) {
          throw new Broken('bounded', `${out.events.length} events in one tick (limit ${maxEvents})`)
        }
        if (on.json) {
          const bad = findNonJson(out.events)
          if (bad) throw new Broken('json', `events are not serializable at ${bad}`)
        }
        for (const [name, inv] of invariants) {
          const msg = inv({ prev, state: out.state, tick, inputs, events: out.events })
          if (msg) throw new Broken(name, msg)
        }
        if (on.progress) {
          stall = deepEqual(progressKey(prev), progressKey(out.state)) ? stall + 1 : 0
          if (stall >= stallTicks && !anyoneCanAct(game, out.state, seats, meta)) {
            throw new Broken('progress', `the state has not changed for ${stall} ticks and no seat can issue a command: the match is stuck`)
          }
        }
        state = out.state
        tick++
        totalTicks++
        inTick = false
        // Whole-state checks look at the state after tick `tick - 1`: report that tick if they fail
        if (tick % checkEvery === 0) checkWhole(game, state, seats, on, maxStateBytes, tick - 1)
      }
      checkWhole(game, state, seats, on, maxStateBytes, Math.max(0, tick - 1))
    } catch (err) {
      if (err instanceof Broken) {
        return fail(err.check, err.message, err.tickOf)
      }
      const e = err as Error
      if (on.purity && e instanceof TypeError && /read.only|frozen|not extensible|Cannot (assign|add|delete)/i.test(e.message)) {
        return fail('purity', `step mutates its input state or inputs: ${e.message}`)
      }
      return fail('exception', `${e.name}: ${e.message}\n${(e.stack ?? '').split('\n').slice(1, 6).join('\n')}`)
    }
  }
  return { gameId: game.id, matches, ticks: totalTicks, failure: null }
}

function anyoneCanAct<S, A, E, C, V>(game: RealtimeDefinition<S, A, E, C, V>, state: S, seats: number, rng: Rng): boolean {
  if (!game.sampleActions) return true // cannot tell: do not accuse the game
  for (let p = 0; p < seats; p++) {
    for (let t = 0; t < SAMPLE_TRIES; t++) if (game.sampleActions(state, p, rng).length > 0) return true
  }
  return false
}

function checkWhole<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  state: S,
  seats: number,
  on: Required<RealtimeFuzzChecks>,
  maxStateBytes: number,
  tick: number,
): void {
  if (on.json) {
    const bad = findNonJson(state)
    if (bad) throw new Broken('json', `state is not serializable at ${bad} (tick ${tick})`, tick)
    if (game.view) {
      for (let p = 0; p < seats; p++) {
        const vbad = findNonJson(game.view(state, p))
        if (vbad) throw new Broken('json', `view of player ${p} is not serializable at ${vbad}`, tick)
      }
    }
  }
  if (on.bounded) {
    const bytes = stableStringify(state).length
    if (bytes > maxStateBytes) throw new Broken('bounded', `state is ${bytes} bytes at tick ${tick} (limit ${maxStateBytes}): does it grow without bound?`, tick)
  }
  const result = game.result(state)
  if (on.termination && result) {
    for (const w of result.winners) {
      if (!Number.isInteger(w) || w < 0 || w >= seats) throw new Broken('termination', `winner ${w} is not a valid seat`, tick)
    }
  }
}

/** Readable real-time fuzzer report, with the replay ready to paste into a test. */
export function formatRealtimeFuzzReport<A, C>(r: RealtimeFuzzReport<A, C>): string {
  if (!r.failure) return `Fuzzer of ${r.gameId}: ${r.matches} matches, ${r.ticks} ticks, no failures ✓`
  const f = r.failure
  return [
    `Fuzzer of ${r.gameId}: FAILURE in match ${f.match}, tick ${f.tick} [${f.check}]`,
    `  ${f.message}`,
    `  Replay (${f.replay.ticks} ticks, ${f.replay.inputs.length} commands, seed ${String(f.replay.seed)}):`,
    `  ${stableStringify(f.replay)}`,
  ].join('\n')
}

export interface RealtimeSimulateOptions<S, A, C> {
  readonly matches?: number
  readonly config?: C
  readonly seed?: number | string
  readonly policies?: RealtimePlayOptions<S, A, C>['policies']
  readonly maxTicks?: number
}

/** Balance simulator for real-time games. `steps` in the report are ticks per match; `tickRate` converts to seconds. */
export function simulateRealtime<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options: RealtimeSimulateOptions<S, A, C> = {},
): SimReport {
  const matches = options.matches ?? 500
  const seed = options.seed ?? 'sim'
  const ticks: number[] = []
  const reasons: Record<string, number> = {}
  let wins: number[] = []
  let truncated = 0
  let noWinner = 0
  for (let i = 0; i < matches; i++) {
    const rec = playRealtimeMatch(game, {
      seed: `${String(seed)}:${i}`,
      ...(options.config !== undefined ? { config: options.config } : {}),
      ...(options.policies !== undefined ? { policies: options.policies } : {}),
      ...(options.maxTicks !== undefined ? { maxTicks: options.maxTicks } : {}),
    })
    const seats = game.playerCount(rec.finalState)
    if (wins.length < seats) wins = wins.concat(Array(seats - wins.length).fill(0))
    if (rec.truncated || !rec.result) {
      truncated++
      continue
    }
    ticks.push(rec.ticks)
    reasons[rec.result.reason] = (reasons[rec.result.reason] ?? 0) + 1
    if (rec.result.winners.length === 0) noWinner++
    for (const w of rec.result.winners) wins[w] = (wins[w] ?? 0) + 1
  }
  return {
    gameId: game.id,
    config: options.config ?? game.defaultConfig,
    matches,
    truncated,
    steps: distribution(ticks),
    tickRate: game.tickRate,
    winRateBySeat: wins.map((w) => w / matches),
    noWinner,
    reasons,
  }
}

export interface TickBenchOptions<S, A, C> {
  readonly config?: C
  readonly seed?: number | string
  /** Measured ticks (default 2000), after `warmup` unmeasured ones (default 200). */
  readonly ticks?: number
  readonly warmup?: number
  /** Who issues commands (default: the game's bots, plus random commands so orders keep flowing). */
  readonly policies?: readonly RealtimePolicy<S, A>[]
}

export interface TickBenchReport {
  readonly gameId: string
  readonly config: unknown
  readonly ticks: number
  /** Milliseconds per tick (step only, policies excluded). */
  readonly ms: { readonly mean: number; readonly p50: number; readonly p99: number; readonly max: number }
  /** Share of one tick's period the step takes (mean ms × tickRate / 1000). */
  readonly budgetShare: number
}

/**
 * Measures the cost of `step` in this JavaScript engine. Restarts the match if it ends.
 * Node numbers are a floor: re-measure on the headset once there is a scene (docs/guides/realtime.md).
 */
export function benchRealtime<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options: TickBenchOptions<S, A, C> = {},
): TickBenchReport {
  const config = options.config ?? game.defaultConfig
  const total = options.ticks ?? 2000
  const warmup = options.warmup ?? 200
  const rng = new Rng(seedRng(`bench:${String(options.seed ?? 'bench')}`))
  const bot = realtimeBotPolicy(game)
  const random = realtimeRandomPolicy(game, 0.3)
  let restarts = 0
  let state = game.setup(config, options.seed ?? 'bench')
  const seats = game.playerCount(state)
  const policies = options.policies ?? Array.from({ length: seats }, (_, p) => (p % 2 === 0 ? bot : random))
  const samples: number[] = []
  let tick = 0
  for (let i = 0; i < warmup + total; i++) {
    if (game.result(state) !== null) {
      state = game.setup(config, `${String(options.seed ?? 'bench')}:${++restarts}`)
      tick = 0
    }
    const issued: TickInput<A>[] = []
    for (let player = 0; player < seats; player++) {
      for (const action of (policies[player] ?? bot)({ state, player, tick, rng })) issued.push({ player, action })
    }
    const inputs = sortInputs(issued)
    const t0 = performance.now()
    state = game.step(state, tick, inputs).state
    const dt = performance.now() - t0
    if (i >= warmup) samples.push(dt)
    tick++
  }
  const d = distribution(samples)
  const sorted = samples.slice().sort((a, b) => a - b)
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(0.99 * sorted.length))] ?? 0
  return {
    gameId: game.id,
    config,
    ticks: total,
    ms: { mean: d.mean, p50: d.p50, p99, max: d.max },
    budgetShare: (d.mean * game.tickRate) / 1000,
  }
}

/** Readable benchmark report. */
export function formatTickBench(r: TickBenchReport): string {
  const f = (x: number) => x.toFixed(3)
  return `Tick cost of ${r.gameId} ${JSON.stringify(r.config)}: ${r.ticks} ticks · mean ${f(r.ms.mean)} ms · p50 ${f(r.ms.p50)} · p99 ${f(r.ms.p99)} · max ${f(r.ms.max)} · ${(r.budgetShare * 100).toFixed(2)}% of the tick period`
}
