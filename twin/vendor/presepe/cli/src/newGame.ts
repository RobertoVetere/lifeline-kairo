/**
 * `fw new <id>`: creates a new game by copying `templates/game` and customising it.
 *
 * The framework is copied inside the game (`vendor/presepe`, see vendor.ts), so the game repo is self-contained:
 * it clones, installs, checks and deploys on its own.
 */

import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { linkVendored, vendorFramework } from './vendor.ts'

export const FRAMEWORK_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const TEMPLATE = join(FRAMEWORK_ROOT, 'templates/game')
const PLACEHOLDER_ID = 'template-game'
const PLACEHOLDER_NAME = 'Template Game'
const TEXT_FILES = /\.(ts|mjs|json|jsonl|md)$/
const SKIP = new Set(['node_modules', 'dist', '.DS_Store'])

export interface NewGameOptions {
  /** kebab-case identifier: repo name, package name and `game.id`. */
  readonly id: string
  /** Display name. Defaults to the id in title case. */
  readonly name?: string
  /** Target folder. Defaults to next to the framework: `../<id>`. */
  readonly dir?: string
  /** Framework root (for tests). */
  readonly frameworkRoot?: string
}

export function validateId(id: string): string | null {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id)) return 'the id must be kebab-case: lowercase letters, digits and dashes (e.g. "my-game")'
  if (id.length > 40) return 'the id is too long (max 40 characters)'
  if (id === PLACEHOLDER_ID) return "that id is the template's own"
  return null
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    if (SKIP.has(entry)) return []
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

function titleCase(id: string): string {
  return id
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

/** Creates the game and returns the folder it was created in. */
export function newGame(options: NewGameOptions): string {
  const problem = validateId(options.id)
  if (problem) throw new Error(problem)
  const root = options.frameworkRoot ?? FRAMEWORK_ROOT
  const template = options.frameworkRoot ? join(root, 'templates/game') : TEMPLATE
  const target = resolve(options.dir ?? join(root, '..', options.id))
  if (existsSync(target) && readdirSync(target).filter((f) => f !== '.git').length > 0) {
    throw new Error(`folder ${target} already exists and is not empty`)
  }
  const name = options.name ?? titleCase(options.id)

  cpSync(template, target, { recursive: true, filter: (src) => !SKIP.has(src.split(/[\\/]/).pop() ?? '') })

  for (const file of walk(target)) {
    if (!TEXT_FILES.test(file)) continue
    let text = readFileSync(file, 'utf8')
    text = text.split(PLACEHOLDER_ID).join(options.id).split(PLACEHOLDER_NAME).join(name)
    if (file.endsWith('package.json') && dirname(file) === target) text = linkVendored(text)
    writeFileSync(file, text)
  }
  vendorFramework(target, root)
  writeFileSync(join(target, '.gitignore'), 'node_modules/\ndist/\ncoverage/\n*.log\n.env\n.env.*\n')
  return target
}
