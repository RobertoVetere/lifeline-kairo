# Change the framework

1. Work in a framework chat, not in a game's chat.
2. If the improvement comes from a game, start from its `proposals.md` and rewrite it in generic terms. `npm run names` fails if a game's name slips in.
3. Does IWSDK already provide it? Before building anything about XR, input, UI, physics, audio or the room, read [sdk.md](sdk.md). If its behaviour has to change, use our own file with the `if_config_presepe` header.
4. Respect the architecture ([../architecture.md](../architecture.md)): the dependency rule is enforced by the lint; a new package gets its own layer entry in `eslint.config.mjs`.
5. Every public function has tests; every new package gets its `package.json`, its `src/index.ts` and its row in the framework's `CLAUDE.md`.
6. Contract changes in `@presepe/core` require a version bump and an entry in `docs/decisions.md`.
7. `npm run check` green plus the template check (`fw new` + the generated game's check, as in CI). Big changes get an independent review by a separate agent before the push.
8. Nothing that runs on the headset is considered done without a headset measurement of its cost.
9. Games receive the change when they decide to update, never by themselves: from the framework, `npm run fw -- sync --dir <game>`, then `npm install` and the game's check.
