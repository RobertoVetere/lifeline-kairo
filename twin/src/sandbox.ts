/**
 * "Try to break it": runs the Lifeline decision core (core/arbiter.c, sim.c, classifier.c compiled to WebAssembly)
 * for a situation the visitor builds, and turns the result into a Session the twin can play like a recorded one.
 * There is no QNX here, so these sessions carry decisions but no real-time timing.
 */
import type { Session, Tick } from './session.ts'

/** The situation the visitor builds with the five controls. */
export type SandboxOptions = {
  outsideC: number
  /** Battery state of charge (EV) or fuel level (petrol), in %. */
  socPct: number
  /** 0 electric, 1 petrol. */
  vehicle: number
  /** 0 street, 1 open garage, 2 closed garage. */
  place: number
  /** ll_occupant: 0 nobody, 1 child, 2 adult, 3 pet, 4 object. */
  occupant: number
  minutes: number
}

/** Values per row written by core/wasm.c, in this order. */
export const ROW_FIELDS = [
  't_ms', 'cabin_c', 'co_ppm', 'soc', 'motion_mm', 'bpm', 'stage', 'hvac', 'setpoint', 'windows', 'bits', 'mth',
  'energy_min', 'reason', 'interlocks', 'cls', 'cls_conf', 'cls_per', 'cls_bpm', 'cls_rms',
] as const

type CoreExports = {
  memory: WebAssembly.Memory
  ll_wasm_run: (outsideC: number, socPct: number, vehicle: number, place: number, occupant: number, minutes: number) => number
  ll_wasm_rows: () => number
  ll_wasm_cols: () => number
}

/** The decision core loaded in the browser. */
export class SandboxCore {
  private readonly core: CoreExports

  private constructor(core: CoreExports) {
    this.core = core
  }

  /** Fetches and instantiates the core. */
  static async load(url: string): Promise<SandboxCore> {
    const bytes = await (await fetch(url)).arrayBuffer()
    const { instance } = await WebAssembly.instantiate(bytes, {})
    return new SandboxCore(instance.exports as unknown as CoreExports)
  }

  /** Runs a situation and returns it as a playable session. */
  run(o: SandboxOptions): Session {
    const n = this.core.ll_wasm_run(o.outsideC, o.socPct, o.vehicle, o.place, o.occupant, o.minutes)
    const cols = this.core.ll_wasm_cols()
    const rows = new Float32Array(this.core.memory.buffer, this.core.ll_wasm_rows(), n * cols)
    return rowsToSession(rows, n, cols, o)
  }
}

/** Converts the core's row buffer into a Session (pure, so it can be tested without WebAssembly). */
export function rowsToSession(rows: ArrayLike<number>, n: number, cols: number, o: SandboxOptions): Session {
  if (cols !== ROW_FIELDS.length) throw new Error(`core writes ${cols} values per row, the twin expects ${ROW_FIELDS.length}`)
  if (n <= 0) throw new Error('the core returned no decisions')
  const at = (i: number, f: (typeof ROW_FIELDS)[number]) => rows[i * cols + ROW_FIELDS.indexOf(f)] ?? 0
  const ticks: Tick[] = []
  for (let i = 0; i < n; i++) {
    ticks.push({
      t_ms: at(i, 't_ms'),
      tick: i,
      cabin_c: at(i, 'cabin_c'),
      co_ppm: at(i, 'co_ppm'),
      soc: at(i, 'soc'),
      motion_mm: at(i, 'motion_mm'),
      bpm: at(i, 'bpm'),
      stage: at(i, 'stage'),
      hvac: at(i, 'hvac'),
      setpoint: at(i, 'setpoint'),
      windows: at(i, 'windows'),
      bits: at(i, 'bits'),
      mth: at(i, 'mth'),
      energy_min: at(i, 'energy_min'),
      reason: at(i, 'reason'),
      interlocks: at(i, 'interlocks'),
      late_us: 0,
      exec_us: 0,
      worst_late_us: 0,
      misses: 0,
      period_us: 50000,
      cls: at(i, 'cls'),
      cls_conf: Math.round(at(i, 'cls_conf') * 100),
      cls_per: Math.round(at(i, 'cls_per') * 100),
      cls_ok: 1,
      cls_bpm: at(i, 'cls_bpm'),
      cls_rms: at(i, 'cls_rms'),
    })
  }
  const vehicle = o.vehicle === 1 ? 'petrol' : 'EV'
  return {
    header: {
      scenario: 'sandbox',
      title: `Your situation: ${vehicle}, ${o.outsideC.toFixed(0)} °C outside, ${o.socPct.toFixed(0)} % ${o.vehicle === 1 ? 'fuel' : 'battery'}`,
      vehicle: o.vehicle,
      place: o.place,
      occupant: o.occupant,
      outside_c: o.outsideC,
      speed: 0,
      source: 'wasm',
    },
    ticks,
    events: [],
    durationMs: (ticks[ticks.length - 1] as Tick).t_ms,
    worstLateUs: 0,
    missesInSession: 0,
  }
}
