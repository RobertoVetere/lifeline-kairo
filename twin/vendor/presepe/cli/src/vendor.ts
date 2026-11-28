/**
 * The framework travels inside each game: `vendor/presepe/<package>` holds a copy of every framework package and the
 * game depends on them by local path (`file:./vendor/presepe/core`). A game repo is therefore self-contained: it
 * clones, installs, checks and deploys (Vercel) on its own, with no second repo next to it and no registry token.
 *
 * The framework's docs (`docs/`, `CHANGELOG.md`) are copied too, so a game chat reads the architecture, Meta's rules
 * and the guides locally. The copy is pinned (`vendor/presepe/VERSION.json`) and only changes on purpose, with `fw sync` run from the
 * framework. Nobody edits it by hand: improvements go to the game's `proposals.md`.
 */

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const VENDOR_DIR = 'vendor/presepe'
const SKIP = new Set(['node_modules', 'dist', 'coverage', '.DS_Store', '__pycache__', 'assets-out'])

export interface VendorInfo {
  /** Framework version (root package.json). */
  readonly version: string
  /** Framework git commit the copy was taken from, if known. */
  readonly commit: string | null
  /** Packages copied. */
  readonly packages: readonly string[]
}

/** Framework version and commit of the checkout at `root`. */
export function frameworkVersion(root: string): { version: string; commit: string | null } {
  const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version
  let commit: string | null = null
  try {
    commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
  } catch {
    // Not a git checkout (e.g. a downloaded archive): the version alone identifies the copy
    commit = null
  }
  return { version, commit }
}

/**
 * Copies every framework package from `root/packages` into `<game>/vendor/presepe` (replacing an older copy),
 * without tests or build output, and records where it came from in `VERSION.json`.
 */
export function vendorFramework(game: string, root: string): VendorInfo {
  const dest = join(game, VENDOR_DIR)
  rmSync(dest, { recursive: true, force: true })
  const packages = readdirSync(join(root, 'packages')).filter((p) => existsSync(join(root, 'packages', p, 'package.json'))).sort()
  for (const p of packages) {
    cpSync(join(root, 'packages', p), join(dest, p), {
      recursive: true,
      filter: (src) => {
        const name = src.split(/[\\/]/).pop() ?? ''
        return !SKIP.has(name) && !/\.test\.ts$/.test(name)
      },
    })
  }
  // The framework's docs travel too, so a game chat has the rules (architecture, VRC, guides) without the framework repo
  cpSync(join(root, 'docs'), join(dest, 'docs'), { recursive: true })
  cpSync(join(root, 'CHANGELOG.md'), join(dest, 'CHANGELOG.md'))
  const info: VendorInfo = { ...frameworkVersion(root), packages }
  writeFileSync(join(dest, 'VERSION.json'), `${JSON.stringify(info, null, 2)}\n`)
  writeFileSync(
    join(dest, 'README.md'),
    `# presepe-fwk ${info.version}${info.commit ? ` (${info.commit})` : ''}\n\n` +
      'Copy of the framework this game is built on. **Do not edit it.** It is replaced on purpose with `fw sync`, ' +
      'run from the framework (`npm run fw -- sync --dir <this game>`). Improvements go to `proposals.md`.\n',
  )
  return info
}

/** Points every `@presepe/*` dependency of the game's package.json at its vendored copy. Returns the new text. */
export function linkVendored(packageJson: string): string {
  const pkg = JSON.parse(packageJson) as Record<string, unknown>
  for (const field of ['dependencies', 'devDependencies']) {
    const deps = pkg[field] as Record<string, string> | undefined
    if (!deps) continue
    for (const dep of Object.keys(deps)) {
      if (dep.startsWith('@presepe/')) deps[dep] = `file:./${VENDOR_DIR}/${dep.slice('@presepe/'.length)}`
    }
  }
  return `${JSON.stringify(pkg, null, 2)}\n`
}

/** `fw sync`: replaces the game's framework copy with the framework at `root` and relinks its dependencies. */
export function syncGame(game: string, root: string): { before: VendorInfo | null; after: VendorInfo } {
  const pkgPath = join(game, 'package.json')
  if (!existsSync(pkgPath)) throw new Error(`${game} is not a game (no package.json)`)
  const versionPath = join(game, VENDOR_DIR, 'VERSION.json')
  const before = existsSync(versionPath) ? (JSON.parse(readFileSync(versionPath, 'utf8')) as VendorInfo) : null
  const after = vendorFramework(game, root)
  writeFileSync(pkgPath, linkVendored(readFileSync(pkgPath, 'utf8')))
  return { before, after }
}
