/**
 * Command-line entry points for each game's scripts:
 *
 *   // scripts/fuzz.ts
 *   import { fuzzMain } from '@presepe/sim'
 *   import { game, invariants } from '../src/rules/index.ts'
 *   fuzzMain(game, { invariants })
 *
 * Usage: `npm run fuzz -- [matches] [seed]`, `npm run simulate -- [matches] [seed]`, `npm run bench -- [ticks]`.
 * Turn-based and real-time games use the same entry points; the kind is detected from the game.
 */

import { isRealtime, type GameDefinition, type RealtimeDefinition } from '@presepe/core'
import { fuzz, formatFuzzReport, type FuzzOptions } from './fuzz.ts'
import {
  benchRealtime,
  formatRealtimeFuzzReport,
  formatTickBench,
  fuzzRealtime,
  simulateRealtime,
  type RealtimeFuzzOptions,
  type RealtimeSimulateOptions,
  type TickBenchOptions,
} from './realtime.ts'
import { formatSimReport, simulate, type SimulateOptions } from './simulate.ts'

function parseArgs(argv: readonly string[]): { matches?: number; seed?: string } {
  const [m, s] = argv
  const matches = m !== undefined ? Number(m) : undefined
  return {
    ...(matches !== undefined && Number.isFinite(matches) && matches > 0 ? { matches } : {}),
    ...(s !== undefined ? { seed: s } : {}),
  }
}

/** Runs the fuzzer (turn-based or real-time, detected from the game) and sets exit code 1 on failure. */
export function fuzzMain<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  options?: FuzzOptions<S, A, E, C>,
  argv?: readonly string[],
): void
export function fuzzMain<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options?: RealtimeFuzzOptions<S, A, E, C>,
  argv?: readonly string[],
): void
export function fuzzMain(
  game: GameDefinition<unknown, unknown, unknown, unknown, unknown> | RealtimeDefinition<unknown, unknown, unknown, unknown, unknown>,
  options: object = {},
  argv: readonly string[] = process.argv.slice(2),
): void {
  const t0 = performance.now()
  const opts = { ...options, ...parseArgs(argv) }
  let text: string
  let failed: boolean
  if (isRealtime(game)) {
    const report = fuzzRealtime(game, opts)
    text = formatRealtimeFuzzReport(report)
    failed = report.failure !== null
  } else {
    const report = fuzz(game as GameDefinition<unknown, unknown, unknown, unknown, unknown>, opts)
    text = formatFuzzReport(report)
    failed = report.failure !== null
  }
  process.stdout.write(`${text}\n(${((performance.now() - t0) / 1000).toFixed(1)} s)\n`)
  if (failed) process.exitCode = 1
}

/** Runs the balance simulator (turn-based or real-time) and prints the report. */
export function simulateMain<S, A, E, C, V>(
  game: GameDefinition<S, A, E, C, V>,
  options?: SimulateOptions<S, A, C>,
  argv?: readonly string[],
): void
export function simulateMain<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options?: RealtimeSimulateOptions<S, A, C>,
  argv?: readonly string[],
): void
export function simulateMain(
  game: GameDefinition<unknown, unknown, unknown, unknown, unknown> | RealtimeDefinition<unknown, unknown, unknown, unknown, unknown>,
  options: object = {},
  argv: readonly string[] = process.argv.slice(2),
): void {
  const opts = { ...options, ...parseArgs(argv) }
  const report = isRealtime(game) ? simulateRealtime(game, opts) : simulate(game as GameDefinition<unknown, unknown, unknown, unknown, unknown>, opts)
  process.stdout.write(`${formatSimReport(report)}\n`)
  if (report.truncated > 0) process.exitCode = 1
}

/** Measures the cost of one tick of a real-time game and prints it. Usage: `npm run bench -- [ticks]`. */
export function benchMain<S, A, E, C, V>(
  game: RealtimeDefinition<S, A, E, C, V>,
  options: TickBenchOptions<S, A, C> = {},
  argv: readonly string[] = process.argv.slice(2),
): void {
  const ticks = argv[0] !== undefined ? Number(argv[0]) : undefined
  const report = benchRealtime(game, { ...options, ...(ticks && ticks > 0 ? { ticks } : {}) })
  process.stdout.write(`${formatTickBench(report)}\n`)
}
