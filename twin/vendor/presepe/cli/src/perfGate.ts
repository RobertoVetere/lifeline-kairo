/**
 * Performance gate (`fw perf`): FPS are a condition of all development.
 *
 * Every game keeps `perf/batches.jsonl`, one line per batch deployed to the staging channel:
 *
 *   {"batch":"2026-11-14 18:00 UTC","build":"abc1234","measure":null}
 *   {"batch":"2026-11-14 18:00 UTC","build":"abc1234","measure":{"date":"2026-11-14 21:10","device":"Quest 3",
 *     "source":"telemetry","scenes":{"table":{"fps":72.1,"p95":14.2},"immersive":{"fps":71.9,"p95":15.0}}}}
 *
 * Rules (`fw perf --check`, part of `npm run check`):
 * 1. No progress without a measurement: every batch except the last must be measured on the headset.
 * 2. Every measured scene runs at ≥ 72 FPS on average (0.5 rounding margin; VRC Quest.Performance.1).
 *    Otherwise it fails, unless the batch carries `"exception": "<reason and plan>"` (warning, not error).
 * 3. The measurement must come from the headset (source "telemetry" or "bench"), not from the emulator.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const MIN_FPS = 72
const ROUNDING = 0.5
const SOURCES = ['telemetry', 'bench'] as const

export interface SceneMeasure {
  readonly fps: number
  readonly p95?: number
}

export interface Measure {
  readonly date: string
  readonly device: string
  readonly source: (typeof SOURCES)[number]
  readonly scenes: Readonly<Record<string, SceneMeasure>>
}

export interface Batch {
  readonly batch: string
  readonly build: string
  readonly measure: Measure | null
  readonly exception?: string
}

export interface PerfReport {
  readonly batches: readonly Batch[]
  readonly errors: readonly string[]
  readonly warnings: readonly string[]
}

export const PERF_FILE = 'perf/batches.jsonl'

export function parseBatches(text: string): { batches: Batch[]; errors: string[] } {
  const batches: Batch[] = []
  const errors: string[] = []
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return
    try {
      batches.push(JSON.parse(line) as Batch)
    } catch {
      errors.push(`line ${i + 1}: not valid JSON`)
    }
  })
  return { batches, errors }
}

/**
 * Checks the batches. With `strict` (from the vertical slice on), an unmeasured batch or a scene below 72 FPS is an
 * error that blocks; without it (prototype), the same findings are warnings: measure, but do not block the work.
 */
export function checkBatches(batches: readonly Batch[], strict = true): PerfReport {
  const errors: string[] = []
  const warnings: string[] = []
  const gate = (msg: string) => (strict ? errors : warnings).push(msg)
  batches.forEach((b, i) => {
    const label = `batch ${b.batch ?? '?'} (build ${b.build ?? '?'})`
    if (!b.build || !b.batch) errors.push(`${label}: missing "batch" or "build"`)
    const last = i === batches.length - 1
    if (!b.measure) {
      if (last) warnings.push(`${label}: waiting for a headset measurement.`)
      else gate(`${label}: not measured on the headset. Measure it before going on.`)
      return
    }
    const m = b.measure
    if (!(SOURCES as readonly string[]).includes(m.source)) {
      errors.push(`${label}: the measurement must come from the headset (source "telemetry" or "bench"), not "${String(m.source)}"`)
    }
    const scenes = Object.entries(m.scenes ?? {})
    if (scenes.length === 0) errors.push(`${label}: the measurement has no scenes`)
    for (const [name, s] of scenes) {
      if (typeof s.fps !== 'number' || !Number.isFinite(s.fps)) {
        errors.push(`${label}: scene "${name}" has no numeric FPS`)
      } else if (s.fps < MIN_FPS - ROUNDING) {
        const msg = `${label}: scene "${name}" at ${s.fps} FPS (minimum ${MIN_FPS})`
        if (b.exception) warnings.push(`${msg} — exception: ${b.exception}`)
        else gate(`${msg}. Fix it or justify an "exception" with reason and plan.`)
      }
    }
  })
  return { batches, errors, warnings }
}

/** Reads and checks `perf/batches.jsonl` (see `checkBatches` for `strict`). */
export function readPerf(gameDir: string, strict = true): PerfReport {
  const path = join(gameDir, PERF_FILE)
  if (!existsSync(path)) return { batches: [], errors: [`missing ${PERF_FILE}`], warnings: [] }
  const { batches, errors } = parseBatches(readFileSync(path, 'utf8'))
  const report = checkBatches(batches, strict)
  return { batches, errors: [...errors, ...report.errors], warnings: report.warnings }
}

/** Registers a new batch awaiting measurement. With `strict`, fails if the previous one is not measured. */
export function addBatch(gameDir: string, build: string, when: string, strict = true): Batch {
  const report = readPerf(gameDir, strict)
  const prev = report.batches.at(-1)
  if (strict && prev && !prev.measure) {
    throw new Error(`the previous batch (build ${prev.build}) is not measured on the headset: no progress without a measurement`)
  }
  const batch: Batch = { batch: when, build, measure: null }
  const path = join(gameDir, PERF_FILE)
  mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(path)) writeFileSync(path, '')
  appendFileSync(path, `${JSON.stringify(batch)}\n`)
  return batch
}

/** Short console format: latest measurement per scene. */
export function formatPerf(report: PerfReport): string {
  const lines = [`Registered batches: ${report.batches.length}`]
  const measured = [...report.batches].reverse().find((b) => b.measure)
  if (measured?.measure) {
    const m = measured.measure
    lines.push(`Latest measurement: build ${measured.build} · ${m.device} · ${m.date} (${m.source})`)
    for (const [name, s] of Object.entries(m.scenes)) {
      lines.push(`  ${name.padEnd(14)} ${String(s.fps).padStart(5)} FPS${s.p95 !== undefined ? ` · p95 ${s.p95} ms` : ''}`)
    }
  } else {
    lines.push('No measurements yet.')
  }
  return lines.join('\n')
}
