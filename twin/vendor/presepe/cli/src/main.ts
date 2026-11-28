#!/usr/bin/env node
/**
 * Framework CLI.
 *
 *   npm run fw -- new <id> [--name "Display name"] [--dir <folder>]
 *   npx fw perf [--check] [--strict] [--dir <game>] [--new <build>]
 *   npm run fw -- sync --dir <game>
 *   npx fw forge <script.py> [--out <folder>] | npx fw forge --setup
 *   npm run fw -- sdk [--check]
 */

import { join, relative } from 'node:path'
import { FRAMEWORK_ROOT, newGame } from './newGame.ts'
import { addBatch, formatPerf, readPerf } from './perfGate.ts'
import { inventoryOverrides, pinnedIwsdkVersion } from './sdkOverrides.ts'
import { ensureBlender, formatForgeReport, runForge } from './forge.ts'
import { syncGame } from './vendor.ts'

const HELP = `presepe-fwk

Usage:
  fw new <id> [--name "Display name"] [--dir <folder>]
      Creates a game from the template (by default in ../<id>), with the framework copied inside (vendor/presepe):
      the game repo is self-contained and deploys on its own.
  fw forge <script.py> [--out <folder>]
      Runs a forge script in headless Blender: exports GLB, renders a 4-view preview, checks the budget
      (default folder: assets-out). Installs Blender on first use; --setup only installs it.
  fw sync --dir <game>
      Replaces the game's framework copy with this framework version (run it from the framework, on purpose).
  fw perf [--check] [--strict] [--dir <game>] [--new <build>]
      Headset measurements per batch (>= 72 FPS per scene). In the prototype, missing measurements and low FPS are
      warnings; with --strict (from the vertical slice on) they block. --new registers a batch awaiting measurement.
  fw sdk [--check]
      Lists the overrides of Meta's SDK (if_config_presepe header in packages/base/src/overrides/).
      With --check it fails if one is incomplete or was verified against an IWSDK version other than the pinned one.
  fw help

Coming next: fw logs (read the latest session), fw asset add (asset pipeline), fw deploy (channels).`

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

function main(argv: string[]): number {
  const [command, ...rest] = argv
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(HELP)
    return 0
  }
  if (command === 'new') {
    const id = rest.find((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1]?.startsWith('--')))
    if (!id) {
      console.error('Missing the game id. Example: fw new my-game')
      return 1
    }
    const name = option(rest, '--name')
    const dir = option(rest, '--dir')
    try {
      const target = newGame({ id, ...(name ? { name } : {}), ...(dir ? { dir } : {}) })
      const where = relative(process.cwd(), target) || '.'
      console.log(`Game created in ${where}

Next steps:
  cd ${where}
  git init && npm install
  npm run check        # everything must be green before touching anything
  # Create an empty GitHub repo for it, push, and import it in Vercel (no other repo is needed)
  # Fill in docs/brief.md and the Brief section of CLAUDE.md
  # Replace the example rules in src/rules/ with the game's rules`)
      return 0
    } catch (err) {
      console.error(`Could not create the game: ${(err as Error).message}`)
      return 1
    }
  }
  if (command === 'forge') {
    try {
      if (rest.includes('--setup')) {
        console.log(`Headless Blender ready: ${ensureBlender()}`)
        return 0
      }
      const script = rest.find((a) => !a.startsWith('--') && a !== option(rest, '--out'))
      if (!script) {
        console.error('Missing the forge script. Example: fw forge assets/ramp.py --out public/models')
        return 1
      }
      const reports = runForge(script, option(rest, '--out') ?? 'assets-out')
      if (reports.length === 0) console.log('The script ran but did not call finish(): nothing exported.')
      for (const r of reports) console.log(formatForgeReport(r))
      return 0
    } catch (err) {
      console.error(`forge: ${(err as Error).message}`)
      return 1
    }
  }
  if (command === 'sync') {
    const dir = option(rest, '--dir')
    if (!dir) {
      console.error('Missing the game folder. Example: fw sync --dir ../my-game')
      return 1
    }
    try {
      const { before, after } = syncGame(dir, FRAMEWORK_ROOT)
      const from = before ? `${before.version}${before.commit ? ` (${before.commit})` : ''}` : 'no copy'
      console.log(`Framework in ${dir}: ${from} → ${after.version}${after.commit ? ` (${after.commit})` : ''}
Next: cd ${dir} && npm install && npm run check, read CHANGELOG.md for what changed, then commit.`)
      return 0
    } catch (err) {
      console.error(`Could not sync: ${(err as Error).message}`)
      return 1
    }
  }
  if (command === 'perf') {
    const dir = option(rest, '--dir') ?? process.cwd()
    const build = option(rest, '--new')
    // Prototype: missing measurements and low FPS are warnings. From the vertical slice on: --strict blocks.
    const strict = rest.includes('--strict')
    try {
      if (build) {
        const when = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`
        addBatch(dir, build, when, strict)
        console.log(`Batch registered (build ${build}), waiting for a headset measurement.`)
      }
      const report = readPerf(dir, strict)
      console.log(formatPerf(report))
      for (const w of report.warnings) console.warn(`  ⚠ ${w}`)
      for (const e of report.errors) console.error(`  ✖ ${e}`)
      return rest.includes('--check') && report.errors.length > 0 ? 1 : 0
    } catch (err) {
      console.error(`✖ ${(err as Error).message}`)
      return 1
    }
  }
  if (command === 'sdk') {
    const pinned = pinnedIwsdkVersion(FRAMEWORK_ROOT)
    const dir = join(FRAMEWORK_ROOT, 'packages/base/src/overrides')
    const { overrides, issues } = inventoryOverrides(dir, pinned)
    console.log(`Pinned IWSDK: ${pinned} · overrides: ${overrides.length}`)
    for (const o of overrides) {
      console.log(`  ${o.file}\n    replaces: ${o.replaces ?? '?'}\n    reason: ${o.reason ?? '?'}\n    verified with: ${o.iwsdk ?? '?'}`)
    }
    for (const i of issues) console.error(`  ✖ ${i.file}: ${i.problem}`)
    return rest.includes('--check') && issues.length > 0 ? 1 : 0
  }
  console.error(`Unknown command: ${command}\n\n${HELP}`)
  return 1
}

process.exitCode = main(process.argv.slice(2))
