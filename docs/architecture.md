# Lifeline — architecture

Lifeline is a real-time **rescue arbiter** for children left in parked cars, running on **QNX OS 8.0**.
Detecting the child is being solved by radar suppliers; Lifeline decides **how to rescue safely** with what the
car has right now, and keeps doing it on time even when the rest of the car's software fails.

> Research prototype. Not an automotive or medical safety device.

## Thesis

1. **The life-saving function never depends on the infotainment.** Separate QNX processes, strict priorities and
   a supervisor: if the infotainment floods every CPU or crashes, the arbiter still meets every deadline.
2. **The rescue must fit the situation.** Turning on the A/C is not always safe: a combustion car in a closed garage
   (carbon monoxide), a low battery (the A/C stops halfway), a failed sensor. The arbiter weighs these hazards.
3. **Every decision is explainable and timed.** Each tick reports inputs, decision, reason, interlocks and its own
   timing, and the twin shows all of it.

## The chain

```
 HIL rig (host): plant model, core/hil_host.c + core/sim.c
        │  sensor values as CAN restbus frames 0x700–0x703, fault injection 0x7F0      (TCP, SLIP)
        ▼
 Vehicle network: 5 × STM32L552 (Cortex-M33) in Renode, one CAN FD bus (can/vehicle.resc, ecu/)
   radar ECU · climate ECU · body ECU · power ECU · zonal gateway
        │  gateway: one frame for the central computer per 50 ms restbus cycle          (UDP 5100)
        ▼
 QNX OS 8.0, QEMU x86_64 (qnx/)
   lifelined      supervisor: starts the three processes below, restarts any that dies
   arbiterd       50 ms timer pulse, SCHED_FIFO 60, runs core/arbiter.c
   classifierd    "lifeline-classifier" service: MsgSend per tick, runs core/classifier.c
   infotainmentd  priority 20, the rest of the car: hogs every CPU or crashes on command   (UDP 5102)
        │  decision report                                                               (UDP 5101)
        ▼
 Gateway turns each decision into commands 0x300 (climate), 0x310 (body), 0x320 (engine), refreshed every 200 ms.
 The ECUs act and report their real state; the rig moves the plant only from that state.
```

## On QNX (`qnx/`, C11, built with `qcc`)

- **arbiterd.** `ChannelCreate()` + `ConnectAttach()` to itself, a `CLOCK_MONOTONIC` timer delivering a pulse every
  50 ms at the arbiter's priority, `SCHED_FIFO` 60. Each tick it drains the UDP socket and keeps the newest gateway
  frame, asks the classifier with `MsgSend()`, runs `ll_step()` and reports. It measures, with `ClockCycles()` and
  the system page's `cycles_per_sec`, the deviation of each wake-up interval from 50 ms, the execution time and the
  deadline misses. If no frame arrives for 4 periods the inputs are flagged as stale. If the classifier is gone the
  arbiter reconnects on the next tick and keeps the last verdict: it never invents an occupant. If the gateway
  flags the radar as lost, the arbiter switches to its fail-safe rule.
- **classifierd.** `name_attach("lifeline-classifier")`, then `MsgReceive()` / `MsgReply()`. QNX runs the server at
  the priority of its client while it serves it (priority inheritance), so the classification is never delayed by
  anything the arbiter outranks.
- **lifelined.** `posix_spawn()` of the three processes and a `wait()` loop that restarts the one that died. It
  never changes the arbiter's scheduling.
- **infotainmentd.** One `SCHED_RR` busy thread per CPU (`_syspage_ptr->num_cpu`) at priority 20 on "hog", idle on
  "calm", and a real bad-pointer dereference on "crash".
- **Image.** `tools/qnx-image.sh` builds a `mkqnximage --type=qemu` x86_64 image with the four binaries and starts
  `lifelined` at boot; `tools/qnx-run.sh` boots it headless (KVM when available).

## The decision core (`core/arbiter.c`)

Plain C11, no heap, no I/O, no clock: everything arrives in `ll_inputs` and leaves in `ll_outputs`, so the same
inputs always give the same decision at a fixed cost. Each tick:

1. **Confirmation.** A person must be detected stably for 10 s before acting; an object never triggers a rescue.
2. **Time to harm.** The smoothed cabin trend is extrapolated to 40 °C (only from within 20 °C of it).
3. **Energy.** How long each climate mode can run above the 8 % reserve kept for the emergency call; economy
   set-point when full cooling would not last two hours.
4. **Interlocks.** No combustion engine in a closed garage or with CO above 35 ppm; windows open 30 % only in a
   closed private garage (fan only), and only a 5 % crack in a public place when nothing else is possible.
5. **Escalation.** Warn the carer → exterior alarm (90 s without acknowledgement) → emergency call (10 min, or
   earlier when harm is near or no safe climate exists). Stages only move forward until a door opens.
6. **Fail-safe.** If the cabin radar is lost after an occupant was detected, the rescue continues as if they were
   still inside, and the carer is told at once.

All thresholds are in `core/arbiter.h` and [models.md](models.md). The same file compiles to WebAssembly
(`make -C core wasm`) for the twin's "Try to break it" panel.

## The vehicle network (`ecu/`, `can/`)

Five bare-metal firmwares on emulated STM32L552 microcontrollers share one CAN FD bus. The ECUs keep their own
protections: the power ECU refuses an engine start in a closed garage, with CO above 35 ppm, in an electric car or
with an empty tank, whatever the central computer asks. The gateway detects a silent radar ECU after 500 ms and
flags it in every frame. Details: [can.md](can.md).

## The twin (`twin/`)

TypeScript, three.js and Meta IWSDK, built with presepe-fwk. It replays the recorded sessions in the browser and
on Meta Quest (AR and VR): X-ray car, units that light up when they act, CAN harness with message pulses, cabin
heat volume, radar point cloud, escalation ladder, QNX timing panel, and an inspector that shows each unit's state
and last CAN frame. "Try to break it" runs the WebAssembly core live while the visitor changes the situation.

## Measurements

Timing is measured on QNX by the arbiter itself and recorded in `sessions/` together with the decision and the
ECU view of every tick. Under QEMU without hardware virtualisation the absolute jitter is dominated by the
emulator; the property shown is that the arbiter meets every 50 ms deadline while the infotainment floods every CPU
and crashes.

## Repository rules

- Everything in the repository is in English.
- Never commit QNX licence keys or `~/.qnx/`.
- Licence: Apache-2.0.
