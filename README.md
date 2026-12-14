# Lifeline

**A real-time rescue arbiter on QNX OS 8.0. When a child is left alone in a parked car, Lifeline decides how to
rescue them safely with what the car has right now, and it keeps deciding on time even when the rest of the
car's software crashes.**

![Lifeline digital twin: petrol car in a closed garage. QNX blocks the engine, ventilates and calls 112](docs/img/garage.png)

**Live twin:** [lifeline-kairo.vercel.app](https://lifeline-kairo.vercel.app/) · **Demo video:** [`media/lifeline-demo.mp4`](media/lifeline-demo.mp4)

## Where to check

Every claim, where it appears in the [demo video](media/lifeline-demo.mp4) and where to verify it in this repository.

| Claim | Video | Repository |
|---|---|---|
| Runs on QNX OS 8.0: the real boot of our image, the four processes start | 0:15–0:37 | `tools/qnx-image.sh` (mkqnximage), `qnx/Makefile` (qcc), `qnx/lifelined.c` |
| A real vehicle network: five STM32 ECUs on CAN FD, physics driven only by what they do | 0:37–0:49 | `ecu/main.c`, `ecu/canmap.h`, `can/vehicle.resc`, `core/hil_host.c` |
| Detection, carer warning, cooling, exterior alarm | 0:49–1:08 | `core/arbiter.c`, `sessions/ev-street.jsonl` |
| The infotainment floods every CPU and crashes; the arbiter keeps its 50 ms deadline | 1:08–1:20 | `qnx/infotainmentd.c`; `qnx/arbiterd.c` (timer pulse, `SCHED_FIFO` 60, `ClockCycles()`); fields `misses` and `worst_late_us` in `sessions/*.jsonl` |
| Emergency call; 24 °C instead of 40 °C after 13 min | 1:20–1:33 | [Results](#results); baseline from `core/sim.c` |
| No engine in a closed garage, refused by two independent layers | 1:33–1:49 | interlocks in `core/arbiter.c`; the power ECU's own check in `ecu/main.c`; `sessions/ice-garage.jsonl` |
| Low battery: economy climate, 8 % kept for the emergency call | 1:49–1:58 | thresholds in `core/arbiter.h`; `sessions/ev-low-battery.jsonl` |
| The radar ECU dies; detected in 500 ms, rescue continues fail-safe | 1:58–2:10 | `LL_F_RADAR_LOST` in `ecu/main.c`, `LL_R_SENSOR_LOST` in `core/arbiter.c`, `sessions/radar-fault.jsonl` |
| The same C core decides in the browser (WebAssembly) | 2:10–2:20 | `core/wasm.c`, `twin/src/sandbox.ts`, [live twin](https://lifeline-kairo.vercel.app/) |
| 9,152 decisions, 0 missed deadlines | 2:20–2:37 | [Results](#results); one JSON line per decision in `sessions/` |
| Decision core and classifier tests | | `make -C core test` (`core/test_arbiter.c`) |
| The technique, step by step | | [docs/CODELAB.md](docs/CODELAB.md), code in `codelab/` |

> Research prototype built for the QNX Global Hackathon 2026 (category: Automotive & Mobility). It is not an
> automotive or medical safety device.

## The problem

In the United States an average of 37 children under 15 die every year of heatstroke after being left in a
vehicle (NSC, data by Jan Null, San José State University), and NHTSA counts 1,010 such deaths from 1998 to 2024,
more than half of them children forgotten by a caregiver. Europe is responding through Euro NCAP: since 2025 only
*direct sensing* (detecting breathing or movement) earns child presence detection points, and the 2026 protocol
assesses what the car does after detection: warnings and interventions.

Detection is being solved by radar suppliers. What happens next is not: turning on the air conditioning is
the obvious answer, and it is the wrong one in a combustion car inside a closed garage (carbon monoxide), with
a battery that will die halfway through, or when the radar itself fails. And all of it has to keep working
while the infotainment, the part of the car most likely to crash, shares the same computer.

## What Lifeline does

Every 50 ms, on QNX, the arbiter:

1. classifies the cabin radar's micro-motion (child, adult, pet, object or nobody) through a separate QNX
   service, using native message passing;
2. forecasts the minutes until the cabin becomes harmful and the minutes each intervention can be sustained with
   the energy left;
3. checks the hazard interlocks: never start a combustion engine in a closed space or with CO rising, always keep
   8 % of the battery for the emergency call, open windows only where it is safe;
4. moves up an escalation ladder aligned with Euro NCAP timing: warn the carer, exterior alarm, climate,
   emergency call;
5. sends its decision to the vehicle's ECUs over CAN FD, and logs inputs, decision, reason and its own timing.

The decision is the same C code everywhere: on QNX, in the unit tests, and compiled to WebAssembly in the twin's
"Try to break it" panel, where anyone can build a situation and watch the real core decide.

## Results

Every number below comes from the six sessions in `sessions/`. Each is a real run of the whole chain: QNX OS 8.0
in QEMU, five STM32 ECUs on a CAN FD bus in Renode, and a hardware-in-the-loop rig that moves the car's physics
only from what the ECUs actually did.

**Outcomes.** "Without Lifeline" is the same plant model with every actuator off (`core/sim.c`).

| Scenario | Without Lifeline | With Lifeline (recorded through QNX and the ECUs) |
|---|---|---|
| EV in the street, 35 °C, sun | Cabin reaches 40 °C after 13 min, 50 °C peak | Carer warned 10 s after detection, cooling at 24 °C at once, exterior alarm at 100 s, eCall at 610 s. Cabin peaks at 30.3 °C and ends at 24.0 °C |
| Petrol car, closed garage, 32 °C | 36.2 °C peak, and starting the engine for A/C would fill the garage with CO | The engine is never started: the QNX arbiter's interlock blocks it, and the power ECU would refuse it on its own. Fan plus windows at 30 %, eCall as soon as the alarm stage is reached (no safe climate). CO stays at background (2 ppm) |
| EV with 14 % battery, 33 °C | Cabin reaches 40 °C after 17 min | Economy climate (28 °C) so it lasts: cabin peaks at 29.3 °C, battery ends at 12.3 %, never below the 8 % kept for the emergency call |
| Cabin radar ECU dies mid-rescue | Cabin reaches 40 °C after 13 min | Gateway flags the radar as lost after 500 ms. The arbiter fails safe (the child is assumed to be still inside), the rescue carries on, eCall at 610 s, cabin ends at 24.6 °C |
| Carer answers and returns | | Cooling while the carer is on the way; stands down when the door opens. No alarm, no eCall |
| Shopping bag moving on the seat | | Classified as an object on every tick: no alarm, no climate, no false emergency call |

**Real-time behaviour on QNX**, with the infotainment flooding every CPU and then crashing during each run:

| Session | Decisions | Worst period jitter | Worst tick execution | Missed deadlines (50 ms) |
|---|---:|---:|---:|---:|
| `ev-street` | 2,397 | 2.15 ms | 7.1 ms | **0** |
| `ice-garage` | 2,395 | 2.24 ms | 5.2 ms | **0** |
| `ev-low-battery` | 2,396 | 5.95 ms | 23.4 ms | **0** |
| `radar-fault` | 895 | 1.76 ms | 5.6 ms | **0** |
| `bag-on-seat` | 595 | 2.10 ms | 3.7 ms | **0** |
| `carer-returns` | 474 | 2.52 ms | 1.3 ms | **0** |
| **Total** | **9,152** | | | **0** |

The infotainment stand-in runs at priority 20 with one busy thread per CPU, then dereferences a bad pointer. The
supervisor restarts it, and the arbiter (priority 60) never notices. These runs are under QEMU emulation on a
development machine; see [Honest limits](#honest-limits).

## How it works

```mermaid
flowchart TB
  subgraph HIL["Hardware-in-the-loop rig (host)"]
    P["plant model: cabin heat, energy, CO, radar breathing<br/>core/hil_host.c + core/sim.c"]
  end
  subgraph CAN["Vehicle network: 5 × STM32L552 (Cortex-M33) in Renode, one CAN FD bus"]
    R["radar ECU"]
    CL["climate ECU"]
    B["body ECU<br/>horn · lights · windows · eCall"]
    PW["power ECU<br/>own engine interlock"]
    GW["zonal gateway"]
  end
  subgraph QNX["QNX OS 8.0 (QEMU x86_64)"]
    SUP["lifelined<br/>supervisor (posix_spawn)"]
    ARB["arbiterd<br/>50 ms timer pulse · SCHED_FIFO 60<br/>core/arbiter.c"]
    CLS["classifierd<br/>name_attach · MsgReceive<br/>core/classifier.c"]
    INF["infotainmentd<br/>priority 20 · hogs the CPU, crashes"]
  end
  P -- "sensor frames 0x700–0x703" --> GW
  R & CL & B & PW <--> GW
  GW -- "one frame per 50 ms (UDP)" --> ARB
  ARB -- "MsgSend radar window" --> CLS
  ARB -- "decision (UDP)" --> GW
  GW -- "commands 0x300 / 0x310 / 0x320" --> CL & B & PW
  CL & B & PW -- "what they really did" --> P
  SUP -. restarts .-> ARB & CLS & INF
```

- **The core** (`core/arbiter.c`, `core/classifier.c`) is plain C11: no heap, no I/O, no clock. Same inputs, same
  decision, fixed worst-case cost. The classifier finds the breathing rate by autocorrelation of 8 s of chest
  micro-motion and separates children (≥ 27 breaths/min), pets, adults and objects.
- **The ECUs keep their own interlocks.** The power ECU refuses an engine start in a closed garage whatever the
  central computer asks: two independent layers.
- **The plant only sees what the ECUs did**, never QNX's intention, the way a restbus simulator works on an
  automotive test bench. CAN matrix and rig: [docs/can.md](docs/can.md). Models and thresholds:
  [docs/models.md](docs/models.md). Full design: [docs/architecture.md](docs/architecture.md).

## Why QNX, and what it guarantees

| QNX mechanism | Where | What it guarantees |
|---|---|---|
| Timer pulses + `SCHED_FIFO` 60 | `qnx/arbiterd.c` `main()`: `timer_create()` with `SIGEV_PULSE_INIT`, `MsgReceivePulse()`, `pthread_setschedparam()` | The decision runs every 50 ms, woken by the kernel at the arbiter's priority, ahead of anything the infotainment does |
| Native message passing, priority inheritance | `qnx/classifierd.c` (`name_attach()`, `MsgReceive()`, `MsgReply()`); `arbiterd.c` (`name_open()`, `MsgSend()`) | The classifier is a separate process, yet it runs at the arbiter's priority while it serves it. If it dies, the arbiter reconnects on the next tick and never invents an occupant |
| `ClockCycles()` and the system page | `arbiterd.c` main loop | Every tick measures its own wake-up jitter, execution time and missed deadlines; the numbers above come from here |
| Process isolation + supervisor | `qnx/lifelined.c` (`posix_spawn()`, `wait()`) | A crashing infotainment is restarted without touching the arbiter's scheduling |
| Fault injection on the real OS | `qnx/infotainmentd.c` | One `SCHED_RR` busy thread per CPU (`_syspage_ptr->num_cpu`), and a real bad-pointer crash, both on command |
| Bootable QNX image | `tools/qnx-image.sh` (`mkqnximage`), `qnx/Makefile` (`qcc`) | The four processes are in the image and start at boot |

## Try it

**In the browser, no QNX needed:** [lifeline-kairo.vercel.app](https://lifeline-kairo.vercel.app/). The digital twin replays the recorded sessions: X-ray car, the CAN harness
with live traffic, a timeline you can pause and scrub, and an inspector for every unit down to its last CAN
frame. The "Try to break it" panel runs the real decision core, compiled to WebAssembly, on any situation you
build. The same twin runs in AR and VR on Meta Quest (Meta IWSDK), with the car at real size in the room.

```bash
cd twin && npm install && npm run dev
```

| ![The infotainment crashes; the arbiter is unaffected](docs/img/crash.png) | ![The cabin radar ECU dies; Lifeline fails safe](docs/img/radar-fault.png) |
|---|---|
| The infotainment crashes and is restarted; the arbiter's timing does not move. | The cabin radar ECU dies; QNX assumes the child is still inside and carries on. |

![Try to break it: the real C core, compiled to WebAssembly, decides in the browser](docs/img/sandbox.png)

**The whole chain.**

| | Tested configuration |
|---|---|
| QNX version | QNX OS 8.0, QNX SDP 8.0 (free non-commercial licence, [QNX Everywhere](https://qnx.software/en/developers/get-started/qnx-everywhere)) |
| Target | x86_64 QNX image in QEMU, built with `mkqnximage --type=qemu` (`tools/qnx-image.sh`); KVM used when `/dev/kvm` is available. `make -C qnx ARCH=aarch64le` builds for a Raspberry Pi |
| Toolchain | `qcc -Vgcc_ntox86_64` (or `-Vgcc_ntoaarch64le`) from the SDP, C11 (`-std=gnu11 -Wall -Wextra -Werror`) |
| Vehicle network | Renode 1.16+ (1.15 has no FDCAN on the STM32L552), `arm-none-eabi-gcc` for the ECU firmware (prebuilt ELFs are in `ecu/build/`) |
| Host | Linux, a C compiler, QEMU, Node ≥ 22 for the twin |

```bash
make -C core test                              # decision core and classifier tests (host)
source ~/qnx800/qnxsdp-env.sh
tools/qnx-image.sh                             # QNX OS 8.0 x86_64 image with the four processes
QNX_PIN=0 QNX_CPUS=1 tools/qnx-run.sh          # boot it in QEMU
CAN_PIN=1 tools/can-run.sh <path-to-renode>    # five ECUs on CAN FD
make -C core hil
core/build/hil_host ev-street sessions/ev-street.jsonl --speed 20 --hog 300 --calm 700 --crash 900
```

`--hog`, `--calm` and `--crash` inject the infotainment faults at those scenario seconds. Scenarios: `ev-street`,
`ice-garage`, `ev-low-battery`, `bag-on-seat`, `carer-returns`, `radar-fault`. The ECUs reset when a new
scenario starts, so one network records them all. On a two-core machine pin QEMU and Renode to different cores as
shown, or the emulators fight for the CPU. `make -C core wasm` rebuilds the twin's WebAssembly core (clang).

**Learn the technique.** [docs/CODELAB.md](docs/CODELAB.md) is a step-by-step codelab: build a periodic real-time
task on QNX OS 8.0 that keeps its deadlines while another process floods every CPU, the pattern at the heart of
Lifeline.

## Honest limits

- **Timing under emulation.** The recorded sessions run QNX in QEMU on a development machine, next to Renode
  emulating five microcontrollers. The jitter and the 23.4 ms worst tick in `ev-low-battery` (one slow call to the
  classifier) are emulator effects; on hardware or with KVM they are expected to be far lower. The point the data
  makes is that, even there, the arbiter never missed a 50 ms deadline while the infotainment was flooding the
  CPUs and crashing.
- **The car is simulated; the software chain is real.** Cabin heat, energy and CO are simple documented models
  ([docs/models.md](docs/models.md)), not validated thermal data. The ECU firmware, the CAN FD traffic, the QNX
  processes and their timing are real code running on emulated hardware.
- **Thresholds are design choices.** The escalation times follow the Euro NCAP child presence detection timing;
  the 40 °C harm threshold and the interlocks are reasonable values for a prototype, not medical limits.
- **The radar signal is synthetic.** The classifier is tested on generated breathing and sway, not on a real
  60 GHz radar.

## Repository

| | |
|---|---|
| `core/` | portable C11: decision core, classifier, plant model, HIL rig, tests, WebAssembly build |
| `qnx/` | the four QNX OS 8.0 processes and their messages |
| `ecu/` | bare-metal firmware of the five STM32 ECUs, CAN matrix in `canmap.h` |
| `can/` | Renode description of the vehicle network |
| `tools/` | QNX image, QEMU and Renode launch scripts |
| `sessions/` | recorded runs (JSON Lines, one line per decision) |
| `twin/` | digital twin for the browser and Meta Quest (TypeScript, three.js, Meta IWSDK) |
| `docs/` | architecture, models, CAN matrix, codelab, submission texts |

Car models in the twin: "Minivan" by Han66st and Khronos CarConcept, both CC BY 4.0 (`twin/public/models/CREDITS.md`).

Licence: Apache-2.0. Built by Roberto Vetere (Nuvola Studios) for the QNX Global Hackathon 2026.
