/**
 * The real-time game contract: deterministic fixed-step simulation.
 *
 * A real-time game is a pure function of time steps: (state, tick, inputs of this tick) → (new state, events).
 * Several players (and their units) act in the same tick; NPCs, patrols and physics advance inside `step`.
 * Time is counted in ticks at a fixed rate (`tickRate`, ticks per second), never in wall-clock time, so a match is
 * reproduced exactly from its seed and its list of (tick, player, action).
 *
 * Rules (on top of the turn-based ones: plain JSON state, randomness only through `state.rng`, events carry no logic):
 * - `step` is called once per tick with tick = 0, 1, 2… and must not mutate its inputs.
 * - The inputs of a tick arrive in canonical order (`sortInputs`): by player, then in arrival order. Rules may rely on it.
 * - `validate` decides whether a command is acceptable for the state it will be applied to; `step` only receives
 *   validated commands (use `stepChecked` at the edges). Each command is validated alone against the state before
 *   the tick, so `step` must still resolve commands that are valid one by one but conflict together (two orders for
 *   the same unit, two units into one cell) with a fixed rule.
 * - Pause, planning and frame interpolation belong to the shell (`@presepe/loop`); the rules know nothing about them.
 */

import { IllegalActionError, type MatchResult, type PlayerId, type Step } from './game.ts'
import { Rng, seedRng } from './rng.ts'
import { stableStringify } from './stable.ts'

/** One command issued by a player for a tick. Units are addressed inside `action`. */
export interface TickInput<A> {
  readonly player: PlayerId
  readonly action: A
}

/** A recorded command: in which tick it was applied, who issued it and what it was. */
export interface TimedInput<A> extends TickInput<A> {
  readonly tick: number
}

export interface RealtimeDefinition<S, A, E = never, C = undefined, V = S> {
  /** Discriminates real-time games from turn-based ones. */
  readonly kind: 'realtime'
  /** Stable game identifier (kebab-case). */
  readonly id: string
  /** Rules version. Bump it when a change invalidates old replays. */
  readonly version: number
  /** Default configuration. */
  readonly defaultConfig: C
  /** Simulation ticks per second (typically 20–30). Fixed for the whole match. */
  readonly tickRate: number

  /** Initial state (tick 0 has not run yet). Must store the randomness state: `rng: seedRng(seed)`. */
  setup(config: C, seed: number | string): S
  /** Number of seats in the match. */
  playerCount(state: S): number
  /** Advances one tick with this tick's validated inputs, in canonical order. Does not mutate `state`. */
  step(state: S, tick: number, inputs: readonly TickInput<A>[]): Step<S, E>
  /** Null if `player` may issue `action` now; otherwise a readable reason. */
  validate(state: S, player: PlayerId, action: A): string | null
  /** Result, or null while the match goes on. */
  result(state: S): MatchResult | null

  /** What a player can see. Defaults to the whole state. */
  view?(state: S, player: PlayerId): V
  /** Bot: the commands a seat issues this tick (usually none). Uses `rng`, independent from the rules' randomness. */
  bot?(state: S, player: PlayerId, tick: number, rng: Rng): readonly A[]
  /** Valid commands chosen at random, for random play and the fuzzer (may be empty). */
  sampleActions?(state: S, player: PlayerId, rng: Rng): readonly A[]
}

/** Type helper: `export const game = defineRealtimeGame({...})` infers S, A, E, C and V. */
export function defineRealtimeGame<S, A, E = never, C = undefined, V = S>(
  game: RealtimeDefinition<S, A, E, C, V>,
): RealtimeDefinition<S, A, E, C, V> {
  return game
}

/** Is `game` a real-time game? (Turn-based games have no `kind`.) */
export function isRealtime(game: object): game is RealtimeDefinition<unknown, unknown, unknown, unknown, unknown> {
  return (game as { kind?: unknown }).kind === 'realtime'
}

/**
 * Canonical order of a tick's inputs: by player ascending, keeping each player's arrival order.
 * Arrival interleaving between players (e.g. over the network) therefore never changes the outcome.
 */
export function sortInputs<A>(inputs: readonly TickInput<A>[]): TickInput<A>[] {
  return inputs
    .map((input, i) => ({ input, i }))
    .sort((a, b) => a.input.player - b.input.player || a.i - b.i)
    .map((x) => ({ player: x.input.player, action: x.input.action }))
}

/**
 * Validates every input against `state` and runs one tick with them in canonical order.
 * Throws `IllegalActionError` on the first invalid command. Once the match is over, time no longer passes: the state
 * comes back unchanged. This is what the multiplayer server uses.
 */
export function stepChecked<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  state: S,
  tick: number,
  inputs: readonly TickInput<A>[],
): Step<S, E> {
  if (game.result(state) !== null) {
    const first = inputs[0]
    if (first) throw new IllegalActionError(game.id, first.player, first.action, 'the match is over')
    return { state, events: [] }
  }
  const seats = game.playerCount(state)
  for (const { player, action } of inputs) {
    if (!Number.isInteger(player) || player < 0 || player >= seats) {
      throw new IllegalActionError(game.id, player, action, `player ${player} is not a seat (0..${seats - 1})`)
    }
    const reason = game.validate(state, player, action)
    if (reason !== null) throw new IllegalActionError(game.id, player, action, `${reason}: ${stableStringify(action)}`)
  }
  return game.step(state, tick, sortInputs(inputs))
}

/** Everything needed to reproduce a real-time match exactly. */
export interface RealtimeReplay<A, C> {
  readonly gameId: string
  readonly version: number
  readonly config: C
  readonly seed: number | string
  /** Ticks run (inputs only cover some of them; time also passes without inputs). */
  readonly ticks: number
  /** Commands in tick order (and canonical order inside a tick). */
  readonly inputs: readonly TimedInput<A>[]
}

export interface RealtimeMatchRecord<A, C> extends RealtimeReplay<A, C> {
  readonly result: MatchResult | null
  /** true if cut by `maxTicks` before a result. */
  readonly truncated: boolean
}

/** Context a real-time policy receives every tick. */
export interface RealtimePolicyContext<S> {
  readonly state: S
  readonly player: PlayerId
  readonly tick: number
  readonly rng: Rng
}

/** Chooses the commands a seat issues this tick (usually none). Every command must be valid. */
export type RealtimePolicy<S, A> = (ctx: RealtimePolicyContext<S>) => readonly A[]

/** Uses the game's bot; issues nothing if it has none. */
export function realtimeBotPolicy<S, A, E, C, V>(game: RealtimeDefinition<S, A, E, C, V>): RealtimePolicy<S, A> {
  return (ctx) => (game.bot ? game.bot(ctx.state, ctx.player, ctx.tick, ctx.rng) : [])
}

/** Random play: with probability `rate` per tick, issues the game's `sampleActions`. */
export function realtimeRandomPolicy<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  rate = 0.1,
): RealtimePolicy<S, A> {
  return (ctx) => (game.sampleActions && ctx.rng.chance(rate) ? game.sampleActions(ctx.state, ctx.player, ctx.rng) : [])
}

export interface RealtimePlayOptions<S, A, C> {
  readonly config?: C
  readonly seed: number | string
  /** Policy per seat. Defaults to the game's bot for everyone. */
  readonly policies?: readonly RealtimePolicy<S, A>[] | ((player: PlayerId) => RealtimePolicy<S, A>)
  /** Tick cap (default: 10 minutes of game time). */
  readonly maxTicks?: number
}

/** Plays a whole real-time match with policies and returns its record (replayable with `replayRealtime`). */
export function playRealtimeMatch<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options: RealtimePlayOptions<S, A, C>,
): RealtimeMatchRecord<A, C> & { readonly finalState: S } {
  const config = options.config ?? game.defaultConfig
  const maxTicks = options.maxTicks ?? game.tickRate * 600
  const fallback = realtimeBotPolicy(game)
  const policies = options.policies
  const policyFor: (p: PlayerId) => RealtimePolicy<S, A> =
    typeof policies === 'function' ? policies : (p) => policies?.[p] ?? fallback
  const policyRng = new Rng(seedRng(`policy:${String(options.seed)}`))

  let state = game.setup(config, options.seed)
  const seats = game.playerCount(state)
  const inputs: TimedInput<A>[] = []
  let tick = 0
  while (game.result(state) === null && tick < maxTicks) {
    const issued: TickInput<A>[] = []
    for (let player = 0; player < seats; player++) {
      for (const action of policyFor(player)({ state, player, tick, rng: policyRng })) issued.push({ player, action })
    }
    const ordered = sortInputs(issued)
    state = stepChecked(game, state, tick, ordered).state
    for (const input of ordered) inputs.push({ tick, ...input })
    tick++
  }
  const result = game.result(state)
  return {
    gameId: game.id,
    version: game.version,
    config,
    seed: options.seed,
    ticks: tick,
    inputs,
    result,
    truncated: result === null,
    finalState: state,
  }
}

/**
 * Reproduces a recorded real-time match: runs `rep.ticks` ticks feeding each recorded command in its tick.
 * Checks version, tick order and validity of every command, so it also works as a regression test.
 */
export function replayRealtime<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  rep: RealtimeReplay<A, C>,
): { readonly state: S; readonly events: readonly E[]; readonly result: MatchResult | null } {
  if (rep.gameId !== game.id) throw new Error(`Replay of '${rep.gameId}', not of '${game.id}'`)
  if (rep.version !== game.version) {
    throw new Error(`Replay recorded with rules version ${rep.version}; the game is at version ${game.version}`)
  }
  let state = game.setup(rep.config, rep.seed)
  const events: E[] = []
  let next = 0
  for (let tick = 0; tick < rep.ticks; tick++) {
    const batch: TickInput<A>[] = []
    while (next < rep.inputs.length && (rep.inputs[next] as TimedInput<A>).tick === tick) {
      const { player, action } = rep.inputs[next] as TimedInput<A>
      batch.push({ player, action })
      next++
    }
    const out = stepChecked(game, state, tick, batch)
    state = out.state
    for (const e of out.events) events.push(e)
  }
  if (next < rep.inputs.length) {
    const bad = rep.inputs[next] as TimedInput<A>
    throw new Error(`Replay input at tick ${bad.tick} is out of order or beyond the ${rep.ticks} recorded ticks`)
  }
  return { state, events, result: game.result(state) }
}
