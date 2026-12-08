# Media for the demo video

| Path | What |
|---|---|
| `voice/narration.mp3` | narration (ElevenLabs), one take; `voice/lines.json` has the cut point of each line |
| `music/lifeline.mp3` | score (ElevenLabs Music, "Open Door Open Time"), 3:00, instrumental |
| `edit.json` | the edit: where each voice line sits in the video, and how the music is placed |

Edit decisions:

- The music plays from its second 8 (`track_offset_s`), so its quiet opening sits under the first line.
- The music drains to silence while the infotainment floods the CPUs, and comes back at full strength exactly when
  the supervisor restarts it (track 81.2 s, video 73.2 s): the gaps before line 05 are set to land "crashes." in
  that silence.
- The warm resolution of the score (track 155 s, video 147 s) sits under the closing line on results.
- Voice at -16 LUFS, music bed at -24 LUFS; gentle ducking under the voice (ratio 2, slow attack and release, about 3-4 dB) so it never pumps; fade-out over the last 3 s. `mix.py` renders the audio mix.
- Total length 2:41 (limit 3:00).
