# Make a real-time game

For games where several units act at once (tactics, action, simulations with NPCs). Turn-based games keep using
`GameDefinition`; nothing in this guide changes them.

## 1. The contract (`RealtimeDefinition` in `@presepe/core`)

```ts
import { defineRealtimeGame, Rng, seedRng } from '@presepe/core'

export const game = defineRealtimeGame<State, Action, Event, Config>({
  kind: 'realtime',
  id: 'my-game',
  version: 1,
  tickRate: 20,                       // fixed simulation rate, 20–30 Hz
  defaultConfig: { /* … */ },
  setup: (config, seed) => ({ rng: seedRng(seed), /* … */ }),
  playerCount: (s) => /* seats */,
  validate: (s, player, action) => null /* or a readable reason */,
  step: (s, tick, inputs) => ({ state: /* new state */, events: [/* … */] }),
  result: (s) => null /* or { winners, reason } */,
  bot: (s, player, tick, rng) => [/* commands this tick, usually none */],
  sampleActions: (s, player, rng) => [/* valid random commands, for the fuzzer */],
})
```

Rules:
- `step` runs once per tick (tick = 0, 1, 2…) with that tick's commands. NPCs, patrols, movement, timers and physics
  all advance inside `step`. Count time in ticks (`seconds * tickRate`), never in milliseconds.
- Commands arrive in canonical order (`sortInputs`): by player, then in arrival order. Resolve conflicts with a fixed
  rule inside `step` (e.g. lowest unit id first), never by arrival time.
- `validate` is called at the edge (`stepChecked`, the loop's `submit`, the server), one command at a time against
  the state before the tick. `step` can assume each command is valid, but must resolve commands that conflict
  together (two orders for one unit, two units into one cell) with a fixed rule.
- Commands address units inside the action (`{ kind: 'move', unit, x, y }`); a player can order many units in the
  same tick.
- Same purity as turn-based rules: plain JSON state, `Rng` from `state.rng`, no clock, no `Math.random`, no
  mutation. The determinism lint covers `src/rules/**`.
- Keep the state bounded: event logs, trails and dead entities are removed or capped (the fuzzer's `bounded` check).

Reference example: `gridGame` in `packages/core/src/testGrid.ts` (units on a grid, move orders, a patrolling guard).

## 2. The shell (`@presepe/loop`)

```ts
import { createRealtimeLoop, lerp } from '@presepe/loop'

const loop = createRealtimeLoop(game, { seed, maxCatchUpTicks: 4 })

// every rendered frame (XR frame callback):
const out = loop.advance(dtMs)          // runs 0..4 ticks; never tied to the frame rate
director.play(out.events)               // read before the next advance: the object is reused
scene.render(loop.previous, loop.state, loop.alpha)   // interpolate: lerp(prev.x, cur.x, alpha)

// input → commands
const reason = loop.submit(player, { kind: 'move', unit, x, y })   // null = queued for the next tick

// pause and planning (single player)
loop.pause('plan')          // no ticks, no time accumulates
loop.submit(0, orderA); loop.submit(0, orderB)   // planned orders wait in loop.pending
loop.resume('plan')         // they all enter the same tick

// VRC Functional.2: pause when the system asks
onHidden(() => loop.pause('hidden'))
onVisible(() => loop.resume('hidden'))   // does not cancel the player's own 'plan' pause
```

- Pause reasons are independent: play resumes only when none is left.
- A long frame runs at most `maxCatchUpTicks` ticks and drops the rest (`out.dropped`): the game slows down for an
  instant instead of freezing. Report `dropped` to telemetry.
- Bad frame times (0, negative, NaN, Infinity) are ignored. When the match ends, `alpha` becomes 1 so the final
  state is shown fully.
- `loop.replay()` gives seed + every (tick, player, action): attach it to bug reports and saves.
- Multiplayer (when `net` exists): the server runs the same `stepChecked`; pause is a lobby decision, not a loop call.

## 3. Checks

- `scripts/fuzz.ts` and `scripts/simulate.ts` stay the same (`fuzzMain(game, { invariants })`): the kind is detected.
  Real-time fuzzer options: `actionRate`, `maxTicks`, `endless` (sandbox games), `maxStateBytes`,
  `maxEventsPerTick`, `stallTicks`, `progressKey` (what counts as the world changing; default: the state without
  `rng` and `tick` — leave out any other clock the state carries).
- Game invariants receive `{ prev, state, tick, inputs, events }`.
- Every fixed bug keeps its replay as a test (`replayRealtime`).

## 4. Performance budget

- Target: one `step` with ~50 entities costs **well below 1 ms** in Node (the tick period at 20 Hz is 50 ms, but the
  step shares the frame with rendering).
- Framework reference (`npm run bench:tick`, toy grid game, 48 units + 2 guards, Node 22, container CPU,
  2026-11-14): mean **0.011–0.020 ms**, p99 0.04–0.10 ms. Rare maxima of 4–8 ms are garbage collection or JIT
  warm-up, not the step.
- Each game adds `scripts/bench.ts` with `benchMain(game, { config })` and records its number in its brief.
- On the headset, once there is a scene, measure per scene: `logic` ms per frame (the loop's `advance`), ticks
  dropped per minute, garbage collections per minute, and FPS/p95 in `perf/batches.jsonl`. The step creates new
  objects every tick (immutable state); if GC shows up in the headset numbers, reduce copying in `step` (structural
  sharing, flat arrays) before anything else.
