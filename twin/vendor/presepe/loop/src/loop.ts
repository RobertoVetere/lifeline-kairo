/**
 * Fixed-step loop for real-time games (shell side).
 *
 * The shell calls `advance(dtMs)` once per rendered frame with the frame's elapsed time; the loop runs as many
 * simulation ticks as that time covers (at the game's `tickRate`), never more than `maxCatchUpTicks` per frame,
 * and exposes `previous`, `state` and `alpha` so the scene can interpolate between the last two ticks. The tick rate
 * is never tied to the frame rate, and the loop never reads a clock: time comes in through `dtMs`.
 *
 * Pause and planning live here, not in the rules: while paused no ticks run and no time accumulates; commands
 * submitted while paused (planned orders) wait in `pending` and all enter the same tick when play resumes.
 * Pause has named reasons ('menu', 'hidden'…), so resuming one (e.g. the headset back on) does not cancel another
 * (e.g. the player's own planning pause).
 */

import {
  sortInputs,
  stepChecked,
  type MatchResult,
  type PlayerId,
  type RealtimeDefinition,
  type RealtimeReplay,
  type TickInput,
  type TimedInput,
} from '@presepe/core'

export interface LoopOptions<C> {
  readonly config?: C
  readonly seed: number | string
  /** Most ticks run in one `advance` (default 4). Extra time is dropped: the game slows down instead of freezing. */
  readonly maxCatchUpTicks?: number
}

/** What one `advance` did. The loop reuses this object (and its `events` array): read it before the next call. */
export interface AdvanceResult<E> {
  /** Ticks run in this call. */
  ticks: number
  /** Ticks skipped because of `maxCatchUpTicks` (a long frame or a hitch). */
  dropped: number
  /** Events of every tick run in this call, in order. */
  readonly events: E[]
}

export interface RealtimeLoop<S, A, E, C> {
  /** State after the last tick (the truth). */
  readonly state: S
  /** State before the last tick: render `previous → state` with `alpha`. */
  readonly previous: S
  /** Ticks run so far (= the tick number the next step receives). */
  readonly tick: number
  /** Position between `previous` (0) and `state` (1) for interpolation. */
  readonly alpha: number
  /** True while at least one pause reason is active. */
  readonly paused: boolean
  /** Active pause reasons. */
  readonly pauseReasons: readonly string[]
  /** Commands waiting for the next tick (planned orders while paused). */
  readonly pending: readonly TickInput<A>[]
  /** Match result, or null while it goes on. */
  readonly result: MatchResult | null
  /** Queues a command for the next tick after validating it. Returns null if accepted, or the reason it was not. */
  submit(player: PlayerId, action: A): string | null
  /** Removes `player`'s pending commands (all, or those matching `which`). Returns how many were removed. */
  cancel(player: PlayerId, which?: (action: A) => boolean): number
  /** Adds a pause reason (default 'user'). */
  pause(reason?: string): void
  /** Removes a pause reason (default 'user'); play resumes when none is left. */
  resume(reason?: string): void
  /** Runs the ticks covered by `dtMs` of real time (nothing while paused or over). */
  advance(dtMs: number): AdvanceResult<E>
  /** The match so far as a replay (seed + every applied command with its tick). */
  replay(): RealtimeReplay<A, C>
}

/** Creates the fixed-step loop of a real-time match. */
export function createRealtimeLoop<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options: LoopOptions<C>,
): RealtimeLoop<S, A, E, C> {
  const config = options.config ?? game.defaultConfig
  const cap = options.maxCatchUpTicks ?? 4
  if (!Number.isFinite(cap) || cap < 1) throw new Error(`maxCatchUpTicks must be a finite number ≥ 1 (got ${cap})`)
  if (!Number.isFinite(game.tickRate) || game.tickRate <= 0) throw new Error(`[${game.id}] tickRate must be > 0 (got ${game.tickRate})`)
  const maxCatchUp = Math.floor(cap)
  const tickMs = 1000 / game.tickRate
  let state = game.setup(config, options.seed)
  let previous = state
  let tick = 0
  let accumulated = 0
  let pending: TickInput<A>[] = []
  const reasons: string[] = []
  const recorded: TimedInput<A>[] = []
  const out: AdvanceResult<E> = { ticks: 0, dropped: 0, events: [] }

  const runTick = () => {
    // Record in the canonical order stepChecked applies them in; pending is cleared only if the step succeeds
    const inputs = sortInputs(pending)
    const step = stepChecked(game, state, tick, inputs)
    pending = []
    for (const input of inputs) recorded.push({ tick, player: input.player, action: input.action })
    previous = state
    state = step.state
    for (const e of step.events) out.events.push(e)
    tick++
    // Match over: show the final state fully (no interpolation towards a tick that will never come)
    if (game.result(state) !== null) accumulated = tickMs
  }

  return {
    get state() {
      return state
    },
    get previous() {
      return previous
    },
    get tick() {
      return tick
    },
    get alpha() {
      return Math.min(1, accumulated / tickMs)
    },
    get paused() {
      return reasons.length > 0
    },
    get pauseReasons() {
      return reasons.slice()
    },
    get pending() {
      return pending.slice()
    },
    get result() {
      return game.result(state)
    },
    submit(player, action) {
      if (game.result(state) !== null) return 'the match is over'
      const seats = game.playerCount(state)
      if (!Number.isInteger(player) || player < 0 || player >= seats) return `player ${player} is not a seat`
      const reason = game.validate(state, player, action)
      if (reason === null) pending.push({ player, action })
      return reason
    },
    cancel(player, which) {
      const before = pending.length
      pending = pending.filter((i) => i.player !== player || (which !== undefined && !which(i.action)))
      return before - pending.length
    },
    pause(reason = 'user') {
      if (!reasons.includes(reason)) reasons.push(reason)
    },
    resume(reason = 'user') {
      const i = reasons.indexOf(reason)
      if (i >= 0) reasons.splice(i, 1)
    },
    advance(dtMs) {
      out.ticks = 0
      out.dropped = 0
      out.events.length = 0
      // Non-finite or non-positive frame times (clock glitches) are ignored instead of poisoning the accumulator
      if (reasons.length > 0 || game.result(state) !== null || !Number.isFinite(dtMs) || dtMs <= 0) return out
      accumulated += dtMs
      let due = Math.floor(accumulated / tickMs)
      accumulated -= due * tickMs
      if (due > maxCatchUp) {
        out.dropped = due - maxCatchUp
        due = maxCatchUp
      }
      for (let i = 0; i < due && game.result(state) === null; i++) {
        runTick()
        out.ticks++
      }
      return out
    },
    replay() {
      return { gameId: game.id, version: game.version, config, seed: options.seed, ticks: tick, inputs: recorded.slice() }
    },
  }
}

/** Linear interpolation for rendering between ticks: `lerp(previous.x, state.x, loop.alpha)`. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}
