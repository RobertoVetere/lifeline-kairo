# Framework decisions

One entry per decision, most recent on top. A decision is not reopened without new data.

## Pending (Roberto decides)
- **Framework visibility:** private or open source.
- **Default monetisation:** paid game, or free demo with unlock.
- **Launch languages:** Spanish and English; Italian?
- **Validation game:** which idea is built first using only the framework.

## 2026-11-14 — Deterministic real time in the core contract
- Decision (approved by Roberto): `@presepe/core` gets a second contract next to `GameDefinition`:
  `RealtimeDefinition` (`kind: 'realtime'`, fixed `tickRate`), with a pure `step(state, tick, inputs)` that
  receives every command of the tick (any player, any unit) in canonical order (by player, then arrival). NPCs and
  patrols advance inside `step`. Replays are seed + ticks + list of (tick, player, action). The fuzzer, simulator and
  replays support it; new fuzzer checks `validity`, `bounded` (state size and events per tick) and a time-based
  `progress`. Pause, planning (orders queued while paused enter the same tick) and interpolation live in the new
  shell package `@presepe/loop`, which never reads a clock (`advance(dtMs)`).
- Turn-based games are unchanged; no adapter needed.
- Why: the framework only allowed one player acting at a time; real-time tactics with simultaneous units, a planning
  pause and NPCs were impossible.
- Rejected alternatives: modelling real time as very short turns (`toAct` per unit, breaks simultaneity and pause);
  variable time step (`dt` in the rules, breaks determinism and replays); pause inside the rules (the core would
  depend on presentation).

## 2026-11-13 — Logs on GitHub, hosting on Vercel
- Decision: every game is hosted on **Vercel** (each push to `main` = one deploy). Telemetry goes to **GitHub**: a Vercel function (`api/logs`) receives each batch and writes it with the GitHub contents API to the **`logs` branch of the game's own repo**, as `logs/<day>/<session>-<part>.json` (screenshots as `logs/<day>/<session>-cap-<name>.jpg`), retrying on 409. The GitHub token lives only in a secret Vercel environment variable (`GITHUB_LOGS_TOKEN`, fine-grained, Contents read/write on that repo). Reading a session = `git fetch origin logs`.
- Deploy hygiene (lessons already paid for): the `logs` branch carries its own `vercel.json` with `"git": { "deploymentEnabled": false }` and `main`'s `vercel.json` disables deploys for `logs`, otherwise every log write is a deploy and the free plan's 100 builds/day limit freezes production; `index.html` is served with `Cache-Control: no-cache` so the headset never loads an old build.
- Privacy (VRC Privacy.4): a player's data is deleted by removing their session files from the `logs` branch; the session id is shown in the game's settings.
- Why: it is the method already proven in production; no extra service, free, and the agent reads sessions with plain git.
- Rejected alternative: our own storage (Cloudflare R2) and Cloudflare Pages.

## 2026-11-13 — Architecture written down and enforced
- Decision: `docs/architecture.md` defines the layers, the dependency rule, the one-way data flow, SOLID adapted to ECS + pure functions, coding standards, the test pyramid and versioning. The lint enforces the dependency rule per package and for every game's `src/rules/`.
- Why: what is implicit is exactly what a new chat does not inherit; a rule that is not checked erodes.
- Rejected alternative: leave it to review.

## 2026-11-13 — Everything in English
- Decision: code, comments, messages, docs and commit messages are in English, in the framework and in every game. Conversations with Roberto stay in Spanish.
- Why: Roberto's request; English is the language of the SDK, the libraries and the stores.
- Rejected alternative: Spanish (the first version of the skeleton).

## 2026-11-13 — FPS are a condition of all development
- Decision: every step forward is measured on the headset and nothing moves on without that measurement. Automatic gate `fw perf --check` in every game's check over `perf/batches.jsonl`: it fails if a previous batch is not measured, if a scene drops below 72 FPS without a justified `exception`, or if the measurement does not come from the headset.
- Why: performance problems found late cost days; measured every batch, it is clear which change caused them.
- Rejected alternative: measuring only before publishing.

## 2026-11-13 — Meta's VRCs are mandatory
- Decision: every required VRC is always met, and recommended ones whenever the framework can provide them out of the box. `docs/vrc-meta.md` lists them with how presepe covers each; every new package updates it. The first-frame target drops from 6 to 4 s (Quest.Performance.3).
- Why: no VRC, no store; designing against them from the start avoids rework at the end.
- Rejected alternative: checking them only at publishing time.

## 2026-11-13 — Research the official SDK on day one
- Decision: in any new project (the framework, or a game needing something outside it), before choosing technology, research the platform's official SDK and existing libraries and run a small comparative test.
- Why: a previous project started with the familiar stack and, when the official SDK showed up, switching already cost too much.
- Rejected alternative: choosing by habit.

## 2026-11-13 — Extend IWSDK, never modify it
- Decision: one door to the SDK (`@presepe/base`; the lint forbids importing `@iwsdk/*` anywhere else); a contract with what we use and tests that check it; exact pinned version; behaviour changes live in our own files in `packages/base/src/overrides/` with the `if_config_presepe` header (replaces, reason, verified version), which `npm run sdk` inventories and validates. Guide: `docs/guides/sdk.md`.
- Why: a Meta update is solved in a single place and never silently breaks the games.
- Rejected alternative: marking blocks inside Meta's code (they would have to be re-applied by hand on every update); kept only as a last resort with patch-package.

## 2026-11-13 — IWSDK as the rendering base
- Decision: presepe-fwk is built on top of IWSDK (Meta's official WebXR SDK, MIT, Three.js + ECS), pinned at 1.1.0. Whatever is needed gets optimised later, by measuring.
- Why: it ships, maintained by Meta, hands, grabbing (one hand, two hands, distance), poke, gaze and pinch, spatial UI (UIKitML), Havok physics, spatial audio, room understanding (planes, meshes, anchors) and an emulator. Building and maintaining that ourselves, multiplied by every game, would cost more than the freedom we give up. Underneath it uses the pieces we already know (three.js, pmndrs).
- Rejected alternative: React Three Fiber with our own modules (more freedom, but all the input and XR maintenance would be ours).

## 2026-11-13 — Determinism enforced by lint
- Decision: in `src/rules/**` (and in `@presepe/core`) ESLint forbids `Math.random`, `Date.now`, `performance.now`, `new Date()`, `setTimeout` and `setInterval`.
- Why: rules must be pure for the simulator, fuzzer, replays, saving and multiplayer to work. Better caught by the lint than found in a match.
- Rejected alternative: relying on review.

## 2026-11-13 — TypeScript 5.9 and erasable syntax
- Decision: TypeScript ~5.9 with `erasableSyntaxOnly`; `.ts` files run directly on Node ≥ 22.18 (no build step) and import with the `.ts` extension.
- Why: scripts (fuzzer, simulator, CLI) start with no build step. TypeScript 7 is not yet supported by typescript-eslint.
- Rejected alternative: tsx, or compiling everything to `dist/`.

## 2026-11-25 — forge: headless Blender to build assets
- Decision (Roberto): Claude builds assets itself. `@presepe/forge` runs the official Blender Python module (`bpy`
  5.0.1 wheel, Python 3.11 in an isolated uv environment under `~/.cache/presepe/`, installed on first use) with
  modelling helpers; `fw forge <script.py>` exports GLB, renders a 4-view preview Claude reads and writes a budget
  report. Organic shapes can come from image-to-3D models (TRELLIS.2, Hunyuan3D) and be cleaned with forge.
- Why: building assets by hand in three.js code was slow and could not be inspected; Blender gives the full modelling
  toolset and a render Claude can look at, with no screen.
- Rejected alternatives: the community "Blender MCP" add-ons (they drive a Blender window on the user's computer, not
  a headless agent), and a modelling library in JavaScript (far fewer tools, no preview render).

## 2026-11-14 — A toolbox, not a cage
- Decision (Roberto): the framework must make games faster, never slower. Games may use any library, SDK, asset or
  technique, and their agent searches the web and installs what it needs. IWSDK is recommended, not imposed (the
  SDK-door lint only applies inside the framework). The game check no longer blocks on FPS while prototyping
  (`fw perf --check` warns; `--strict` from the vertical slice on). The rules contract and fuzzer are optional and
  the determinism lint applies only to a game's `src/rules/`. Console logging is allowed in games; JSX is enabled.
- Why: with the strict version, the first game moved much slower than the previous game built without a framework.
  What made that one fast — logs Claude reads, headset measurement, one push per batch, free choice of libraries —
  stays; the gates move to when a game has proven it is fun.
- Supersedes: in games, "IWSDK as base / extend, never modify" as an obligation, and the blocking FPS gate from day one.

## 2026-11-14 — The framework travels inside each game (`vendor/presepe`)
- Decision: `fw new` copies every framework package into the game's `vendor/presepe/` and the game depends on them
  by local path (`file:./vendor/presepe/core`). The copy is pinned (`VERSION.json`: version + commit) and only
  replaced on purpose with `fw sync --dir <game>` run from the framework; nobody edits it by hand.
- Why (Roberto): a game chat must start from solid foundations with just the game repo — clone, install, check,
  deploy on Vercel — without juggling a second repo or tokens. The previous `file:../presepe-fwk/...` links needed
  both repos side by side and Vercel could not build them.
- Supersedes: "Games linked by path until there is a registry" (2026-11-13).
- Rejected alternatives: a private registry (GitHub Packages: scope must match the owner, tokens in every Vercel
  project and session, a publish workflow; reconsider with many games), and cloning the framework during the
  Vercel build (fragile, unpinned).

## 2026-11-13 — One repo for the framework and one per game
- Decision: `presepe-fwk` (private) holds only the framework; each game lives in its own private repo.
- Why: each chat sees only its game (no contamination), parallel sessions do not clash on the same `main`, a broken game does not block the others and each deploys on its own.
- Rejected alternative: a monorepo with `games/` (simpler, but the protections would depend on discipline).

## 2026-11-13 — Turn-based or discrete-action contract in v1
- Decision: `GameDefinition` models games where one player acts at a time (`toAct`). Light real-time (server ticks) will be added as a contract extension when a game needs it.
- Why: it covers board, strategy, puzzle and card games, which is where Meta pushes seated hand-tracked games, and it is the cheapest to make multiplayer.
- Rejected alternative: designing for real time now without a game asking for it.

## 2026-11-13 — Name
- Decision: **presepe-fwk**. Packages use the `@presepe/` prefix.
- Why: the Neapolitan presepe is miniature worlds full of figurines that come to life, which is exactly a mixed-reality tabletop game.
