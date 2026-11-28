# Working with Meta's SDK (IWSDK)

presepe-fwk is built ON TOP of IWSDK: Meta provides the base (hands, grabbing, menus, physics, audio, room
understanding, emulator) and we add the layer with what we already know how to solve. Golden rule: **extend, never modify**.

IWSDK is the recommended base, not an obligation: a game may use it directly, use three or react-three-fiber, or any
other library that makes the idea real faster. The rules below apply **inside the framework**.

## The five rules (inside the framework)
1. **One door.** Only `packages/base/src/iwsdk.ts` imports from `@iwsdk/*`; the rest of the framework imports from
   `@presepe/base`. The lint enforces it only in the framework repo (`sdkDoor`); games are free.
2. **Before building, check whether IWSDK already has it.** Search its documentation and `node_modules/@iwsdk/core/dist`.
   Only build what is missing or what the SDK does badly for us.
3. **Change its behaviour with our own files.** Its code is never edited. Write our own system or component in
   `packages/base/src/overrides/` and register it instead of (or next to) theirs. Every file carries the
   `if_config_presepe` header:

   ```ts
   /**
    * if_config_presepe
    * replaces: GrabSystem from @iwsdk/core
    * reason: a grab gets stuck if the release event never arrives; here it is released by state
    * iwsdk: 1.1.0
    */
   ```
   `npm run sdk` (part of `npm run check`) lists the overrides and fails if one is missing the header or a field, or
   was verified against an IWSDK version other than the pinned one.
4. **Contract.** What we use from the SDK is in the closed list in `iwsdk.ts` and in `CONTRACT` (`contract.ts`).
   `contract.test.ts` checks that every piece exists with the expected kind and that the installed version is the
   pinned one. To use something new from the SDK: add it to both.
5. **Pinned version.** `@iwsdk/core` is pinned to an exact version in `packages/base/package.json` (and in
   `IWSDK_PINNED`). It is never updated by itself.

## Updating IWSDK (in the framework chat)
1. Read the release notes (changelog / releases of `facebook/immersive-web-sdk`). Note what affects what we use
   (`CONTRACT`) and what could make an override unnecessary.
2. Change the version in `packages/base/package.json` and in `IWSDK_PINNED`; `npm install`.
3. `npx vitest run packages/base`: if something in the contract changed, fix it in `iwsdk.ts` (renames, shape
   changes), never in the games.
4. `npm run sdk`: it fails for every override verified with the previous version. For each one: is it still needed
   (maybe Meta fixed it)? If so, verify it and bump its `iwsdk:`; if not, delete it.
5. Emulator walkthrough and headset test with the template; measure FPS.
6. `npm run check` green, an entry in `docs/decisions.md` and push. Games update later, one by one.

## If it truly cannot be done without touching their code
Last resort, with Roberto informed: a patch with `patch-package` and every change between
`// if_config_presepe:begin <reason>` and `// if_config_presepe:end` comments, plus an entry in `docs/decisions.md`.
And report the problem to Meta so the patch can be removed.
