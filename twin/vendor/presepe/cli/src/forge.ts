/**
 * `fw forge <script.py>`: runs a forge script in headless Blender (see packages/forge) and summarises its report.
 * Blender is installed on first use by packages/forge/setup.sh (Python 3.11 + the official bpy wheel).
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The forge package folder (works in the framework and in a game's vendored copy). */
export const FORGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../forge')

/** What a forge script reports (printed by `finish()` as a `FORGE_REPORT {json}` line). */
export interface ForgeReport {
  readonly name: string
  readonly triangles: number
  readonly meshes: number
  readonly materials: readonly string[]
  readonly size_m: { readonly x: number; readonly y: number; readonly z: number }
  readonly warnings: readonly string[]
  readonly glb?: string
  readonly glb_bytes?: number
  readonly preview?: string
}

/** Extracts every `FORGE_REPORT {json}` line from a forge run's output. */
export function parseForgeReports(output: string): ForgeReport[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith('FORGE_REPORT '))
    .map((line) => JSON.parse(line.slice('FORGE_REPORT '.length)) as ForgeReport)
}

/** One readable line per report (size in centimetres, triangles, files and warnings). */
export function formatForgeReport(r: ForgeReport): string {
  const cm = (m: number) => (m * 100).toFixed(1)
  const lines = [
    `${r.name}: ${r.triangles} tris · ${r.meshes} mesh(es) · ${r.materials.length} material(s) · ${cm(r.size_m.x)} × ${cm(r.size_m.y)} × ${cm(r.size_m.z)} cm`,
  ]
  if (r.glb) lines.push(`  glb: ${r.glb}${r.glb_bytes !== undefined ? ` (${(r.glb_bytes / 1024).toFixed(1)} KB)` : ''}`)
  if (r.preview) lines.push(`  preview: ${r.preview}  ← look at it before using the asset`)
  for (const w of r.warnings) lines.push(`  ⚠ ${w}`)
  return lines.join('\n')
}

/** Installs Blender if needed and returns the Python that has `bpy`. */
export function ensureBlender(forgeDir = FORGE_DIR): string {
  const setup = join(forgeDir, 'setup.sh')
  const res = spawnSync('bash', [setup], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  if (res.status !== 0) throw new Error('could not install headless Blender (see the messages above)')
  const python = res.stdout.trim().split('\n').at(-1) ?? ''
  if (!existsSync(python)) throw new Error(`setup did not return a Python path (got '${python}')`)
  return python
}

/** Runs `script` in headless Blender with the forge helpers; returns its reports. Output goes to `outDir`. */
export function runForge(script: string, outDir: string, forgeDir = FORGE_DIR): ForgeReport[] {
  if (!existsSync(script)) throw new Error(`no such forge script: ${script}`)
  const python = ensureBlender(forgeDir)
  const res = spawnSync(python, [join(forgeDir, 'forge', 'run.py'), resolve(script)], {
    encoding: 'utf8',
    env: { ...process.env, FORGE_OUT: resolve(outDir) },
    maxBuffer: 64 * 1024 * 1024,
  })
  const output = `${res.stdout ?? ''}\n${res.stderr ?? ''}`
  if (res.status !== 0) {
    const tail = output.split('\n').filter((l) => l.trim()).slice(-15).join('\n')
    throw new Error(`the forge script failed:\n${tail}`)
  }
  return parseForgeReports(res.stdout ?? '')
}
