/**
 * Standard URL modes, the same in every game:
 *
 *   ?debug                 rigged match from the game + screenshots at key moments
 *   ?bench                 per-category performance bench (hides things on purpose: never in a normal match)
 *   ?scene=<name>          shoot mode: the game set up right before a video take (no logs, no tutorial)
 *   ?emulate               XR emulator with simulated hands on desktop
 *   ?q=high|medium|low     quality profile
 *   ?nologs                no telemetry        ?logs   telemetry during local development
 *   ?seed=<n>              reproducible match
 *
 * Every active instrumentation mode is shown in a visible stamp (see `stampText`), so a tool side effect is
 * never mistaken for a game bug.
 */

export type Quality = 'high' | 'medium' | 'low'

export interface DevFlags {
  readonly debug: boolean
  readonly bench: boolean
  readonly scene: string | null
  readonly emulate: boolean
  readonly quality: Quality | null
  /** null = whatever the environment says (on in production, off locally). */
  readonly logs: boolean | null
  readonly seed: string | null
}

const QUALITIES: readonly Quality[] = ['high', 'medium', 'low']

export function parseFlags(search: string): DevFlags {
  const p = new URLSearchParams(search)
  const q = p.get('q')
  return {
    debug: p.has('debug'),
    bench: p.has('bench'),
    scene: p.get('scene') || null,
    emulate: p.has('emulate'),
    quality: q && (QUALITIES as readonly string[]).includes(q) ? (q as Quality) : null,
    logs: p.has('nologs') || p.has('scene') ? false : p.has('logs') ? true : null,
    seed: p.get('seed') || null,
  }
}

/** Should telemetry be recorded? Locally only with ?logs; never in shoot mode. */
export function telemetryOn(flags: DevFlags, isDevServer: boolean): boolean {
  return flags.logs ?? !isDevServer
}

/** Text of the on-screen stamp, or null when no special mode is active. */
export function stampText(flags: DevFlags, build: string): string | null {
  const modes = [
    flags.debug && 'DEBUG',
    flags.bench && 'BENCH',
    flags.scene && `SHOOT:${flags.scene}`,
    flags.emulate && 'EMULATOR',
    flags.seed && `SEED:${flags.seed}`,
  ].filter(Boolean)
  return modes.length ? `${modes.join(' · ')} · ${build}` : null
}
