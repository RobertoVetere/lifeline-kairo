/**
 * The game contract.
 *
 * A game is a pure state machine: (state, player, action) → (new state, events).
 * With just this, the framework provides for free: matches with bots, balance simulator, fuzzer with invariants,
 * replays, saving, reproducible bug reports and multiplayer with an authoritative server.
 *
 * Rules:
 * - State is plain JSON (no classes, Map, Date or functions) and is never mutated: a new one is returned.
 * - Randomness comes from `state.rng` through `Rng` (no Math.random, Date.now or timers).
 * - `toAct` returns null if and only if `result` is not null (match over).
 * - While the match is not over, whoever is to act always has at least one legal action.
 * - Events describe what happened so the scene can animate it; they carry no logic.
 */

import type { Rng } from './rng.ts'

export type PlayerId = number

export interface Step<S, E> {
  readonly state: S
  readonly events: readonly E[]
}

export interface MatchResult {
  /** Winners (empty if nobody wins). */
  readonly winners: readonly PlayerId[]
  /** Score per seat, if the game has one. */
  readonly scores?: readonly number[]
  /** Readable reason for the ending: 'goal', 'time', 'abandon'… The simulator groups by it. */
  readonly reason: string
}

export interface GameDefinition<S, A, E = never, C = undefined, V = S> {
  /** Stable game identifier (kebab-case). */
  readonly id: string
  /** Rules version. Bump it when a change invalidates old replays. */
  readonly version: number
  /** Default configuration (number of players, mode, etc.). */
  readonly defaultConfig: C

  /** Initial state. Must store the randomness state: `rng: seedRng(seed)`. */
  setup(config: C, seed: number | string): S
  /** Number of seats in the match. */
  playerCount(state: S): number
  /** Whose turn it is, or null if the match is over. */
  toAct(state: S): PlayerId | null
  /** Legal actions for the player (empty if it is not their turn). */
  legalActions(state: S, player: PlayerId): readonly A[]
  /** Applies a legal action. Does not mutate `state`. */
  apply(state: S, player: PlayerId, action: A): Step<S, E>
  /** Result, or null while the match goes on. */
  result(state: S): MatchResult | null

  /** What a player can see (hidden cards, fog). Defaults to the whole state. */
  view?(state: S, player: PlayerId): V
  /** Bot to fill seats and for the simulator. Uses `rng` (independent from the rules' randomness). */
  bot?(state: S, player: PlayerId, rng: Rng): A
  /** Unique key of an action, to compare them. Defaults to stable serialization. */
  actionKey?(action: A): string
}

/** Type helper: `export const game = defineGame({...})` infers S, A, E, C and V. */
export function defineGame<S, A, E = never, C = undefined, V = S>(
  game: GameDefinition<S, A, E, C, V>,
): GameDefinition<S, A, E, C, V> {
  return game
}

export class IllegalActionError extends Error {
  override name = 'IllegalActionError'
  readonly gameId: string
  readonly player: PlayerId
  readonly action: unknown
  readonly detail: string
  constructor(gameId: string, player: PlayerId, action: unknown, detail: string) {
    super(`[${gameId}] illegal action by player ${player}: ${detail}`)
    this.gameId = gameId
    this.player = player
    this.action = action
    this.detail = detail
  }
}
