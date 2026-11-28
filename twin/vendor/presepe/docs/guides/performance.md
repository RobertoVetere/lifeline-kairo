# Investigate performance

Target: steady 72 FPS on Quest 3 in every scene (VRC Quest.Performance.1, required). It is a condition of all development: every batch is measured on the headset and registered in `perf/batches.jsonl`; `fw perf --check` blocks progress without a measurement or with a scene below 72 unless a justified exception is given. Per-scene budgets: ≤120 draw calls per eye, ≤250 k triangles, ≤3 transparent layers, 0 live text, 0 garbage per frame.

1. Measure before touching anything: telemetry samples per scene (fps, p95, janks, logic ms, draw-submission ms, draw calls, triangles).
2. Separate CPU from GPU: if logic + draw submission leave room in the 13.9 ms budget and it still misses, it is the GPU.
3. Per-category bench (`?bench`): hide ALL transparent things, then add one category at a time (removing them one by one gives ±3 FPS of noise).
4. Usual suspects, in order: transparent layers, live text, no multiview (everything ×2), models with too many visible triangles in the main scene, shadows being recomputed, garbage in hot loops.
5. Fix one thing, measure again and log before/after in the batch.
6. Instrumentation is never left on in a normal match.

Pending: the tools (bench, screenshots, draw calls per category) arrive with the scene packages.
