import type { Batch, Transport } from './types.ts'

/**
 * Sends each batch by POST (JSON) to the log service. Retries once on network failure or when the server answers
 * 409/429/5xx. When the page closes it uses `fetch` with keepalive.
 */
export function httpTransport(url: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): Transport {
  const post = (batch: Batch, keepalive = false) =>
    fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch),
      keepalive,
    })
  return {
    async send(batch) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await post(batch)
          if (res.ok || ![409, 429, 500, 502, 503, 504].includes(res.status)) return
        } catch {
          // network down: retry once
        }
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)))
      }
    },
    sendOnUnload(batch) {
      void post(batch, true).catch(() => {})
    },
  }
}

/** Keeps batches in memory (tests and in-browser debugging: `window.__telemetry`). */
export function memoryTransport(): Transport & { readonly batches: Batch[] } {
  const batches: Batch[] = []
  return {
    batches,
    async send(batch) {
      batches.push(batch)
    },
    sendOnUnload(batch) {
      batches.push(batch)
    },
  }
}

/** Sends nothing. */
export const nullTransport: Transport = { async send() {} }
