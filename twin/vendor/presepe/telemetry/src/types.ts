/** Deployment channel: decides what may be recorded. */
export type Channel = 'dev' | 'staging' | 'production'

/**
 * Player consent:
 * - none:      nothing is sent.
 * - technical: only anonymous technical and gameplay data (performance, errors, milestones).
 * - full:      also detailed interaction events.
 * Screenshots are never sent in production, with or without consent.
 */
export type Consent = 'none' | 'technical' | 'full'

/** [seconds since start, category, name, data?] */
export type TelemetryEvent = readonly [t: number, cat: string, name: string, data?: unknown]

export interface PartBatch {
  readonly kind: 'part'
  readonly session: string
  readonly game: string
  readonly build: string
  readonly channel: Channel
  readonly part: number
  readonly reason: string
  /** Only in the first part: device, browser, screen… */
  readonly meta?: Readonly<Record<string, unknown>>
  readonly events: readonly TelemetryEvent[]
  readonly samples: readonly Readonly<Record<string, unknown>>[]
  /** Milestones reached: name → seconds since start. */
  readonly milestones: Readonly<Record<string, number>>
}

export interface CaptureBatch {
  readonly kind: 'capture'
  readonly session: string
  readonly game: string
  readonly build: string
  readonly name: string
  readonly mime: 'image/jpeg' | 'image/png'
  /** Base64 image (without the data: prefix). */
  readonly data: string
}

export type Batch = PartBatch | CaptureBatch

export interface Transport {
  send(batch: Batch): Promise<void>
  /** Last-moment send when the page closes (does not wait for a response). */
  sendOnUnload?(batch: Batch): void
}
