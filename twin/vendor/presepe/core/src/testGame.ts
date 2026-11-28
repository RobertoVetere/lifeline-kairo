/**
 * Minimal game for the framework's own tests ("race to 10"): on their turn each player moves 1 or 2 squares,
 * or rolls a die (1–3). First to reach 10 wins.
 * Exported only as `@presepe/core/testing`, for the core and sim tests.
 */

import { defineGame } from './game.ts'
import { Rng, seedRng, type RngState } from './rng.ts'

export interface RaceState {
  readonly rng: RngState
  readonly pos: readonly number[]
  readonly turn: number
  readonly winner: number | null
}
export type RaceAction = { readonly kind: 'step'; readonly n: 1 | 2 } | { readonly kind: 'roll' }
export type RaceEvent = { readonly kind: 'moved'; readonly player: number; readonly to: number; readonly rolled?: number }

export const GOAL = 10

export const raceGame = defineGame<RaceState, RaceAction, RaceEvent, { players: number }>({
  id: 'test-race',
  version: 1,
  defaultConfig: { players: 2 },
  setup: (config, seed) => ({ rng: seedRng(seed), pos: Array(config.players).fill(0), turn: 0, winner: null }),
  playerCount: (s) => s.pos.length,
  toAct: (s) => (s.winner === null ? s.turn : null),
  legalActions: (s, p) =>
    s.winner === null && s.turn === p ? [{ kind: 'step', n: 1 }, { kind: 'step', n: 2 }, { kind: 'roll' }] : [],
  apply: (s, p, a) => {
    const rng = new Rng(s.rng)
    const rolled = a.kind === 'roll' ? rng.int(1, 3) : undefined
    const to = Math.min(GOAL, (s.pos[p] ?? 0) + (a.kind === 'step' ? a.n : (rolled as number)))
    const pos = s.pos.map((v, i) => (i === p ? to : v))
    return {
      state: { rng: rng.state, pos, turn: (p + 1) % pos.length, winner: to >= GOAL ? p : null },
      events: [rolled === undefined ? { kind: 'moved', player: p, to } : { kind: 'moved', player: p, to, rolled }],
    }
  },
  result: (s) => (s.winner === null ? null : { winners: [s.winner], scores: s.pos, reason: 'goal' }),
  bot: () => ({ kind: 'step', n: 2 }),
})
