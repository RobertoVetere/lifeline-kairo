/**
 * Minimal real-time game for the framework's own tests and benchmarks ("grid patrol").
 *
 * Units on a square grid. Players order their units to a cell (`move`); every `MOVE_EVERY` ticks each unit steps one
 * cell towards its target (x first, then y) unless the cell is taken. NPC guards walk a patrol loop and sometimes
 * pause (seeded randomness). A player unit next to a guard is caught and sent back to its spawn. The first player
 * unit on the goal cell wins; otherwise the match ends on the time limit.
 * Exported only as `@presepe/core/testing`.
 */

import { defineRealtimeGame } from './realtime.ts'
import { Rng, seedRng, type RngState } from './rng.ts'

export interface GridUnit {
  readonly id: number
  /** Seat that owns it, or -1 for an NPC guard. */
  readonly owner: number
  readonly x: number
  readonly y: number
  readonly spawn: readonly [number, number]
  /** Target cell (player units), or null when idle. */
  readonly target: readonly [number, number] | null
  /** Index of the next patrol waypoint (guards). */
  readonly waypoint: number
}

export interface GridState {
  readonly rng: RngState
  readonly size: number
  /** Ticks already run. */
  readonly tick: number
  readonly limit: number
  readonly goal: readonly [number, number]
  /** Patrol loop shared by the guards. */
  readonly patrol: readonly (readonly [number, number])[]
  readonly units: readonly GridUnit[]
  readonly winner: number | null
}

export interface GridConfig {
  readonly players: number
  readonly unitsPerPlayer: number
  readonly guards: number
  readonly size: number
  /** Time limit in seconds of game time. */
  readonly seconds: number
}

export type GridAction = { readonly kind: 'move'; readonly unit: number; readonly x: number; readonly y: number }
export type GridEvent =
  | { readonly kind: 'moved'; readonly unit: number; readonly x: number; readonly y: number }
  | { readonly kind: 'caught'; readonly unit: number; readonly by: number }
  | { readonly kind: 'won'; readonly player: number }

export const GRID_TICK_RATE = 20
/** Units step one cell every this many ticks (4 cells per second at 20 Hz). */
export const MOVE_EVERY = 5
/** Chance that a guard pauses instead of stepping. */
export const GUARD_PAUSE = 0.1

const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0)

/** Next cell from (x, y) towards (tx, ty): x first, then y. */
function towards(x: number, y: number, tx: number, ty: number): [number, number] {
  return x !== tx ? [x + sign(tx - x), y] : [x, y + sign(ty - y)]
}

function setup(config: GridConfig, seed: number | string): GridState {
  const n = config.size
  if (config.players < 1 || config.players > 2) throw new Error('test-grid supports 1 or 2 players')
  if (config.unitsPerPlayer > n * 2) throw new Error('test-grid: too many units for the grid')
  const units: GridUnit[] = []
  let id = 0
  for (let p = 0; p < config.players; p++) {
    for (let u = 0; u < config.unitsPerPlayer; u++) {
      // Player 0 fills the bottom rows, player 1 the top rows
      const x = u % n
      const y = p === 0 ? Math.floor(u / n) : n - 1 - Math.floor(u / n)
      units.push({ id: id++, owner: p, x, y, spawn: [x, y], target: null, waypoint: 0 })
    }
  }
  const lo = Math.floor(n / 2) - 2
  const hi = Math.floor(n / 2) + 1
  const patrol: [number, number][] = [
    [lo, lo],
    [hi, lo],
    [hi, hi],
    [lo, hi],
  ]
  for (let g = 0; g < config.guards; g++) {
    const [x, y] = patrol[g % patrol.length] as [number, number]
    units.push({ id: id++, owner: -1, x, y, spawn: [x, y], target: null, waypoint: (g + 1) % patrol.length })
  }
  const mid = Math.floor(n / 2)
  return {
    rng: seedRng(seed),
    size: n,
    tick: 0,
    limit: config.seconds * GRID_TICK_RATE,
    goal: [mid - 1, mid - 1],
    patrol,
    units,
    winner: null,
  }
}

export const gridGame = defineRealtimeGame<GridState, GridAction, GridEvent, GridConfig>({
  kind: 'realtime',
  id: 'test-grid',
  version: 1,
  tickRate: GRID_TICK_RATE,
  defaultConfig: { players: 2, unitsPerPlayer: 1, guards: 1, size: 8, seconds: 60 },
  setup,
  playerCount: (s) => {
    let max = -1
    for (const u of s.units) if (u.owner > max) max = u.owner
    return max + 1
  },
  validate: (s, player, a) => {
    if (a.kind !== 'move') return 'unknown command'
    const unit = s.units.find((u) => u.id === a.unit)
    if (!unit) return 'no such unit'
    if (unit.owner !== player) return 'not your unit'
    if (!Number.isInteger(a.x) || !Number.isInteger(a.y) || a.x < 0 || a.y < 0 || a.x >= s.size || a.y >= s.size) {
      return 'target outside the grid'
    }
    return null
  },
  step: (s, tick, inputs) => {
    const events: GridEvent[] = []
    const rng = new Rng(s.rng)
    const units = s.units.slice()
    const index = new Map(units.map((u, i) => [u.id, i]))

    // 1. Orders (canonical order: a later order for the same unit wins)
    for (const { action } of inputs) {
      const i = index.get(action.unit) as number
      units[i] = { ...(units[i] as GridUnit), target: [action.x, action.y] }
    }

    // 2. Movement on movement ticks, in unit id order; a unit never enters a taken cell
    if (tick % MOVE_EVERY === 0) {
      const taken = new Set(units.map((u) => u.x * s.size + u.y))
      for (let i = 0; i < units.length; i++) {
        const u = units[i] as GridUnit
        let goal: readonly [number, number] | null
        let waypoint = u.waypoint
        if (u.owner < 0) {
          if (rng.chance(GUARD_PAUSE)) continue
          goal = s.patrol[u.waypoint] as readonly [number, number]
          if (u.x === goal[0] && u.y === goal[1]) {
            waypoint = (u.waypoint + 1) % s.patrol.length
            goal = s.patrol[waypoint] as readonly [number, number]
          }
        } else {
          goal = u.target
        }
        if (!goal || (u.x === goal[0] && u.y === goal[1])) {
          if (u.target && u.owner >= 0) units[i] = { ...u, target: null }
          continue
        }
        const [nx, ny] = towards(u.x, u.y, goal[0], goal[1])
        if (taken.has(nx * s.size + ny)) {
          if (waypoint !== u.waypoint) units[i] = { ...u, waypoint }
          continue
        }
        taken.delete(u.x * s.size + u.y)
        taken.add(nx * s.size + ny)
        const arrived = u.owner >= 0 && nx === goal[0] && ny === goal[1]
        units[i] = { ...u, x: nx, y: ny, waypoint, target: arrived ? null : u.target }
        events.push({ kind: 'moved', unit: u.id, x: nx, y: ny })
      }
    }

    // 3. Guards catch adjacent player units (back to spawn, if free)
    const guards = units.filter((u) => u.owner < 0)
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as GridUnit
      if (u.owner < 0 || (u.x === u.spawn[0] && u.y === u.spawn[1])) continue
      const guard = guards.find((g) => Math.abs(g.x - u.x) + Math.abs(g.y - u.y) === 1)
      if (!guard) continue
      const free = !units.some((o) => o.id !== u.id && o.x === u.spawn[0] && o.y === u.spawn[1])
      if (free) units[i] = { ...u, x: u.spawn[0], y: u.spawn[1], target: null }
      events.push({ kind: 'caught', unit: u.id, by: guard.id })
    }

    // 4. Goal (lowest unit id wins a simultaneous arrival)
    let winner: number | null = null
    const onGoal = units.find((u) => u.owner >= 0 && u.x === s.goal[0] && u.y === s.goal[1])
    if (onGoal) {
      winner = onGoal.owner
      events.push({ kind: 'won', player: winner })
    }
    return { state: { ...s, rng: rng.state, tick: s.tick + 1, units, winner }, events }
  },
  result: (s) => {
    if (s.winner !== null) return { winners: [s.winner], reason: 'goal' }
    if (s.tick >= s.limit) return { winners: [], reason: 'time' }
    return null
  },
  bot: (s, player) => {
    const orders: GridAction[] = []
    for (const u of s.units) {
      if (u.owner === player && u.target === null && !(u.x === s.goal[0] && u.y === s.goal[1])) {
        orders.push({ kind: 'move', unit: u.id, x: s.goal[0], y: s.goal[1] })
      }
    }
    return orders
  },
  sampleActions: (s, player, rng) => {
    const mine = s.units.filter((u) => u.owner === player)
    if (mine.length === 0) return []
    const unit = rng.pick(mine)
    return [{ kind: 'move', unit: unit.id, x: rng.int(0, s.size - 1), y: rng.int(0, s.size - 1) }]
  },
})
