# Change rules or balance

1. Read the "Game rules" section of the game's `CLAUDE.md` and `src/rules/balance.ts`.
2. Before touching numbers: `npm run simulate` and keep the report (it is the baseline).
3. Make the change. Every number lives in `balance.ts`; no loose numbers in the rules.
4. If the change creates a new situation, add an invariant to `invariants` that protects it (e.g. "there is always a way forward", "nobody wins twice").
5. `npm run check`, then the long fuzzer: `npm run fuzz`. If it fails, the report includes a replay: turn it into a test (`replay`) before fixing.
6. `npm run simulate` again and compare with the baseline: length, win rate per seat, ending reasons, truncated matches (must be 0).
7. If the change invalidates saved replays, bump `version` in the game definition.
8. Rewrite the "Game rules" section of `CLAUDE.md` (current state, not history) and log both reports in the batch.
