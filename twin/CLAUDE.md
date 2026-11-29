# Lifeline Twin — notes for Claude

Game built with **presepe-fwk**. Talk to Roberto in Spanish, directly. Everything in this repo (code, comments,
messages, docs, commit messages) is in **English**.

This file holds ONLY what is specific to this game. The general method lives in the `metodo-juegos-webxr` skill and
how the framework works in `vendor/presepe/` (its packages, `docs/` and `CHANGELOG.md`, pinned in `VERSION.json`).
This repo is self-contained: no other repo is needed to build, check or deploy. Never edit `vendor/presepe/` (it is
replaced with `fw sync` from the framework); framework improvements go to `proposals.md`. Never copy anything here
from other games.

## Brief
Three-line summary (the full brief is in `docs/brief.md`):
- Fantasy: see inside a car, X-ray style, while a real QNX arbiter decides how to rescue a child left alone in it.
- Core loop: pick a scenario → play → watch units light up and messages travel → pause, scrub, inspect any unit.
- Why XR: the car at real size in your room (AR) or sitting next to the child seat (VR) makes the stakes physical.

## Current phase
- Phase: **prototype** (QNX Global Hackathon entry, deadline 15 Dec 2026)
- Next gate: Roberto reviews the prototype in the browser and on Quest

## Workflow
- **Freedom first.** Use whatever makes Roberto's idea real, fast: search the web, install any npm library (three,
  react-three-fiber, IWSDK, physics engines, asset loaders…), download free assets, write your own code. The
  framework in `vendor/presepe/` is a toolbox (logs, telemetry, real-time loop, fuzzer, URL modes), not a cage:
  take what helps, ignore the rest. Ask Roberto only before decisions that are hard to undo.
- Speed of iteration is the goal: small batch → push to `main` (one push per batch, it deploys on Vercel) → Roberto
  tries it on the headset → read the logs → next batch.
- `npm run check` (types, lint, tests) green before each push.
- **Measure, don't block.** Register each batch (`npx fw perf --new <sha>`) and its Quest FPS in
  `perf/batches.jsonl`; while prototyping, low FPS and missing measurements are warnings. From the vertical slice on,
  switch the `perf` script to `fw perf --check --strict` and 72 FPS per scene blocks. The emulator does not count.
- If the game has rules worth testing (turns, units, scoring), keep them pure in `src/rules/` and run the fuzzer
  (`npm run fuzz`) after touching them; the determinism lint applies only there. Physics or feel prototypes do not
  need it: delete the example rules if they do not fit.
- Meta's rules (VRC, `vendor/presepe/docs/vrc-meta.md`): do not design against them (the hand system gesture is
  reserved, graphics within 4 s, pause when the headset is removed, never leave the player stuck); the full list is
  a checklist before publishing.
- Assets: build them yourself with forge (`npx fw forge assets-src/<name>.py --out public/models`), look at the
  preview it renders, iterate; guide in `vendor/presepe/docs/guides/asset.md`.
- Before big design changes: talk it over with Roberto first.

## Game architecture
- `src/rules/` (optional) pure rules (the `@presepe/core` contract), `balance.ts` with every number, `invariants` for the fuzzer. Turn-based games use `GameDefinition` (the example); real-time games (simultaneous units, NPCs, pause and planning) use `RealtimeDefinition` and `@presepe/loop`: see `vendor/presepe/docs/guides/realtime.md`.
- `scripts/` fuzzer and simulator.
- The scene (rendering, XR, UI) uses whatever fits the game; record the choice in `docs/decisions.md`.

## Game rules (current)
No game rules: the twin replays decisions recorded from the QNX arbiter (`../sessions/*.jsonl`, format in `src/session.ts`). The decision logic lives in `../core/arbiter.c`.

## Batch log
Most recent on top. Each batch: date and time, build (sha), what changed, what was measured (FPS per scene), what to watch.

- 2026-11-29 02:20 — family minivan (CC BY, prepared with forge, front door glass split so it rolls down); "Try to break it" inside the headset (panel buttons); new recorded scenario where the radar ECU dies mid-rescue and QNX carries on fail-safe. Not yet measured on Quest.
- 2026-11-29 01:30 — sessions recorded through QNX + 5 STM32 ECUs on CAN FD (HIL); inspector shows ECU state, classifier verdict and raw CAN frames; "Try to break it" panel runs `core/` compiled to WebAssembly (`public/sandbox/lifeline.wasm`, built with `make -C core wasm`) live while the visitor drags the controls. Not yet measured on Quest.
- 2026-11-28 23:50 — first prototype: X-ray car (Khronos CarConcept, CC BY), 8 units with harness and message pulses, cabin heat volume, radar point cloud, airflow, lights/horn/alarm/eCall effects, HUD with escalation ladder, QNX timing and inspector, timeline with recorded fault injections, XR panel with controller/hand selection. Replays 5 sessions recorded on QNX OS 8.0. Not yet measured on Quest.

## Parked
_Things Roberto decided not to touch for now, with the reason._

## Approved ideas for later
_Ideas Roberto approved that are not due yet._

## Proposals for the framework
What this game discovers that would help every game goes to `proposals.md`, in generic terms.
