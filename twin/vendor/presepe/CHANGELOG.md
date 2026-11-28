# Changelog

Every user-visible change to the framework, most recent first. Each entry says what a game must do to update.

## 0.5.0 — 2026-11-25
Claude builds assets.

- `@presepe/forge` (new): headless Blender helpers (`box`, `cylinder`, `extrude_profile`, `boolean`, `join`,
  `import_glb`, `decimate`, `PALETTE`…), GLB export, 4-view preview with a 10 cm grid, budget report. Installs
  Blender 5.0.1 (`bpy`, Python 3.11) on first use.
- `@presepe/cli`: `fw forge <script.py> [--out <folder>]` and `fw forge --setup`.
- Guide `docs/guides/asset.md` rewritten around forge.
- What a game must do: `fw sync`; then `npx fw forge …` is available.

## 0.4.0 — 2026-11-14
A toolbox, not a cage.

- `@presepe/config`: the IWSDK door and the strict console rule only apply with `sdkDoor: true` (the framework);
  games import whatever they need. `jsx: react-jsx` in the base tsconfig.
- `@presepe/cli`: `fw perf --check` warns about unmeasured batches and low FPS; `--strict` makes them errors (and
  `--new` refuses a batch while the previous one is unmeasured only with `--strict`).
- Template `CLAUDE.md`: freedom first, measure without blocking, rules contract optional.
- What a game must do: `fw sync` from the framework; nothing else.

## 0.3.0 — 2026-11-14
Self-contained games.

- `@presepe/cli`: `fw new` copies the framework into the game (`vendor/presepe/`, pinned in `VERSION.json`); new
  `fw sync --dir <game>` replaces that copy with the current framework.
- Template: depends on `@presepe/loop`; its lint ignores `vendor/**`.
- What a game must do: games created before 0.3.0 run `npm run fw -- sync --dir <game>` once from the framework,
  then `npm install`.

## 0.2.0 — 2026-11-14
Deterministic real time.

- `@presepe/core`: `RealtimeDefinition` / `defineRealtimeGame` (fixed-step `step(state, tick, inputs)`), `isRealtime`,
  `sortInputs`, `stepChecked`, `playRealtimeMatch`, `replayRealtime`, real-time policies. Toy game `gridGame` in
  `@presepe/core/testing`.
- `@presepe/loop` (new): fixed-step loop for the shell with catch-up cap, interpolation (`previous`, `state`,
  `alpha`), pause with named reasons, planned orders and replay recording.
- `@presepe/sim`: `fuzzRealtime`, `simulateRealtime`, `benchRealtime`; `fuzzMain` and `simulateMain` detect the game
  kind; new `benchMain`. `SimReport` has an optional `tickRate`.
- Root script `npm run bench:tick` (tick cost budget).
- What a game must do: nothing for turn-based games. Real-time games follow `docs/guides/realtime.md`.

## 0.1.0 — 2026-11-13
First version of the skeleton.

- `@presepe/core`: game contract (`GameDefinition`), seeded `Rng`, `playMatch`, `replay`, `applyChecked`.
- `@presepe/sim`: balance simulator and fuzzer with built-in and game invariants.
- `@presepe/telemetry`: telemetry client (events, samples, first-five-minutes milestones, screenshots, consent), frame meter, funnel report.
- `@presepe/platform`: standard URL modes and on-screen stamp.
- `@presepe/base`: the only door to IWSDK 1.1.0, with contract tests and `if_config_presepe` overrides.
- `@presepe/config`: shared TypeScript and ESLint configuration (determinism, SDK door, dependency rule).
- `@presepe/cli`: `fw new`, `fw perf` (FPS gate), `fw sdk` (override inventory).
- Template game, task guides, architecture, Meta VRC list, decisions log.
- Everything in English.
