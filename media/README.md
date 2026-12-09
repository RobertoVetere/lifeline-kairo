# Media for the demo video

| Path | What |
|---|---|
| `voice/narration.mp3` | narration (ElevenLabs), one take; `voice/lines.json` has the cut point of each line |
| `music/lifeline.mp3` | score (ElevenLabs Music, "Open Door Open Time"), 3:00, instrumental |
| `edit.json` | the edit: where each voice line sits in the video, and how the music is placed |
| `lifeline-demo.mp4` | the finished video: H.264 1080p60, AAC, 2:41 |
| `render/` | frame-by-frame capture of the twin (`frames.mjs`, `shots.mjs`), the cut (`cut.json`) and the assembly (`assemble.py`) |
| `remotion/` | animated parts made with Remotion: real QNX boot and CAN terminals, opening titles, results, architecture, end card |

Edit decisions:

- The music plays from its second 8 (`track_offset_s`), so its quiet opening sits under the first line.
- The music drains to silence while the infotainment floods the CPUs, and comes back at full strength exactly when
  the supervisor restarts it (track 81.2 s, video 73.2 s): the gaps before line 05 are set to land "crashes." in
  that silence.
- The warm resolution of the score (track 155 s, video 147 s) sits under the closing line on results.
- Voice at -16 LUFS, music bed at -25 LUFS; gentle ducking under the voice (ratio 2, slow attack and release, about 3-4 dB) so it never pumps; fade-out over the last 3 s. `mix.py` renders the audio mix.
- Total length 2:41 (limit 3:00).

## How the video is built

Nothing is screen-recorded and nothing is invented: every number on screen comes from the recorded sessions, the
README or a captured log.

1. **The QNX boot** (`remotion/src/data/qnx-console.json`): `tools/qnx-image.sh`, then `tools/qnx-run.sh` with
   `QNX_PIN=0 QNX_CPUS=1`, with every console line timestamped as it appeared. This machine has no KVM, so QEMU runs
   in TCG; the stock QNX `sshd` in that image faults at boot under TCG (`Memory fault`), which is left on screen as it
   happened. It is not part of Lifeline.
2. **The vehicle network** (`remotion/src/data/can-hil.json`): `tools/can-run.sh` with Renode 1.16, then `hil_host`
   against the live QNX image, its session piped through `jq`. Renode's boot wait is shown fast-forwarded, with the
   factor on screen; everything after it plays at real speed.
3. **The twin**: `render/frames.mjs` opens the built twin with `?capture`, replaces the page clock
   (`performance.now`, `Date.now`, `requestAnimationFrame`) with a virtual one, and for every frame sets the session
   time, the selected unit and the camera from `render/shots.mjs`, advances the clock by exactly 1/60 s and grabs the
   frame. Session time follows the voice: each shot maps video seconds to scenario seconds (`sim`).
4. **Remotion** renders the terminals, the opening titles (as a ProRes 4444 overlay), the results table, the
   architecture diagram and the end card at 1080p60.
5. **Assembly**: `render/assemble.py` cuts the clips to the frames of `edit.json`, adds the short fades from
   `cut.json` and muxes `mix.py`'s audio unchanged.

```bash
# twin shots (twin built and served with `npx vite preview --port 4173`)
cd media/render && npm install && for s in open ev ecall garage battery radar sandbox; do node frames.mjs ./shots.mjs $s out/$s.mp4; done
# animated parts
cd ../remotion && npm install && node render.mjs          # -> remotion/out/*.mp4, opening.mov
# audio: split voice/narration.mp3 at voice/lines.json into lifeline/NN.wav, copy edit.json to lifeline.edit.json, then
python3 ../mix.py lifeline ../music/lifeline.mp3          # -> lifeline_mix_preview.mp3
# cut and mux (all clips in one folder)
python3 ../render/assemble.py <clips-dir> lifeline_mix_preview.mp3 lifeline-demo.mp4
```
