# Create a new game

1. Brief before code: ask Roberto for the idea and fill in a one-page brief with him (fantasy, 30 s / 5 min / session loop, why XR, 3 similar games, monetisation). Gate: is the hook clear in one sentence, and does nothing equal already exist?
2. Day 1: check what Meta's SDK (IWSDK) and existing libraries already give for what the game needs, before deciding anything technical.
3. Ask Roberto to create an empty private repo named after the game id (kebab-case) and attach it to the session.
4. From the framework: `npm run fw -- new <id> --name "Display Name"` (created next to it, in `../<id>`). If the repo is already cloned there and empty, that folder is used. The framework (packages and docs) is copied into the game's `vendor/presepe/`: from then on the game repo is self-contained and its chat needs nothing else.
5. In the game: `npm install` and `npm run check`. Everything must be green BEFORE touching anything. Push, and ask Roberto to import the repo in Vercel (one click) and add `GITHUB_LOGS_TOKEN`.
6. Add the game to the framework's `registry/games.json` (id, display name and aliases) so the framework never mentions it.
7. Move the brief to `docs/brief.md` and its summary to the Brief section of the game's `CLAUDE.md`.
8. Grey-box prototype (max. 5 days): replace the example rules in `src/rules/` with the game's rules (turn-based: `GameDefinition` like the example; real-time: `RealtimeDefinition`, see [realtime.md](realtime.md)), with the game's own `invariants`, and run `npm run fuzz` and `npm run simulate`. Core loop only, no art.
9. First commit and push to the game's `main`; log the first batch in `CLAUDE.md` and register it with `npx fw perf --new <sha>` once it has a scene.
