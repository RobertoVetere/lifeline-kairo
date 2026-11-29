import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ROW_FIELDS, rowsToSession, type SandboxOptions } from './sandbox.ts'

const opts: SandboxOptions = { outsideC: 35, socPct: 62, vehicle: 0, place: 0, occupant: 1, minutes: 40 }

/** Runs the committed WebAssembly core directly, without fetch. */
async function core() {
  const bytes = readFileSync(new URL('../public/sandbox/lifeline.wasm', import.meta.url))
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const e = instance.exports as unknown as {
    memory: WebAssembly.Memory
    ll_wasm_run: (...a: number[]) => number
    ll_wasm_rows: () => number
    ll_wasm_cols: () => number
  }
  return (o: SandboxOptions) => {
    const n = e.ll_wasm_run(o.outsideC, o.socPct, o.vehicle, o.place, o.occupant, o.minutes)
    return rowsToSession(new Float32Array(e.memory.buffer, e.ll_wasm_rows(), n * e.ll_wasm_cols()), n, e.ll_wasm_cols(), o)
  }
}

describe('sandbox', () => {
  it('rejects a core with a different row layout', () => {
    expect(() => rowsToSession([0], 1, ROW_FIELDS.length + 1, opts)).toThrow()
  })

  it('maps rows to ticks', () => {
    const row = ROW_FIELDS.map((_, i) => i)
    const s = rowsToSession(row, 1, ROW_FIELDS.length, opts)
    expect(s.header.source).toBe('wasm')
    expect(s.ticks[0]?.cabin_c).toBe(1)
    expect(s.ticks[0]?.interlocks).toBe(14)
    expect(s.ticks[0]?.cls_conf).toBe(1600)
  })

  it('the compiled core escalates like the recorded EV run', async () => {
    const s = (await core())(opts)
    expect(s.ticks).toHaveLength(2400)
    const firstAt = (stage: number) => s.ticks.find((t) => t.stage >= stage)?.t_ms
    expect(firstAt(2)).toBe(11000)
    expect(firstAt(3)).toBe(101000)
    expect(firstAt(4)).toBe(611000)
  })

  it('never starts an engine in a closed garage, whatever the visitor sets', async () => {
    const run = await core()
    for (const outsideC of [-20, 5, 30, 50])
      for (const socPct of [0, 10, 90]) {
        const s = run({ outsideC, socPct, vehicle: 1, place: 2, occupant: 1, minutes: 30 })
        expect(s.ticks.some((t) => (t.bits & 0x08) !== 0)).toBe(false)
      }
  })

  it('a cold car is heated, never cooled', async () => {
    const s = (await core())({ ...opts, outsideC: -5, vehicle: 1, socPct: 50 })
    expect(s.ticks.some((t) => t.hvac === 3)).toBe(true)
    expect(s.ticks.some((t) => t.hvac === 2)).toBe(false)
  })
})

describe('XR sandbox controls', async () => {
  const { applySandboxButton } = await import('./xrpanel.ts')
  it('steps and clamps the values like the browser sliders', () => {
    const o: SandboxOptions = { ...opts, outsideC: 48, socPct: 5 }
    applySandboxButton(o, 'temp+')
    applySandboxButton(o, 'soc-')
    expect(o.outsideC).toBe(50)
    expect(o.socPct).toBe(0)
    applySandboxButton(o, 'place')
    applySandboxButton(o, 'place')
    applySandboxButton(o, 'place')
    expect(o.place).toBe(0)
    expect(applySandboxButton(o, 'play')).toBe(false)
  })
})
