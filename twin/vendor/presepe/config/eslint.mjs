// @ts-check
/**
 * ESLint configuration shared by the framework and every game.
 *
 *   // a game's eslint.config.mjs
 *   import { presepeEslint } from '@presepe/config/eslint'
 *   export default presepeEslint({ rootDir: import.meta.dirname })
 *
 * It enforces the architecture (docs/architecture.md):
 * - Determinism: `src/rules/**` (a game's rules) cannot use system randomness, the clock or timers.
 * - Inside the framework only (`sdkDoor`): one door to Meta's SDK, only `@presepe/base` imports `@iwsdk/*`. Games are free.
 * - Dependency rule: each layer may only import the layers allowed for it (`layers` option + game rules).
 */
import tseslint from 'typescript-eslint'

const deterministic = {
  'no-restricted-properties': [
    'error',
    { object: 'Math', property: 'random', message: 'Use the Rng from @presepe/core: randomness comes from the state seed.' },
    { object: 'Date', property: 'now', message: 'Rules do not read the clock: time comes in as an action or as config.' },
    { object: 'performance', property: 'now', message: 'Rules do not read the clock.' },
  ],
  'no-restricted-syntax': [
    'error',
    { selector: "NewExpression[callee.name='Date']", message: 'Rules do not read the clock.' },
    { selector: "CallExpression[callee.name='setTimeout']", message: 'Rules do not schedule time: they return events.' },
    { selector: "CallExpression[callee.name='setInterval']", message: 'Rules do not schedule time: they return events.' },
  ],
}

/** Import pattern shared by every layer except @presepe/base. */
export const IWSDK_DOOR = {
  group: ['@iwsdk/*'],
  message: 'Import from @presepe/base, never from @iwsdk/* directly (one door to the SDK; see docs/guides/sdk.md).',
}

/** A game's rules layer: pure, may only depend on @presepe/core (and @presepe/sim for invariant types). */
export const RULES_LAYER = {
  files: ['**/src/rules/**/*.ts'],
  patterns: [
    {
      group: ['@presepe/*', '!@presepe/core', '!@presepe/sim', 'three', 'three/*', 'node:*', 'react', 'react/*'],
      message: 'Game rules are pure: they may only import @presepe/core (and @presepe/sim for invariant types). See docs/architecture.md.',
    },
  ],
}

/**
 * @typedef {{ files: string[], patterns: object[], allowIwsdk?: boolean }} Layer
 * @param {{ rootDir: string, deterministicFiles?: string[], ignores?: string[], layers?: Layer[], sdkDoor?: boolean }} options
 *   rootDir: folder of the calling eslint.config.mjs (`import.meta.dirname`).
 *   layers: extra dependency rules (the framework passes one per package).
 *   sdkDoor: only the framework turns it on (its packages reach IWSDK through @presepe/base). Games are free to import
 *     IWSDK, three or any library directly.
 */
export function presepeEslint(options) {
  const layers = [...(options.layers ?? []), RULES_LAYER]
  return tseslint.config(
    { ignores: ['**/node_modules/**', '**/dist/**', ...(options.ignores ?? [])] },
    ...tseslint.configs.recommended,
    {
      languageOptions: { parserOptions: { tsconfigRootDir: options.rootDir } },
      rules: {
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
        // Games may log freely while prototyping; the framework keeps its console clean
        'no-console': options.sdkDoor ? ['error', { allow: ['warn', 'error'] }] : 'off',
        'no-restricted-imports': ['error', { patterns: options.sdkDoor ? [IWSDK_DOOR] : [] }],
      },
    },
    // One block per layer. Later blocks override earlier ones for the same files, so every layer
    // repeats the SDK door unless it is the door itself (allowIwsdk).
    ...layers.map((layer) => ({
      files: layer.files,
      rules: {
        'no-restricted-imports': ['error', { patterns: [...(layer.allowIwsdk || !options.sdkDoor ? [] : [IWSDK_DOOR]), ...layer.patterns] }],
      },
    })),
    {
      files: options.deterministicFiles ?? ['**/src/rules/**/*.ts'],
      ignores: ['**/*.test.ts'],
      rules: deterministic,
    },
    {
      files: ['**/scripts/**/*.{ts,mjs}', '**/cli/src/**/*.ts'],
      rules: { 'no-console': 'off' },
    },
  )
}
