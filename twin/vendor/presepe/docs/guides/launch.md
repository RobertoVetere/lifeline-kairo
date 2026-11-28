# Prepare a launch

Initial list; completed with Meta's current documentation at launch time. Meta's rules (VRC) are mandatory:
go through the framework's `docs/vrc-meta.md` in full (`game` and `publishing` columns) and re-check the official page
in case it changed.

- [ ] Vertical slice tested with 5–10 outside players; first-five-minutes funnel within targets.
- [ ] Steady 72 FPS in every scene (VRC Quest.Performance.1); head-tracked graphics within 4 s of launch (Quest.Performance.3).
- [ ] Never stuck, no crashes, no data loss, pause when the headset is removed, focus and system gesture respected (Functional.1–4, Input.4, Input.7, Input.8).
- [ ] Hands and controllers; seated mode; clean exit.
- [ ] Languages: every string through keys, Spanish and English at least, store texts included.
- [ ] Production telemetry: only anonymous technical data, notice and opt-out, no screenshots.
- [ ] Privacy policy published: which data, what for and how to request deletion (VRC Privacy.1–4), reviewed by someone who knows GDPR; Data Use Checkup done.
- [ ] Credits and licences complete.
- [ ] PWA: manifest, Digital Asset Links, signing, package with Bubblewrap (`--metaquest`); purchases through the Digital Goods API if needed.
- [ ] Store assets: logo with transparent background, cover art without extra text, real screenshots without additions, trailer ≤ 2 min, no other platforms' hardware (VRC Asset.1–9).
- [ ] Age rating.
- [ ] Production channel and rollback tested.
