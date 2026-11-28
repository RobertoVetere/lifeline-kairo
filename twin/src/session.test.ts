import { describe, expect, it } from 'vitest'
import { decisionChanges, formatClock, interlockTexts, parseSession, tickAt } from './session.ts'

const tick = (t: number, stage: number, extra: Record<string, number> = {}) =>
  JSON.stringify({
    type: 'tick', t_ms: t, tick: t / 1000, cabin_c: 30, co_ppm: 2, soc: 60, motion_mm: 0, bpm: 32, stage,
    hvac: stage >= 2 ? 2 : 0, setpoint: 24, windows: 0, bits: 0, mth: 999, energy_min: 999, reason: stage,
    interlocks: 0, late_us: 100 + t / 100, exec_us: 5, worst_late_us: 9000, misses: 3, period_us: 50000, ...extra,
  })

const file = [
  JSON.stringify({ type: 'session', scenario: 'x', title: 'X', vehicle: 0, place: 0, occupant: 1, outside_c: 35, speed: 20, source: 'qnx' }),
  tick(0, 0),
  'not json',
  tick(2000, 1),
  tick(1000, 0),
  JSON.stringify({ type: 'event', t_ms: 1500, event: 'infotainment_crash' }),
  tick(3000, 2, { misses: 4 }),
].join('\n')

describe('session', () => {
  it('parses, sorts and measures a session', () => {
    const s = parseSession(file)
    expect(s.header.scenario).toBe('x')
    expect(s.ticks.map((t) => t.t_ms)).toEqual([0, 1000, 2000, 3000])
    expect(s.events).toHaveLength(1)
    expect(s.durationMs).toBe(3000)
    expect(s.worstLateUs).toBe(130)
    expect(s.missesInSession).toBe(1)
  })

  it('returns the decision in force at a time', () => {
    const s = parseSession(file)
    expect(tickAt(s, -5).t_ms).toBe(0)
    expect(tickAt(s, 1999).t_ms).toBe(1000)
    expect(tickAt(s, 2000).t_ms).toBe(2000)
    expect(tickAt(s, 99999).t_ms).toBe(3000)
  })

  it('lists decision changes', () => {
    expect(decisionChanges(parseSession(file)).map((t) => t.stage)).toEqual([0, 1, 2])
  })

  it('rejects files without header or ticks', () => {
    expect(() => parseSession(tick(0, 0))).toThrow()
    expect(() => parseSession(file.split('\n')[0] as string)).toThrow()
  })

  it('formats helpers', () => {
    expect(formatClock(61500)).toBe('1:01')
    expect(interlockTexts(0x11)).toHaveLength(2)
  })
})
