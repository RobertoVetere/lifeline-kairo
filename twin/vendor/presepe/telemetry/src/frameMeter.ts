/**
 * Frame meter: accumulates frame times and produces a sample every so often.
 * It is pure (it does not read the clock): the scene passes it each frame's time.
 *
 *   const meter = createFrameMeter({ targetHz: 72 })
 *   // every frame: meter.frame(dtMs, { logicMs, renderMs })
 *   // every 5 s:   tel.sample({ ...meter.take(), calls, tris, scene })
 */

export interface FrameSample {
  readonly fps: number
  /** 95th percentile frame time (ms). */
  readonly p95: number
  readonly maxMs: number
  /** Frames that took more than twice the budget. */
  readonly janks: number
  /** Mean ms of our own logic per frame, if measured. */
  readonly logicMs?: number
  /** Mean CPU ms spent submitting the draw, if measured. */
  readonly renderMs?: number
  readonly frames: number
}

export interface FrameMeter {
  frame(dtMs: number, parts?: { readonly logicMs?: number; readonly renderMs?: number }): void
  /** Returns the accumulated sample and starts a new one. null if there were no frames. */
  take(): FrameSample | null
}

export function createFrameMeter(options: { readonly targetHz?: number; readonly capacity?: number } = {}): FrameMeter {
  const budget = 1000 / (options.targetHz ?? 72)
  const capacity = options.capacity ?? 1024
  // Fixed buffer: no garbage per frame
  const times = new Float64Array(capacity)
  let n = 0
  let total = 0
  let max = 0
  let janks = 0
  let logic = 0
  let logicN = 0
  let render = 0
  let renderN = 0

  const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d
  return {
    frame(dtMs, parts) {
      if (!(dtMs > 0) || !Number.isFinite(dtMs)) return
      if (n < capacity) times[n] = dtMs
      n++
      total += dtMs
      if (dtMs > max) max = dtMs
      if (dtMs > budget * 2) janks++
      if (parts?.logicMs !== undefined) {
        logic += parts.logicMs
        logicN++
      }
      if (parts?.renderMs !== undefined) {
        render += parts.renderMs
        renderN++
      }
    },
    take() {
      if (n === 0) return null
      const kept = Math.min(n, capacity)
      const sorted = Array.from(times.subarray(0, kept)).sort((a, b) => a - b)
      const p95 = sorted[Math.min(kept - 1, Math.floor(0.95 * kept))] as number
      const sample: FrameSample = {
        fps: round(1000 / (total / n)),
        p95: round(p95),
        maxMs: round(max),
        janks,
        frames: n,
        ...(logicN ? { logicMs: round(logic / logicN, 2) } : {}),
        ...(renderN ? { renderMs: round(render / renderN, 2) } : {}),
      }
      n = total = max = janks = logic = logicN = render = renderN = 0
      return sample
    },
  }
}
