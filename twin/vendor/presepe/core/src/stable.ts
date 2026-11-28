/**
 * Data utilities for game state: stable serialization, equality and freezing.
 *
 * Game state must be plain JSON (objects, arrays, finite numbers, strings, booleans, null): it is what gets
 * saved, sent over the network and compared by the fuzzer.
 */

/** JSON with sorted keys: two equal values always produce the same string. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value))
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key]
      if (v !== undefined) out[key] = sortKeys(v)
    }
    return out
  }
  return value
}

/** Structural equality (via stable serialization). */
export function deepEqual(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b)
}

/**
 * Returns the first path that is not plain JSON, or null if everything is fine.
 * Detects: undefined inside arrays, NaN/Infinity, functions, Map/Set/Date/class instances, cycles.
 */
export function findNonJson(value: unknown, path = '$', seen = new Set<object>()): string | null {
  if (value === null) return null
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return null
    case 'number':
      return Number.isFinite(value) ? null : `${path} (non-finite number: ${value})`
    case 'object': {
      if (seen.has(value)) return `${path} (cycle)`
      seen.add(value)
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
          if (value[i] === undefined) return `${path}[${i}] (undefined in array)`
          const bad = findNonJson(value[i], `${path}[${i}]`, seen)
          if (bad) return bad
        }
      } else {
        const proto = Object.getPrototypeOf(value)
        if (proto !== Object.prototype && proto !== null) {
          return `${path} (instance of ${proto?.constructor?.name ?? 'class'}: use plain objects)`
        }
        for (const [k, v] of Object.entries(value)) {
          if (v === undefined) continue
          const bad = findNonJson(v, `${path}.${k}`, seen)
          if (bad) return bad
        }
      }
      seen.delete(value)
      return null
    }
    default:
      return `${path} (${typeof value} is not JSON)`
  }
}

/** Deep-freezes a value (catches mutation of the input state in development and in the fuzzer). */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const v of Object.values(value)) deepFreeze(v)
  }
  return value
}
