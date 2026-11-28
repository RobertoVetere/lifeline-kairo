/**
 * Inventory of SDK overrides (`fw sdk`).
 *
 * IWSDK's code is never edited. When its behaviour has to change, we create our own file in
 * `packages/base/src/overrides/` starting with this header:
 *
 *   /**
 *    * if_config_presepe
 *    * replaces: GrabSystem from @iwsdk/core
 *    * reason: a grab gets stuck if the release event never arrives; here it is released by state
 *    * iwsdk: 1.1.0
 *    *\/
 *
 * `fw sdk` lists every override. `fw sdk --check` fails if a header is incomplete or was verified against an SDK
 * version other than the pinned one: after updating IWSDK, it forces a review of each of them.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

export const MARKER = 'if_config_presepe'
const FIELDS = ['replaces', 'reason', 'iwsdk'] as const

export interface SdkOverride {
  readonly file: string
  readonly replaces?: string
  readonly reason?: string
  readonly iwsdk?: string
}

export interface OverrideIssue {
  readonly file: string
  readonly problem: string
}

/** Reads the `if_config_presepe` header of a file (null if its first comment does not have it). */
export function parseOverrideHeader(source: string): Omit<SdkOverride, 'file'> | null {
  const head = /^\s*\/\*\*?([\s\S]*?)\*\//.exec(source)
  if (!head || !new RegExp(`^\\s*\\*?\\s*${MARKER}\\s*$`, 'm').test(head[1] ?? '')) return null
  const out: Record<string, string> = {}
  for (const line of (head[1] ?? '').split('\n')) {
    const m = /^\s*\*?\s*([a-z]+):\s*(.+?)\s*$/.exec(line)
    if (m && (FIELDS as readonly string[]).includes(m[1] as string)) out[m[1] as string] = m[2] as string
  }
  return out
}

function tsFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return tsFiles(path)
    return /\.ts$/.test(entry) && !/\.test\.ts$/.test(entry) ? [path] : []
  })
}

/** Walks the overrides folder and validates every header against the pinned version. */
export function inventoryOverrides(
  overridesDir: string,
  pinnedVersion: string,
  root = overridesDir,
): { readonly overrides: SdkOverride[]; readonly issues: OverrideIssue[] } {
  const overrides: SdkOverride[] = []
  const issues: OverrideIssue[] = []
  for (const path of tsFiles(overridesDir)) {
    const file = relative(root, path)
    const header = parseOverrideHeader(readFileSync(path, 'utf8'))
    if (!header) {
      issues.push({ file, problem: `missing the ${MARKER} header (every file in overrides/ replaces something in the SDK)` })
      continue
    }
    overrides.push({ file, ...header })
    for (const field of FIELDS) {
      if (!header[field]) issues.push({ file, problem: `missing the "${field}:" field in the header` })
    }
    if (header.iwsdk && header.iwsdk !== pinnedVersion) {
      issues.push({
        file,
        problem: `verified against IWSDK ${header.iwsdk} but the pinned version is ${pinnedVersion}: check it is still needed and still works, then update "iwsdk:"`,
      })
    }
  }
  return { overrides, issues }
}

/** IWSDK version pinned in packages/base/package.json. */
export function pinnedIwsdkVersion(frameworkRoot: string): string {
  const pkg = JSON.parse(readFileSync(join(frameworkRoot, 'packages/base/package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const v = pkg.dependencies?.['@iwsdk/core']
  if (!v || !/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`@iwsdk/core must be pinned to an exact version (now: ${String(v)})`)
  return v
}
