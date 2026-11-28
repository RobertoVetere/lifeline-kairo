/**
 * Deterministic, serializable randomness.
 *
 * The generator state is a tuple of four 32-bit integers that lives INSIDE the game state, so a match can be
 * reproduced exactly from its seed and its list of actions.
 *
 * Typical use inside `apply`:
 *
 *   const rng = new Rng(state.rng)
 *   const roll = rng.int(1, 6)
 *   return { state: { ...state, rng: rng.state, ... }, events }
 *
 * Generator: SFC32 (fast, good quality for games, no BigInt). Seeding: xmur3 hash + warm-up.
 */

export type RngState = readonly [number, number, number, number]

/** 32-bit hash of a string (xmur3). Turns text seeds into numbers. */
export function hashString(text: string): number {
  let h = 1779033703 ^ text.length
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return (h ^ (h >>> 16)) >>> 0
}

/** splitmix32: spreads a 32-bit seed into several independent words. */
function splitmix32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x9e3779b9) >>> 0
    let z = a
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad)
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97)
    return (z ^ (z >>> 15)) >>> 0
  }
}

/** Creates the initial generator state from a numeric or text seed. */
export function seedRng(seed: number | string): RngState {
  const base = typeof seed === 'string' ? hashString(seed) : seed >>> 0
  const next = splitmix32(base)
  const rng = new Rng([next(), next(), next(), next() | 1])
  // Warm-up: SFC32's first outputs from similar states are correlated
  for (let i = 0; i < 12; i++) rng.nextUint32()
  return rng.state
}

export class Rng {
  private a: number
  private b: number
  private c: number
  private d: number

  constructor(state: RngState) {
    ;[this.a, this.b, this.c, this.d] = state
  }

  /** Current state, to store back into the game state. */
  get state(): RngState {
    return [this.a, this.b, this.c, this.d]
  }

  nextUint32(): number {
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0
    this.d = (this.d + 1) >>> 0
    this.a = this.b ^ (this.b >>> 9)
    this.b = (this.c + (this.c << 3)) >>> 0
    this.c = (this.c << 21) | (this.c >>> 11)
    this.c = (this.c + t) >>> 0
    return t
  }

  /** Float in [0, 1). */
  float(): number {
    return this.nextUint32() / 4294967296
  }

  /** Integer in [min, max], both inclusive. */
  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`Rng.int: invalid range [${min}, ${max}]`)
    }
    return min + Math.floor(this.float() * (max - min + 1))
  }

  /** true with probability p. */
  chance(p: number): boolean {
    return this.float() < p
  }

  /** A random element. Throws on an empty list. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('Rng.pick: empty list')
    return items[this.int(0, items.length - 1)] as T
  }

  /** Weighted random element (weights >= 0, at least one > 0). */
  weighted<T>(items: readonly T[], weight: (item: T) => number): T {
    let total = 0
    for (const it of items) total += Math.max(0, weight(it))
    if (!(total > 0)) throw new RangeError('Rng.weighted: all weights are zero')
    let r = this.float() * total
    for (const it of items) {
      r -= Math.max(0, weight(it))
      if (r < 0) return it
    }
    return items[items.length - 1] as T
  }

  /** Shuffled copy (Fisher–Yates). Does not modify the input. */
  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice()
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i)
      const tmp = out[i] as T
      out[i] = out[j] as T
      out[j] = tmp
    }
    return out
  }

  /** Independent generator derived from this one (for bots, visual effects, etc.). */
  fork(label = ''): Rng {
    const next = splitmix32(this.nextUint32() ^ hashString(label))
    return new Rng([next(), next(), next(), next() | 1])
  }
}
