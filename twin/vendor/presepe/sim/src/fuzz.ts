/**
 * Rules fuzzer: thousands of matches with players doing random things (mixed with bots), checking at EVERY step
 * the contract invariants and the game's own invariants.
 *
 * Built-in invariants (each can be turned off in `checks`):
 * - turn:         toAct is null ⇔ result is not null; whoever is to act is a valid seat.
 * - progress:     while the match goes on, whoever is to act has at least one legal action (nobody gets stuck).
 * - outOfTurn:    players who are not to act have no legal actions.
 * - purity:       `apply` does not mutate its input state (it is frozen before applying).
 * - determinism:  applying the same action twice gives the same state and the same events.
 * - json:         state, events and views are plain JSON (they can be saved and sent over the network).
 * - termination:  the match ends before `maxSteps` and the winners are valid seats.
 *
 * Stops at the first failure and returns a minimal replay that reproduces it.
 */

import {
  botPolicy,
  deepEqual,
  deepFreeze,
  findNonJson,
  randomPolicy,
  Rng,
  seedRng,
  stableStringify,
  type GameDefinition,
  type PlayerId,
  type Policy,
  type RecordedAction,
  type Replay,
} from '@presepe/core'

export interface InvariantContext<S, A, E> {
  readonly prev: S
  readonly state: S
  readonly player: PlayerId
  readonly action: A
  readonly events: readonly E[]
  readonly step: number
}

/** Returns a message if something is wrong; null or nothing if all is fine. */
export type Invariant<S, A, E> = (ctx: InvariantContext<S, A, E>) => string | null | undefined | void

export interface FuzzChecks {
  turn?: boolean
  progress?: boolean
  outOfTurn?: boolean
  purity?: boolean
  determinism?: boolean
  json?: boolean
  termination?: boolean
}

export interface FuzzOptions<S, A, E, C> {
  readonly matches?: number
  readonly seed?: number | string
  /** Fixed configuration, or a function that draws one per match (e.g. number of players). */
  readonly config?: C | ((rng: Rng) => C)
  readonly maxSteps?: number
  /** Probability that each seat plays randomly instead of with the bot (default 0.7). */
  readonly randomShare?: number
  /** The game's own named invariants. */
  readonly invariants?: Readonly<Record<string, Invariant<S, A, E>>>
  readonly checks?: FuzzChecks
}

export interface FuzzFailure<A, C> {
  readonly check: string
  readonly message: string
  readonly match: number
  readonly step: number
  /** Replay up to the action that broke the invariant (included). */
  readonly replay: Replay<A, C>
}

export interface FuzzReport<A, C> {
  readonly gameId: string
  readonly matches: number
  readonly steps: number
  readonly failure: FuzzFailure<A, C> | null
}

class InvariantBroken extends Error {
  readonly check: string
  constructor(check: string, message: string) {
    super(message)
    this.check = check
  }
}

export function fuzz<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  options: FuzzOptions<S, A, E, C> = {},
): FuzzReport<A, C> {
  const matches = options.matches ?? 500
  const baseSeed = options.seed ?? 'fuzz'
  const maxSteps = options.maxSteps ?? 10_000
  const randomShare = options.randomShare ?? 0.7
  const on = { turn: true, progress: true, outOfTurn: true, purity: true, determinism: true, json: true, termination: true, ...options.checks }
  const invariants = Object.entries(options.invariants ?? {})
  const bot = botPolicy(game)
  let totalSteps = 0

  for (let m = 0; m < matches; m++) {
    const seed = `${String(baseSeed)}:${m}`
    const meta = new Rng(seedRng(`meta:${seed}`))
    const config = typeof options.config === 'function' ? (options.config as (rng: Rng) => C)(meta) : (options.config ?? game.defaultConfig)
    const actions: RecordedAction<A>[] = []
    let step = 0
    const fail = (check: string, message: string): FuzzReport<A, C> => ({
      gameId: game.id,
      matches: m + 1,
      steps: totalSteps,
      failure: { check, message, match: m, step, replay: { gameId: game.id, version: game.version, config, seed, actions: actions.slice() } },
    })

    try {
      let state = game.setup(config, seed)
      const seats = game.playerCount(state)
      const policies: Policy<S, A>[] = Array.from({ length: seats }, () =>
        meta.chance(randomShare) ? (randomPolicy as Policy<S, A>) : bot,
      )
      checkState(game, state, seats, on, step)

      for (;;) {
        const player = game.toAct(state)
        if (player === null) break
        if (step >= maxSteps) {
          if (on.termination) throw new InvariantBroken('termination', `the match does not end within ${maxSteps} steps`)
          break
        }
        const legal = game.legalActions(state, player)
        const action = (policies[player] ?? bot)({ state, player, legal, rng: meta })
        actions.push({ player, action })

        const prev = on.purity ? deepFreeze(state) : state
        const out = game.apply(prev, player, action)
        if (on.determinism) {
          const again = game.apply(prev, player, action)
          if (!deepEqual(again.state, out.state) || !deepEqual(again.events, out.events)) {
            throw new InvariantBroken('determinism', 'the same action on the same state gave different results (Math.random, clock or global state?)')
          }
        }
        if (on.json) {
          const bad = findNonJson(out.events)
          if (bad) throw new InvariantBroken('json', `events are not serializable at ${bad}`)
        }
        state = out.state
        step++
        totalSteps++
        checkState(game, state, seats, on, step)
        for (const [name, inv] of invariants) {
          const msg = inv({ prev, state, player, action, events: out.events, step })
          if (msg) throw new InvariantBroken(name, msg)
        }
      }
    } catch (err) {
      if (err instanceof InvariantBroken) return fail(err.check, err.message)
      const e = err as Error
      // A TypeError from writing to a frozen object = apply mutates its input
      if (on.purity && e instanceof TypeError && /read.only|frozen|not extensible|Cannot (assign|add|delete)/i.test(e.message)) {
        return fail('purity', `apply mutates its input state: ${e.message}`)
      }
      return fail('exception', `${e.name}: ${e.message}\n${(e.stack ?? '').split('\n').slice(1, 6).join('\n')}`)
    }
  }
  return { gameId: game.id, matches, steps: totalSteps, failure: null }
}

function checkState<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  state: S,
  seats: number,
  on: Required<FuzzChecks>,
  step: number,
): void {
  const turn = game.toAct(state)
  const result = game.result(state)
  if (on.turn) {
    if ((turn === null) !== (result !== null)) {
      throw new InvariantBroken('turn', `toAct=${String(turn)} but result=${result ? 'over' : 'null'} (they must agree)`)
    }
    if (turn !== null && (!Number.isInteger(turn) || turn < 0 || turn >= seats)) {
      throw new InvariantBroken('turn', `toAct=${turn} is not a valid seat (0..${seats - 1})`)
    }
  }
  if (on.progress && turn !== null && game.legalActions(state, turn).length === 0) {
    throw new InvariantBroken('progress', `player ${turn} is to act and has no legal action: the match is stuck`)
  }
  if (on.outOfTurn) {
    for (let p = 0; p < seats; p++) {
      if (p !== turn && game.legalActions(state, p).length > 0) {
        throw new InvariantBroken('outOfTurn', `player ${p} has legal actions without being the one to act`)
      }
    }
  }
  if (on.termination && result) {
    for (const w of result.winners) {
      if (!Number.isInteger(w) || w < 0 || w >= seats) throw new InvariantBroken('termination', `winner ${w} is not a valid seat`)
    }
  }
  if (on.json) {
    const bad = findNonJson(state)
    if (bad) throw new InvariantBroken('json', `state is not serializable at ${bad} (step ${step})`)
    if (game.view) {
      for (let p = 0; p < seats; p++) {
        const vbad = findNonJson(game.view(state, p))
        if (vbad) throw new InvariantBroken('json', `view of player ${p} is not serializable at ${vbad}`)
      }
    }
  }
}

/** Readable fuzzer report, with the replay ready to paste into a test. */
export function formatFuzzReport<A, C>(r: FuzzReport<A, C>): string {
  if (!r.failure) return `Fuzzer of ${r.gameId}: ${r.matches} matches, ${r.steps} steps, no failures ✓`
  const f = r.failure
  return [
    `Fuzzer of ${r.gameId}: FAILURE in match ${f.match}, step ${f.step} [${f.check}]`,
    `  ${f.message}`,
    `  Replay (${f.replay.actions.length} actions, seed ${String(f.replay.seed)}):`,
    `  ${stableStringify(f.replay)}`,
  ].join('\n')
}
