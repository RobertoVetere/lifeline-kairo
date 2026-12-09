# Devpost submission: Lifeline

Category: **Automotive & Mobility**. Bonus prizes: **Best Codelab / Tutorial** (codelab URL:
`https://github.com/RobertoVetere/lifeline-kairo/blob/main/docs/CODELAB.md`) and **Best use of QNX-specific
Technologies** (no extra entry needed).

Links: live twin [https://lifeline-kairo.vercel.app/](https://lifeline-kairo.vercel.app/) · code [github.com/RobertoVetere/lifeline-kairo](https://github.com/RobertoVetere/lifeline-kairo) · video `media/lifeline-demo.mp4`

## Tagline (one line)

When a child is left in a hot car, Lifeline decides how to rescue them safely with what the car has, every 50 ms on QNX, even while the rest of the car's software crashes.

## Inspiration

Every year an average of 37 children die in hot cars in the United States alone, more than half of them forgotten
by a caregiver. Europe is pushing car makers to detect them: since 2025 Euro NCAP only rewards *direct sensing*,
radar that sees a child breathe. Detection is being solved. What happens next is not.

The obvious rescue, "turn on the air conditioning", is wrong surprisingly often. In a petrol car in a closed garage
it means carbon monoxide. With a low battery the A/C dies halfway through. If the radar fails, the car no longer
knows the child is there. And all of it runs on the same computer as the infotainment, the part of a car most
likely to crash. We wanted a rescue that picks the right action for the situation and that nothing else in the
car can delay.

## What it does

Lifeline is a rescue arbiter that runs on QNX OS 8.0 as part of a simulated vehicle. Every 50 ms it:

1. asks a separate QNX classifier service what the cabin radar sees (child, adult, pet, object or nobody) from
   8 s of chest micro-motion;
2. forecasts the minutes until the cabin becomes harmful, and the minutes each intervention can last with the
   energy left;
3. applies hazard interlocks: no combustion engine in a closed space or with CO rising, 8 % of the battery always
   kept for the emergency call, windows opened only where it is safe;
4. climbs an escalation ladder aligned with Euro NCAP timing: warn the carer's phone, exterior alarm, climate,
   emergency call (eCall);
5. sends its decision over CAN FD to the climate, body and power ECUs, and logs the reason and its own timing.

Results from real recorded runs (QNX in QEMU, five STM32 ECUs on CAN FD in Renode, a hardware-in-the-loop rig):

- EV in the street at 35 °C: without action the cabin passes 40 °C in 13 minutes. With Lifeline it peaks at
  30.3 °C and cools to 24 °C; the carer is warned 10 s after detection and eCall is placed at 10 minutes.
- Petrol car in a closed garage: the engine is never started (blocked by QNX, and the power ECU would refuse it on
  its own); fan and windows instead, and an immediate eCall because no safe climate exists. CO stays at background.
- EV with 14 % battery: economy climate keeps the cabin under 29.3 °C and the battery never drops below the
  reserve kept for the emergency call.
- The cabin radar ECU dies mid-rescue: the gateway flags it within 500 ms, Lifeline assumes the child is still
  inside and carries on.
- A shopping bag moving on the seat: classified as an object every tick, no false alarm.
- 9,152 decisions, 0 missed deadlines, while the infotainment floods every CPU and then crashes.

A digital twin, in the browser and in AR/VR on Meta Quest, replays every run: an X-ray car where the units light up
as they act, CAN traffic on the harness, the QNX timing panel, and an inspector down to each unit's last CAN frame.
Its "Try to break it" panel runs the real decision core, compiled to WebAssembly, on any situation the visitor
builds.

## How we built it

**On QNX OS 8.0** (C11, `qcc`, `mkqnximage` image for QEMU x86_64):

- **arbiterd**: a `CLOCK_MONOTONIC` timer that sends a pulse every 50 ms to a private channel, `MsgReceivePulse()`
  at `SCHED_FIFO` priority 60. Each tick it measures its own wake-up jitter, execution time and deadline misses with
  `ClockCycles()`.
- **classifierd**: `name_attach()` service answering `MsgSend()` from the arbiter; QNX's priority inheritance runs
  it at the arbiter's priority. If it dies, the arbiter reconnects on the next tick and never invents an occupant.
- **lifelined**: supervisor that starts the processes with `posix_spawn()` and restarts any that dies.
- **infotainmentd**: the rest of the car, at priority 20. On command it runs one busy `SCHED_RR` thread per CPU, or
  crashes with a real bad-pointer dereference.

**The decision core** (`core/arbiter.c`) is plain C11 with no heap, no I/O and no clock, so the same inputs always
give the same decision at a fixed cost. The identical file runs on QNX, in the unit tests and, compiled to
WebAssembly, in the twin.

**The vehicle**: five bare-metal firmwares on emulated STM32L552 microcontrollers in Renode share a CAN FD bus:
radar, climate, body (horn, lights, windows, eCall), power (with its own engine interlock) and a zonal gateway that
builds one frame for QNX per 50 ms cycle. A hardware-in-the-loop rig plays the physics (cabin heat, energy, CO,
breathing) and moves it only from what the ECUs report, never from QNX's intention.

**The twin**: TypeScript, three.js and Meta IWSDK, on our own WebXR framework.

## Challenges we ran into

- **The obvious rescue kills.** Starting the engine for A/C is the natural answer in a petrol car, and in a closed
  garage it is the worst one. We made it an interlock that lives in two independent places, the QNX arbiter and the
  power ECU, so a fault in one does not remove the protection.
- **A failed sensor must not mean "nobody is there".** A silent radar and an empty seat look the same to naive
  logic. The gateway detects the silence (500 ms) and the arbiter fails safe: once a child was seen, it is assumed
  to still be inside.
- **Two emulators on one machine.** QEMU and Renode competed for the same cores and distorted each other's timing.
  Pinning each to its own core, and pacing the gateway by its restbus cycle rather than the emulated clock, gave
  exactly 20 frames per second.
- **Scenario boundaries.** Recording several scenarios on one running network can carry state from one run into the
  next. Every ECU and the arbiter reset when the rig's scenario clock goes backwards, so each recording starts clean.

## Accomplishments that we're proud of

- 9,152 decisions recorded on QNX with 0 missed deadlines while the infotainment flooded every CPU and crashed.
- A real chain: QNX processes, CAN FD, five microcontroller firmwares and a HIL rig, where the physics only follows
  what the actuators really did.
- The exact C code that decided on QNX can be played with by anyone in a browser.
- A codelab that teaches the core technique to any QNX newcomer in about 45 minutes.

## What we learned

That the interesting part of a safety function is not the happy path but the arbitration between hazards, and that
"is it fast enough?" is the wrong question. On QNX the deadline is held by the priority design of the whole system:
a timer pulse at the right priority, a service that inherits it, a supervisor, and a noisy neighbour that can only
use the CPU the rescue leaves free.

## What's next

- Measure on a Raspberry Pi 5 and with KVM (the aarch64 build is already there) and publish the timing.
- A real 60 GHz radar module instead of synthetic breathing.
- Map the escalation and the HMI one-to-one to the Euro NCAP 2026 child presence detection dossier.
- Run the arbiter in a QNX Hypervisor guest next to an infotainment guest, the production architecture.

## Built with

QNX OS 8.0, QNX SDP 8.0 (qcc, mkqnximage), QEMU, C11, Renode, STM32L552 (Cortex-M33) bare-metal firmware, CAN FD,
WebAssembly, TypeScript, three.js, Meta IWSDK, Node.js.

## How we used AI

The project was built by an AI coding agent (Claude) directed and reviewed by Roberto Vetere. The agent wrote the
decision core, the QNX processes, the ECU firmware, the HIL rig, the twin, the codelab and this text, and ran
every recording. The design decisions (the hazard interlocks, the fail-safe rule, the two-layer engine interlock,
what to measure) were discussed and checked by the author. On the vehicle, Lifeline itself uses no generative AI:
the classifier is a deterministic signal-processing algorithm with a fixed worst-case cost.

## Evidence of QNX use (for reviewers)

`qnx/arbiterd.c` (`ChannelCreate`, `ConnectAttach`, `timer_create` with `SIGEV_PULSE_INIT`, `MsgReceivePulse`,
`SCHED_FIFO`, `ClockCycles`, `SYSPAGE_ENTRY(qtime)`, `name_open`, `MsgSend`), `qnx/classifierd.c` (`name_attach`,
`MsgReceive`, `MsgReply`), `qnx/lifelined.c` (`posix_spawn` supervisor), `qnx/infotainmentd.c` (`SCHED_RR`
threads per CPU from `_syspage_ptr->num_cpu`), `qnx/Makefile` (qcc, x86_64 and aarch64le), `tools/qnx-image.sh`
(mkqnximage image that starts Lifeline at boot), `sessions/*.jsonl` (each line is one decision with the timing
measured on QNX OS 8.0).
