# Close a batch

1. Check the previous batch is measured on the headset (`npx fw perf`). If it is not, measure it first: no progress without a measurement.
2. `npm run check` green (and the long fuzzer if rules changed). For a big batch (new system, contract change, many files), ask a separate agent that did not write the code to review the diff before pushing, and fix what it finds.
3. One commit (or a few) and a single deploy to the staging channel per batch. Register the batch: `npx fw perf --new <sha>`.
4. Log the batch at the top of "Batch log" in `CLAUDE.md`: date and time, build sha, what changed, what was measured (numbers), what to watch.
5. New decisions → `docs/decisions.md`. Anything useful for other games → `proposals.md`, in generic terms.
6. Measurement: when Roberto plays that build on the Quest, fill in the batch's `measure` in `perf/batches.jsonl` with mean FPS (and p95) per scene from the telemetry (source `telemetry`) or the bench (`bench`). A scene below 72 is fixed before going on, or justified with an `exception` (reason and plan) if Roberto accepts it.
7. Short message to Roberto (in Spanish): what to try on the headset, what to look at, and the next step with the most impact (looking at metrics and the funnel).
