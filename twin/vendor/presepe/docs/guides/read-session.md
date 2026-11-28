# Read the latest play session

Logs live on the `logs` branch of the game's repo (`logs/<day>/<session>-<part>.json`, screenshots `<session>-cap-<name>.jpg`), written by the game's Vercel function `api/logs` (see `docs/decisions.md`). Until `fw logs` exists, read them by hand: `git fetch --depth=1 origin logs` and look at `git show FETCH_HEAD:logs/<day>/...`.

What `fw logs --latest` (pending) will do:

1. Fetch the `logs` branch and find the game's latest session (by channel and build).
2. Summarise: build, device, length, mean FPS and p95 per scene, janks, draw calls and triangles, errors.
3. First-five-minutes funnel (`funnelReport` in `@presepe/telemetry`): which milestone was late or missed.
4. Unusual events and screenshots, in order.
5. Fill in the batch's measurement in `perf/batches.jsonl`.
6. Read all this before asking Roberto anything: he does not have to describe the bugs.
