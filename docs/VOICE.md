# Voice-over for ElevenLabs

One audio file per line, named exactly as below (01.mp3, 02.mp3…), so the edit can cut each shot to its line.
Written for the ear: "Q-N-X", "e-Call" and numbers in words keep the pronunciation right. Same narrator as the
Plastica video.

Voice design prompt: "Male narrator, mid-thirties, neutral international English accent, warm and calm,
serious but not dramatic, documentary tone, close microphone, clean studio recording, no reverb."
Settings: Eleven v3 (or Multilingual v2), stability 50 %, similarity 75 %, style 10 %, speed 1.0,
MP3 44.1 kHz 192 kbps.

| File | Shot | Line |
|---|---|---|
| 01 | AR / twin opening | [serious] Every year, dozens of children die in hot cars. Most of them were simply forgotten. New cars are learning to detect them. Lifeline decides what to do next. |
| 02 | QNX boot | Lifeline runs on Q-N-X eight, here in QEMU. A supervisor starts three processes: the arbiter, woken by a timer pulse every fifty milliseconds at real-time priority; a radar classifier, called through Q-N-X message passing; and a stand-in for the infotainment. |
| 03 | ECUs + rig | Five microcontrollers on a CAN bus play the car, and a test rig plays the physics. It only follows what those controllers actually do. |
| 04 | ev-street, escalation | An electric car in the sun. Thirty-five degrees outside. The radar sees a child breathing. Ten seconds to confirm, then the carer's phone. Cooling starts at once. No answer: horn and lights. |
| 05 | infotainment hog + crash | Now the infotainment floods every CPU… and crashes. The supervisor restarts it. The arbiter, at priority sixty, never misses its fifty-millisecond deadline. |
| 06 | eCall, cabin 24 °C | Ten minutes without an answer: emergency call. Without Lifeline, this cabin would pass forty degrees in thirteen minutes. Here, it stays at twenty-four. |
| 07 | ice-garage | A petrol car in a closed garage. Air conditioning would mean running the engine, and carbon monoxide. Lifeline refuses. So would the power controller, on its own. Fan, windows, and an emergency call, straight away. |
| 08 | ev-low-battery | Fourteen percent battery. Economy climate, so it lasts, and a reserve that is always kept for the emergency call. |
| 09 | radar-fault | Mid-rescue, the radar controller dies. The gateway notices in half a second, and Lifeline fails safe: the child is assumed to still be inside. |
| 10 | Try to break it | And you can try to break it yourself. This is the same C code that ran on Q-N-X, compiled to WebAssembly, deciding in your browser. |
| 11 | results + architecture | Six scenarios. Over nine thousand decisions. Zero missed deadlines. Timer pulses, priority inheritance, a supervisor, and strict priorities: the rescue never waits for the rest of the car. |
| 12 | title card | [warm] Lifeline. |

## Single take (what was actually recorded)

The narration may arrive as one file per video (`lifeline.mp3`, `plastica.mp3`), generated with Multilingual v2
and a `<break time="2.0s" />` between lines. Split it back into the numbered lines with
`ffmpeg -i <file> -af silencedetect=noise=-40dB:d=1.5 -f null -` (each 2 s break marks the end of a line).

## Recorded narration

`media/voice/narration.mp3` is the take used in the video (ElevenLabs, voice "Jarnathan", one file). It came
without the 2 s breaks, so it was split with word timestamps (faster-whisper `small.en`) instead:
`media/voice/lines.json` gives each line's cut points, half-way through the breath between lines. To rebuild the
numbered files, loudness-normalised for the mix (-16 LUFS, -1.5 dBTP):

```bash
ffmpeg -i media/voice/narration.mp3 -af loudnorm=I=-16:TP=-1.5:LRA=7 -ar 48000 -ac 1 /tmp/norm.wav
python3 -c "import json,subprocess;[subprocess.run(['ffmpeg','-v','error','-y','-i','/tmp/norm.wav','-ss',str(l['start']),'-to',str(l['end']),l['file']]) for l in json.load(open('media/voice/lines.json'))]"
```
