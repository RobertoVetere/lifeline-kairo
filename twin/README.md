# Lifeline Twin

The X-ray digital twin of the Lifeline rescue arbiter, for the browser and for Meta Quest (AR and VR). It replays
the sessions recorded on QNX OS 8.0 (`../sessions/`) and runs the real decision core, compiled to WebAssembly, in
the "Try to break it" panel. Built with TypeScript, three.js and Meta IWSDK on
[presepe-fwk](https://github.com/RobertoVetere/presepe-fwk) (vendored in `vendor/presepe/`).

```bash
npm install
npm run dev        # copies ../sessions into public/ and starts Vite
npm run build      # production build in dist/
npm test           # session parser and WebAssembly sandbox tests
npm run check      # types, lint, performance gate and tests
```

URL parameters, useful for reviews and screenshots: `?scenario=<id>&t=<seconds>&paused&select=<unit>`, for
example `?scenario=ice-garage&t=150&paused&select=power`. Scenario ids are the file names in `../sessions/`,
plus `sandbox`.

| File | Role |
|---|---|
| `src/session.ts` | session format (one JSON line per QNX decision) and parser |
| `src/sandbox.ts` | loads `public/sandbox/lifeline.wasm` (`make -C ../core wasm`) and runs it |
| `src/twin/` | car, units, materials, labels, rig |
| `src/hud.ts`, `src/xrpanel.ts` | browser HUD and the in-headset panel |

Development notes for the coding agent: `CLAUDE.md`.
