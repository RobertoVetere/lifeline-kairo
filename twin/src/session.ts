/**
 * Recorded Lifeline sessions: the JSON Lines files written by `core/plant_host` while it drives the real QNX
 * arbiter. The twin never invents a decision: it replays what QNX decided, tick by tick.
 */

/** Session header (first line). */
export type SessionHeader = {
  scenario: string
  title: string
  vehicle: number
  place: number
  occupant: number
  outside_c: number
  speed: number
  source: string
}

/** One arbiter tick as reported by QNX, merged with the plant state at that time. */
export type Tick = {
  t_ms: number
  tick: number
  cabin_c: number
  co_ppm: number
  soc: number
  motion_mm: number
  bpm: number
  stage: number
  hvac: number
  setpoint: number
  windows: number
  bits: number
  mth: number
  energy_min: number
  reason: number
  interlocks: number
  late_us: number
  exec_us: number
  worst_late_us: number
  misses: number
  period_us: number
  /** Classifier verdict computed on QNX (absent in older sessions). */
  cls?: number
  cls_conf?: number
  cls_per?: number
  cls_ok?: number
  cls_bpm?: number
  cls_rms?: number
  cls_us?: number
  /** What the ECUs on the CAN bus reported (absent when recorded without the vehicle network). */
  ecu?: EcuView
}

/** ECU state as seen on the CAN bus at a tick. */
export type EcuView = {
  duty: number
  fan: number
  mode: number
  setpoint: number
  window: number
  horn: number
  lights: number
  ecall: number
  notes: number
  engine: number
  refused: number
  radar_seq: number
  frames: number
  x210: string
  x311: string
  x410: string
  x121: string
}

/** A fault injected during the session. */
export type SessionEvent = { t_ms: number; event: string }

/** A parsed session with its ticks sorted by scenario time. */
export type Session = {
  header: SessionHeader
  ticks: Tick[]
  events: SessionEvent[]
  durationMs: number
  /** Worst wake-up lateness and deadline misses measured during this session only. */
  worstLateUs: number
  missesInSession: number
}

export const STAGES = ['Monitoring', 'Confirming', 'Warning carer', 'Exterior alarm', 'Emergency call'] as const
export const HVAC = ['Off', 'Fan', 'Cooling', 'Heating'] as const
export const VEHICLES = ['Electric', 'Petrol'] as const
export const PLACES = ['Street', 'Open garage', 'Closed garage'] as const
export const OCCUPANTS = ['Nobody', 'Child', 'Adult', 'Pet', 'Object'] as const

/** Same texts as `ll_reason_text` in core/arbiter.c. */
export const REASONS: Record<number, string> = {
  0: 'Monitoring',
  1: 'Occupant detected in a locked car',
  2: 'Confirmed alone: warning the carer',
  3: 'No response from the carer: exterior alarm',
  4: 'Cabin heating up: climate intervention',
  5: 'Harm imminent: emergency call',
  6: 'Energy low: economy climate to last longer',
  7: 'No safe climate option: emergency call',
  8: 'Carer returned: standing down',
  9: 'Cabin too cold: heating',
  10: 'Carer on the way: keeping the cabin safe',
  11: 'Cabin radar lost: assuming the child is still inside',
}

/** Same bits as LL_I_* in core/arbiter.h. */
export const INTERLOCKS: Array<[number, string]> = [
  [0x01, 'Engine blocked: enclosed space'],
  [0x02, 'Engine blocked: carbon monoxide high'],
  [0x04, 'Battery reserve kept for the emergency call'],
  [0x08, 'Windows kept almost closed in a public place'],
  [0x10, 'Not a person: no rescue'],
  [0x20, 'Cabin radar lost: child assumed inside'],
]

/** Same bits as LL_RB_* in core/wire.h. */
/** Interlock bit set when the cabin radar ECU stopped reporting (LL_I_SENSOR_LOST). */
export const RADAR_LOST = 0x20

export const BIT = { notify: 0x01, horn: 0x02, lights: 0x04, engine: 0x08, ecall: 0x10, stale: 0x20 } as const

/**
 * Parses a session file. Lines that are not valid JSON are skipped; a file without a header or ticks throws.
 */
export function parseSession(text: string): Session {
  let header: SessionHeader | undefined
  const ticks: Tick[] = []
  const events: SessionEvent[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let row: unknown
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof row !== 'object' || row === null) continue
    const r = row as { type?: string }
    if (r.type === 'session') header = row as SessionHeader
    else if (r.type === 'tick') ticks.push(row as Tick)
    else if (r.type === 'event') events.push(row as SessionEvent)
  }
  if (!header) throw new Error('session without header')
  if (ticks.length === 0) throw new Error('session without ticks')
  ticks.sort((a, b) => a.t_ms - b.t_ms || a.tick - b.tick)
  const last = ticks[ticks.length - 1] as Tick
  let worst = 0
  for (const t of ticks) worst = Math.max(worst, t.late_us)
  const first = ticks[0] as Tick
  return {
    header,
    ticks,
    events,
    durationMs: last.t_ms,
    worstLateUs: worst,
    missesInSession: last.misses - first.misses,
  }
}

/** Returns the last tick at or before `tMs` (the decision in force at that time). */
export function tickAt(session: Session, tMs: number): Tick {
  const ticks = session.ticks
  let lo = 0
  let hi = ticks.length - 1
  if (tMs <= (ticks[0] as Tick).t_ms) return ticks[0] as Tick
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((ticks[mid] as Tick).t_ms <= tMs) lo = mid
    else hi = mid - 1
  }
  return ticks[lo] as Tick
}

/** Scenario times where the decision changed (stage, climate, windows or reason), for the timeline. */
export function decisionChanges(session: Session): Tick[] {
  const out: Tick[] = []
  let prev = ''
  for (const t of session.ticks) {
    const key = `${t.stage}|${t.hvac}|${t.windows}|${t.reason}|${t.bits & (BIT.horn | BIT.ecall)}`
    if (key !== prev) out.push(t)
    prev = key
  }
  return out
}

/** Active interlock texts for a tick. */
export function interlockTexts(bits: number): string[] {
  return INTERLOCKS.filter(([b]) => (bits & b) !== 0).map(([, text]) => text)
}

/** Formats scenario milliseconds as m:ss. */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
