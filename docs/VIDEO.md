# Demo video script (under 3 minutes)

Rules to respect: under 3:00, public on YouTube, shows the project running on the device it was built for (QNX OS
8.0 in QEMU), no third-party copyrighted music or trademarks. Voice-over in English.

Screen: the twin at 1920×1080 in the browser, plus a terminal for the QNX part. Optional AR/VR shots on Meta
Quest (screen recording from the headset) where marked. Twin URLs below use the review parameters
(`?scenario=…&t=…&paused&select=…`).

| Time | Screen | Voice-over |
|---|---|---|
| 0:00 to 0:12 | Quest (AR): the X-ray minivan at real size in a room, the child seat glowing. Or the twin, `ev-street`, auto-rotating | "Every year, dozens of children die in hot cars, most of them forgotten. New cars are learning to detect them. Lifeline decides what to do next." |
| 0:12 to 0:30 | Terminal: `tools/qnx-run.sh`, then `tail output/console.log` showing `lifelined: started classifierd / arbiterd / infotainmentd` and `arbiterd: running at priority 60, period 50 ms` | "Lifeline runs on QNX OS 8.0, here in QEMU. A supervisor starts three processes: the arbiter, on a 50 millisecond timer pulse at real-time priority, a radar classifier it calls with QNX message passing, and a stand-in for the infotainment." |
| 0:30 to 0:40 | Terminal 2: `tools/can-run.sh`, then `hil_host ev-street …` printing ticks | "Five microcontroller ECUs on a CAN FD bus play the car, and a test rig plays the physics. It only follows what the ECUs actually do." |
| 0:40 to 1:05 | Twin, `ev-street` from t=0 at 30×: Confirming → Warning carer → Cooling 24° → Exterior alarm | "An electric car in the sun, 35 degrees. The radar sees a child breathing. Ten seconds to confirm, then the carer's phone. Cooling starts at once. No answer: horn and lights." |
| 1:05 to 1:20 | Same run, timeline at the infotainment hog, then crash; click Infotainment, then the QNX timing panel | "Now the infotainment floods every CPU, then crashes. The supervisor restarts it. The arbiter, at priority sixty, never misses its fifty millisecond deadline." |
| 1:20 to 1:30 | Same run near 10:10: eCall ACTIVE; cabin 24 °C | "Ten minutes without an answer: emergency call. Without Lifeline this cabin would be at forty degrees after thirteen minutes. Here it stays at twenty-four." |
| 1:30 to 1:55 | `ice-garage` at t=150, select Battery / engine: SAFETY INTERLOCK, engine blocked, eCall | "A petrol car in a closed garage. Air conditioning would mean running the engine: carbon monoxide. Lifeline refuses, and so would the power ECU on its own. Fan, windows, and an emergency call straight away." |
| 1:55 to 2:10 | `ev-low-battery`: economy 28°, battery staying above reserve | "Fourteen percent battery: economy climate, so it lasts, and a reserve that is always kept for the emergency call." |
| 2:10 to 2:25 | `radar-fault` at the fault marker, select Cabin radar ECU | "The radar ECU dies mid-rescue. The gateway notices in half a second, and QNX fails safe: the child is assumed to still be inside." |
| 2:25 to 2:40 | "Try to break it" panel: drag outside temperature, switch Petrol / Closed garage / Bag | "And you can try to break it yourself. This is the same C code that ran on QNX, compiled to WebAssembly, deciding in your browser." |
| 2:40 to 2:55 | README results table (9,152 decisions, 0 missed deadlines), then the architecture diagram | "Six recorded scenarios, over nine thousand decisions, zero missed deadlines. Timer pulses, message passing with priority inheritance, a supervisor and strict priorities: the rescue never waits for the rest of the car." |
| 2:55 to 2:59 | Title card: "Lifeline · real-time rescue arbiter · QNX OS 8.0" | "Lifeline." |

## Capture tips

- Record the QNX part live: it is the proof that the project runs on QNX. Keep the console lines on screen long
  enough to read.
- For the twin, run `cd twin && npm run build && npx vite preview` and record with OBS at 1080p60. Hide the mouse
  when it does not click.
- On Quest, open the twin in the browser, enter AR, and record with the headset's own recorder; 5 to 10 seconds are
  enough for the opening shot.
- Music: none, or a track you composed or that is explicitly royalty-free.
- Check the final length is under 2:59 before uploading; judges are not required to watch beyond 3:00.
