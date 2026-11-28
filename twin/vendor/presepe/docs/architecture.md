# Architecture

Every presepe game has the same shape: **a pure core that decides, and a shell that shows, listens and talks to the
world.** The core never knows about the headset, the network or the clock; the shell never decides game outcomes.
Everything below follows from that, and the parts marked *enforced* are checked by `npm run check`.

## 1. Layers

```
                ┌──────────────────────────────────────────────────────────────┐
  game repo     │  src/rules/  (pure rules + balance + invariants)             │  ← decides
                │  src/scene/, src/ui/ … (shell: what the player sees/does)    │  ← shows, listens
                └──────────────────────────────────────────────────────────────┘
                              │ uses                          │ uses
                ┌─────────────▼──────────────┐   ┌────────────▼──────────────────────────────┐
  framework     │ core  (contracts, Rng,     │   │ shell packages: loop, telemetry, platform,│
  (presepe-fwk) │       replays)             │   │ scene, xr, ui, audio, save, net, store    │
                │ sim   (simulator, fuzzer)  │   │                │                          │
                └────────────────────────────┘   │        ┌───────▼────────┐                 │
                                                  │        │ base (the door) │                 │
                                                  │        └───────┬────────┘                 │
                                                  └────────────────┼──────────────────────────┘
                                                                   ▼
                                                        IWSDK → three.js / WebXR
  tooling: cli, config (never imported at runtime)
```

## 2. Dependency rule (*enforced*)

A layer may only import what its row allows. The lint (`no-restricted-imports`, one block per layer in
`eslint.config.mjs` and `RULES_LAYER` in `packages/config/eslint.mjs`) fails otherwise.

| Layer | May import | Must not import |
| --- | --- | --- |
| `@presepe/core` | nothing (relative files only) | any `@presepe/*`, `node:*`, three, IWSDK |
| `@presepe/sim` | `@presepe/core` | anything else from presepe, three, IWSDK |
| `@presepe/forge` | nothing (Python run by `fw forge`; never shipped to the browser) | — |
| `@presepe/loop` | `@presepe/core` | anything else from presepe, `node:*` (runs in the browser), three, IWSDK |
| `@presepe/telemetry`, `@presepe/platform` | nothing from presepe | `node:*` (they run in the browser), three, IWSDK |
| `@presepe/base` | `@iwsdk/*` (it is the door) | other `@presepe/*` |
| `@presepe/cli`, `@presepe/config` | Node built-ins | runtime packages, IWSDK |
| Future shell packages (`scene`, `xr`, `ui`…) | `core`, `base`, `telemetry`, `platform` | `@iwsdk/*` directly |
| A game's `src/rules/` | `@presepe/core` (and `@presepe/sim` for invariant types) | everything else: three, IWSDK, Node, React, shell packages |
| A game's shell | its rules + framework packages | `@iwsdk/*` directly |

New package → new row here and a new layer block in `eslint.config.mjs`.

## 3. One-way data flow

```
 hands / controllers / gaze / UI
            │  (intent)
            ▼
     action  ──► legalActions? ──► apply(state, player, action) ──► { state', events }
                                                                        │
              ┌─────────────────────────────────────────────────────────┤
              ▼                         ▼                               ▼
     scene reads state'        director plays events          telemetry observes events
     (renders the truth)       (animations, sound, haptics)   (logs, funnel, errors)
```

### Real-time games: the same flow, driven by ticks

```
 XR frame (72–120 Hz)                      fixed ticks (tickRate, e.g. 20 Hz)
 ────────────────────                      ──────────────────────────────────
 hands / UI ─► command ─► loop.submit ─► pending ─┐
                          (validate)               │  loop.advance(dtMs): 0..maxCatchUp ticks
                                                   ▼
                                   step(state, tick, inputs in canonical order) ──► { state', events }
                                                   │
 scene renders lerp(previous, state, alpha) ◄──────┤
 director plays events                     ◄───────┤
 telemetry: ticks, dropped, logic ms       ◄───────┘
```

- The tick rate is a rule of the game; the frame rate is a property of the device. They never meet: the loop
  converts elapsed time into ticks and the scene interpolates between the last two states.
- Pause and planning are shell concepts: paused = `advance` runs nothing; planned orders wait in `pending` and enter
  together in the next tick. The rules never see a pause, so replays and the server stay simple.
- The loop gets time only through `advance(dtMs)` (deterministic lint on `packages/loop`), so it can be tested and
  replayed without a clock.

### Rules for both kinds

- **Input never mutates state.** The shell turns gestures into **actions**; only `apply` produces a new state.
  The same path serves local play, bots, replays and the multiplayer server (`applyChecked`).
- **The scene renders the truth; it does not own it.** Visual-only state (tweens, hover, particles) lives in the
  shell and can be thrown away at any time without changing the match.
- **Events are the only bridge from rules to presentation.** The director turns them into animations, sound and
  haptics. Rules never call the scene.
- **Game truth is not stored in ECS components.** ECS holds the view of the world; the rules' state is the source of
  truth and the view is derived from it.

## 4. Patterns we use (and why)

| Pattern | Where | Why |
| --- | --- | --- |
| Functional core, imperative shell | `src/rules/` vs. everything else | Pure rules can be simulated, fuzzed, replayed, saved and synced over the network. *Enforced:* determinism lint + fuzzer `purity`/`determinism` checks. |
| Ports and adapters | `@presepe/base` (SDK), `Transport` in telemetry; later `Clock`, `Storage`, `Network` | The core and the shell depend on interfaces; the outside world plugs in. Tests use in-memory adapters. |
| Entity–Component–System | scene, from IWSDK | Components are **data only**; systems are behaviour, one responsibility each; systems talk through components and events, not direct calls. |
| Event sourcing (light) | replays = seed + list of actions (real time: + tick of each command) | Any match, bug report or save can be reproduced exactly. |
| Command | actions | Input, bots, network and replays all speak the same language. |
| Fixed time step | `@presepe/loop` | Deterministic simulation at a rate independent of the device; interpolation for smooth rendering. |

## 5. SOLID, adapted to ECS + pure functions

- **Single responsibility:** one system = one behaviour; one package = one reason to change; rules split by topic
  inside `src/rules/` when they grow.
- **Open/closed:** extend with new components, systems and `if_config_presepe` overrides; never edit the SDK or
  another system to add a feature.
- **Liskov:** barely relevant — we avoid inheritance. Where an interface has several implementations (transports,
  storage), every implementation must pass the same tests.
- **Interface segregation:** small, specific interfaces (`Transport` has `send` and an optional `sendOnUnload`).
  The SDK surface we use is a closed, named list (`packages/base/src/iwsdk.ts`).
- **Dependency inversion:** depend on interfaces injected at the edge (clock, transport, storage), never on globals,
  so everything can be tested without a headset.

Forcing classes and inheritance onto ECS and pure rules would make the code worse; composition is the default.

## 6. Coding standards

- English everywhere: code, comments, messages, docs, commit messages.
- TypeScript strict, `noUncheckedIndexedAccess`, erasable syntax only (no enums, namespaces or constructor parameter
  properties), imports with the `.ts` extension. Named exports; each package exposes its API through `src/index.ts`.
- Data is immutable by default (`readonly`); state is plain JSON.
- No global mutable state. The only exception is an explicitly named runtime store in the shell, documented at its
  definition.
- Errors: rules throw only on programming errors (an illegal action reaching `apply` is a bug — use `applyChecked`
  at the edges). The shell catches, reports to telemetry and keeps the player out of a dead end (VRC: never stuck).
  No silent `catch` without a comment saying why.
- Hot loops (per frame) allocate nothing: reuse buffers and vectors.
- Comments explain **why**, not what. Every public function has a doc comment and tests.
- A file over ~300 lines is a smell: split by responsibility.

## 7. Test pyramid

| Level | What | Status |
| --- | --- | --- |
| Unit | rules, utilities, every public function | in place |
| Property / fuzz | thousands of random matches with built-in + game invariants | in place (`@presepe/sim`) |
| Regression | every fixed bug keeps its replay as a test | in place (`replay`) |
| Contract | what we use from IWSDK exists with the expected shape and version | in place (`packages/base`) |
| Template | `fw new` generates a game that passes its own check and fuzzer (CI) | in place |
| Emulator walkthrough | automated first five minutes with simulated hands, screenshots compared to the previous ones, no console errors | pending (needs the scene packages) |
| Headset | FPS per scene on the Quest for every batch | in place (`fw perf` gate) |
| Independent review | for big batches, a separate agent that did not write the code reviews it before the push | process rule (see change-framework and close-batch guides) |

## 8. Performance as architecture

Budgets per scene (Quest 3): ≤120 draw calls per eye, ≤250 k triangles, ≤3 transparent layers, 0 live text in game
(baked UI), 0 garbage per frame, head-tracked graphics within 4 s. FPS are measured on the headset every batch
(`docs/guides/performance.md`). A design that cannot meet the budget is changed at design time, not optimised later.

## 9. Versioning

- Framework packages follow semantic versioning once published; until then the framework is versioned as a whole.
- Every user-visible change goes in `CHANGELOG.md` (what changed, what a game must do to update).
- Changing the `@presepe/core` contract is a breaking change: version bump, changelog entry and a decision entry.
- Games pin the framework version and update on purpose, never automatically.
