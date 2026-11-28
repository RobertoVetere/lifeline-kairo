# Overrides of Meta's SDK

Our own files that change IWSDK's behaviour live here. IWSDK's code is never edited.

Every `.ts` file in this folder starts with the header:

```ts
/**
 * if_config_presepe
 * replaces: <which IWSDK piece it replaces or extends>
 * reason: <which problem it solves>
 * iwsdk: <IWSDK version it was verified against>
 */
```

`npm run sdk` (part of `npm run check`) fails if the header or a field is missing, or if the version is not the pinned one.
See `docs/guides/sdk.md`.
