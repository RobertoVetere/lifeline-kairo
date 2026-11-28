/**
 * Telemetry client. The same in every game, so the agent can read any session with the same tools.
 *
 *   const tel = createTelemetry({ game: 'my-game', build: __BUILD__, channel: 'staging', consent: 'technical', transport: httpTransport('/api/logs') })
 *   tel.event('game', 'card_played', { card: 'compass' })
 *   tel.milestone('first_action')
 *   tel.sample({ fps: 71.8, p95: 15.2, calls: 104 })
 *   await tel.flush('match_end')
 *
 * Sends happen in series (one after another) so the log service never receives concurrent writes.
 */

import type { Batch, Channel, Consent, PartBatch, TelemetryEvent, Transport } from './types.ts'

export interface TelemetryConfig {
  readonly game: string
  readonly build: string
  readonly channel: Channel
  readonly consent: Consent
  readonly transport: Transport
  readonly sessionId?: string
  /** Clock in ms (injectable for tests). Defaults to performance.now. */
  readonly now?: () => number
  /** When this many events accumulate, a part is sent automatically. */
  readonly maxEvents?: number
  readonly maxSamples?: number
  /** Maximum screenshots per session and per label. */
  readonly maxCaptures?: number
  readonly maxCapturesPerName?: number
  readonly meta?: Readonly<Record<string, unknown>>
}

export interface Telemetry {
  readonly session: string
  readonly enabled: boolean
  /** Seconds since the session started. */
  elapsed(): number
  event(cat: string, name: string, data?: unknown): void
  /** Recorded only the first time: timings for the first-five-minutes funnel. */
  milestone(name: string, data?: unknown): void
  sample(values: Readonly<Record<string, unknown>>): void
  /** Screenshot (base64). Only outside production and with full consent. */
  capture(name: string, data: string, mime?: 'image/jpeg' | 'image/png'): boolean
  /** Sends what has accumulated as one part. */
  flush(reason: string): Promise<void>
  /** Last-moment send when the page closes. */
  flushOnUnload(reason: string): void
  /** Changes consent (e.g. from the settings menu). */
  setConsent(consent: Consent): void
}

/** Categories recorded only with full consent. */
const DETAILED = new Set(['hand', 'ui', 'gaze'])

export function newSessionId(nowDate = new Date()): string {
  const stamp = nowDate.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 5)
      : Math.random().toString(36).slice(2, 7)
  return `${stamp}-${rand}`
}

export function createTelemetry(config: TelemetryConfig): Telemetry {
  const now = config.now ?? (() => performance.now())
  const t0 = now()
  const session = config.sessionId ?? newSessionId()
  const maxEvents = config.maxEvents ?? 2000
  const maxSamples = config.maxSamples ?? 200
  const maxCaptures = config.maxCaptures ?? 60
  const maxPerName = config.maxCapturesPerName ?? 3
  let consent: Consent = config.consent
  let events: TelemetryEvent[] = []
  let samples: Record<string, unknown>[] = []
  const milestones: Record<string, number> = {}
  let newMilestones = false
  let part = 0
  let captures = 0
  const capturesByName = new Map<string, number>()
  let chain: Promise<void> = Promise.resolve()

  const elapsed = () => Math.round(now() - t0) / 1000
  const on = () => consent !== 'none'

  const send = (batch: Batch): Promise<void> => {
    chain = chain.then(() => config.transport.send(batch)).catch(() => {})
    return chain
  }

  const takePart = (reason: string): PartBatch | null => {
    // Empty parts are not sent (except the first, which carries the device data)
    if (!on() || (events.length === 0 && samples.length === 0 && !newMilestones && part > 0)) return null
    const index = part++
    const batch: PartBatch = {
      kind: 'part',
      session,
      game: config.game,
      build: config.build,
      channel: config.channel,
      part: index,
      reason,
      ...(index === 0 && config.meta ? { meta: config.meta } : {}),
      events,
      samples,
      milestones: { ...milestones },
    }
    events = []
    samples = []
    newMilestones = false
    return batch
  }

  const tel: Telemetry = {
    session,
    get enabled() {
      return on()
    },
    elapsed,
    event(cat, name, data) {
      if (!on() || (consent !== 'full' && DETAILED.has(cat))) return
      events.push(data === undefined ? [elapsed(), cat, name] : [elapsed(), cat, name, data])
      if (events.length >= maxEvents) void tel.flush('full')
    },
    milestone(name, data) {
      if (!on() || name in milestones) return
      milestones[name] = elapsed()
      newMilestones = true
      tel.event('milestone', name, data)
    },
    sample(values) {
      if (!on()) return
      samples.push({ t: elapsed(), ...values })
      if (samples.length >= maxSamples) void tel.flush('full')
    },
    capture(name, data, mime = 'image/jpeg') {
      if (consent !== 'full' || config.channel === 'production') return false
      const n = capturesByName.get(name) ?? 0
      if (captures >= maxCaptures || n >= maxPerName) return false
      captures++
      capturesByName.set(name, n + 1)
      const label = `${String(Math.round(elapsed())).padStart(4, '0')}-${name}`
      tel.event('capture', label)
      void send({ kind: 'capture', session, game: config.game, build: config.build, name: label, mime, data })
      return true
    },
    flush(reason) {
      const batch = takePart(reason)
      return batch ? send(batch) : chain
    },
    flushOnUnload(reason) {
      const batch = takePart(reason)
      if (!batch) return
      if (config.transport.sendOnUnload) config.transport.sendOnUnload(batch)
      else void send(batch)
    },
    setConsent(next) {
      consent = next
      if (next === 'none') {
        events = []
        samples = []
      }
    },
  }
  return tel
}
