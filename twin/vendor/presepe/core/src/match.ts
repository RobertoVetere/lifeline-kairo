/**
 * Playing whole matches with policies (bots, random, recorded human) and validating actions.
 */

import { IllegalActionError, type GameDefinition, type MatchResult, type PlayerId } from './game.ts'
import { Rng, seedRng } from './rng.ts'
import { stableStringify } from './stable.ts'

export interface PolicyContext<S, A> {
  readonly state: S
  readonly player: PlayerId
  readonly legal: readonly A[]
  readonly rng: Rng
}

/** Chooses an action. Must return one of `legal`. */
export type Policy<S, A> = (ctx: PolicyContext<S, A>) => A

/** Picks a random legal action. */
export const randomPolicy = <S, A>(ctx: PolicyContext<S, A>): A => ctx.rng.pick(ctx.legal)

/** Uses the game's bot; plays randomly if it has none. */
export function botPolicy<S, A, E, C, V>(game: GameDefinition<S, A, E, C, V>): Policy<S, A> {
  return (ctx) => (game.bot ? game.bot(ctx.state, ctx.player, ctx.rng) : randomPolicy(ctx))
}

/** A recorded move: who did what. */
export interface RecordedAction<A> {
  readonly player: PlayerId
  readonly action: A
}

/** Everything needed to reproduce a match exactly. */
export interface Replay<A, C> {
  readonly gameId: string
  readonly version: number
  readonly config: C
  readonly seed: number | string
  readonly actions: readonly RecordedAction<A>[]
}

export interface MatchRecord<A, C> extends Replay<A, C> {
  readonly result: MatchResult | null
  readonly steps: number
  /** true if cut by `maxSteps` (the fuzzer treats it as a failure). */
  readonly truncated: boolean
}

export function actionKeyOf<S, A, E, C, V>(game: GameDefinition<S, A, E, C, V>, action: A): string {
  return game.actionKey ? game.actionKey(action) : stableStringify(action)
}

/** Is `action` one of `player`'s legal actions? */
export function isLegal<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  state: S,
  player: PlayerId,
  action: A,
): boolean {
  if (game.toAct(state) !== player) return false
  const key = actionKeyOf(game, action)
  return game.legalActions(state, player).some((a) => actionKeyOf(game, a) === key)
}

/** Applies an action after checking it is legal. This is what the multiplayer server uses. */
export function applyChecked<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  state: S,
  player: PlayerId,
  action: A,
) {
  const turn = game.toAct(state)
  if (turn === null) throw new IllegalActionError(game.id, player, action, 'the match is over')
  if (turn !== player) throw new IllegalActionError(game.id, player, action, `it is player ${turn}'s turn`)
  if (!isLegal(game, state, player, action)) {
    throw new IllegalActionError(game.id, player, action, `not a legal action: ${stableStringify(action)}`)
  }
  return game.apply(state, player, action)
}

export interface PlayOptions<S, A, C> {
  readonly config?: C
  readonly seed: number | string
  /** Policy per seat. Defaults to the game's bot for everyone. */
  readonly policies?: readonly Policy<S, A>[] | ((player: PlayerId) => Policy<S, A>)
  /** Step cap: if reached, the match is marked `truncated`. */
  readonly maxSteps?: number
}

/** Plays a whole match and returns its record (replayable with `replay`). */
export function playMatch<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  options: PlayOptions<S, A, C>,
): MatchRecord<A, C> & { readonly finalState: S } {
  const config = options.config ?? game.defaultConfig
  const maxSteps = options.maxSteps ?? 10_000
  const policyFor = resolvePolicies(game, options.policies)
  // Policy randomness is separate from the rules' randomness: changing a bot does not change the match.
  const policyRng = new Rng(seedRng(`policy:${String(options.seed)}`))

  let state = game.setup(config, options.seed)
  const actions: RecordedAction<A>[] = []
  let steps = 0
  for (;;) {
    const player = game.toAct(state)
    if (player === null) break
    if (steps >= maxSteps) {
      return { gameId: game.id, version: game.version, config, seed: options.seed, actions, result: null, steps, truncated: true, finalState: state }
    }
    const legal = game.legalActions(state, player)
    const action = policyFor(player)({ state, player, legal, rng: policyRng })
    state = applyChecked(game, state, player, action).state
    actions.push({ player, action })
    steps++
  }
  return {
    gameId: game.id,
    version: game.version,
    config,
    seed: options.seed,
    actions,
    result: game.result(state),
    steps,
    truncated: false,
    finalState: state,
  }
}

function resolvePolicies<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  policies: PlayOptions<S, A, C>['policies'],
): (player: PlayerId) => Policy<S, A> {
  const fallback = botPolicy(game)
  if (!policies) return () => fallback
  if (typeof policies === 'function') return policies
  return (player) => policies[player] ?? fallback
}

/**
 * Reproduces a recorded match. Checks version, turn and legality of every action,
 * so it also works as a regression test.
 */
export function replay<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  rep: Replay<A, C>,
): { readonly state: S; readonly events: readonly E[]; readonly result: MatchResult | null } {
  if (rep.gameId !== game.id) throw new Error(`Replay of '${rep.gameId}', not of '${game.id}'`)
  if (rep.version !== game.version) {
    throw new Error(`Replay recorded with rules version ${rep.version}; the game is at version ${game.version}`)
  }
  let state = game.setup(rep.config, rep.seed)
  const events: E[] = []
  for (const { player, action } of rep.actions) {
    const step = applyChecked(game, state, player, action)
    state = step.state
    events.push(...step.events)
  }
  return { state, events, result: game.result(state) }
}
