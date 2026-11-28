/**
 * Balance simulator: thousands of matches with bots and statistics to decide the numbers in the rules.
 * Run it before and after touching balance; paste the report in the batch log.
 */

import { playMatch, type GameDefinition, type PlayOptions } from '@presepe/core'

export interface SimulateOptions<S, A, C> {
  readonly matches?: number
  readonly config?: C
  /** Base seed: match i uses `${seed}:${i}`. */
  readonly seed?: number | string
  readonly policies?: PlayOptions<S, A, C>['policies']
  readonly maxSteps?: number
}

export interface Distribution {
  readonly mean: number
  readonly p10: number
  readonly p50: number
  readonly p90: number
  readonly max: number
}

export interface SimReport {
  readonly gameId: string
  /** Simulated configuration (printed in the report). */
  readonly config: unknown
  readonly matches: number
  /** Matches cut by `maxSteps`: should be 0. */
  readonly truncated: number
  /** Steps per match: actions in turn-based games, ticks in real-time games. */
  readonly steps: Distribution
  /** Real-time games only: ticks per second, to read `steps` as game time. */
  readonly tickRate?: number
  /** Win rate per seat (on ties, every winner counts). */
  readonly winRateBySeat: readonly number[]
  /** Matches without a winner. */
  readonly noWinner: number
  /** How many matches end for each reason. */
  readonly reasons: Readonly<Record<string, number>>
}

export function distribution(values: readonly number[]): Distribution {
  if (values.length === 0) return { mean: 0, p10: 0, p50: 0, p90: 0, max: 0 }
  const sorted = values.slice().sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] as number
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length
  return { mean, p10: at(0.1), p50: at(0.5), p90: at(0.9), max: sorted[sorted.length - 1] as number }
}

export function simulate<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  options: SimulateOptions<S, A, C> = {},
): SimReport {
  const matches = options.matches ?? 1000
  const seed = options.seed ?? 'sim'
  const steps: number[] = []
  const reasons: Record<string, number> = {}
  let wins: number[] = []
  let truncated = 0
  let noWinner = 0

  for (let i = 0; i < matches; i++) {
    const rec = playMatch(game, {
      seed: `${String(seed)}:${i}`,
      ...(options.config !== undefined ? { config: options.config } : {}),
      ...(options.policies !== undefined ? { policies: options.policies } : {}),
      ...(options.maxSteps !== undefined ? { maxSteps: options.maxSteps } : {}),
    })
    const seats = game.playerCount(rec.finalState)
    if (wins.length < seats) wins = wins.concat(Array(seats - wins.length).fill(0))
    if (rec.truncated || !rec.result) {
      truncated++
      continue
    }
    steps.push(rec.steps)
    reasons[rec.result.reason] = (reasons[rec.result.reason] ?? 0) + 1
    if (rec.result.winners.length === 0) noWinner++
    for (const w of rec.result.winners) wins[w] = (wins[w] ?? 0) + 1
  }

  return {
    gameId: game.id,
    config: options.config ?? game.defaultConfig,
    matches,
    truncated,
    steps: distribution(steps),
    winRateBySeat: wins.map((w) => w / matches),
    noWinner,
    reasons,
  }
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const num = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1))

/** Readable report (for the console and to paste in CLAUDE.md). */
export function formatSimReport(r: SimReport): string {
  const lines = [
    `Simulation of ${r.gameId} ${JSON.stringify(r.config)}: ${r.matches} matches`,
    r.tickRate
      ? `  Game time per match (s): mean ${num(r.steps.mean / r.tickRate)} · p10 ${num(r.steps.p10 / r.tickRate)} · p50 ${num(r.steps.p50 / r.tickRate)} · p90 ${num(r.steps.p90 / r.tickRate)} · max ${num(r.steps.max / r.tickRate)}`
      : `  Steps per match: mean ${num(r.steps.mean)} · p10 ${r.steps.p10} · p50 ${r.steps.p50} · p90 ${r.steps.p90} · max ${r.steps.max}`,
    `  Wins per seat: ${r.winRateBySeat.map((w, i) => `${i}: ${pct(w)}`).join(' · ')}`,
    `  Endings: ${Object.entries(r.reasons)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${pct(v / r.matches)}`)
      .join(' · ')}`,
  ]
  if (r.noWinner) lines.push(`  No winner: ${pct(r.noWinner / r.matches)}`)
  if (r.truncated) lines.push(`  ⚠ Cut by the step cap: ${r.truncated} (infinite matches?)`)
  return lines.join('\n')
}
