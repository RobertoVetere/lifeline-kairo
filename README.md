# Lifeline

A real-time rescue arbiter on QNX OS 8.0: when a child is left in a parked car, Lifeline decides how to rescue them safely with what the car has right now, and keeps doing it even if the rest of the car's software fails.

> Research prototype built for the QNX Global Hackathon 2026. Not an automotive or medical safety device.

## What runs where

```
 plant model (HIL rig, core/hil_host)          ── sensors as CAN frames 0x700–0x703
        │ TCP (SLIP)                           ◄─ actuator status 0x121/0x210/0x311/0x410
        ▼
 5 × STM32L552 (Cortex-M33) in Renode, one CAN FD bus
   radar ECU · climate ECU · body ECU · power ECU · zonal gateway
        │ gateway frame every 50 ms (UDP 5100)
        ▼
 QNX OS 8.0 (QEMU x86_64)
   lifelined   supervisor, restarts anything that dies (posix_spawn)
   arbiterd    50 ms timer pulse, SCHED_FIFO 60, the deterministic decision core
   classifierd radar breathing classifier, called with MsgSend every tick
   infotainmentd  the "rest of the car": hogs the CPU and crashes on purpose
        │ decision (UDP 5101) → gateway → commands 0x300/0x310/0x320
        ▼
 ECUs act; the plant reacts only to what the ECUs report.
```

- The decision core (`core/arbiter.c`) and the classifier (`core/classifier.c`) are plain C with no OS calls. The same code runs on QNX, in the unit tests and in the browser twin.
- The ECUs keep their own interlocks. For example, the power ECU refuses to start an engine in a closed garage even if commanded.
- Every session in `sessions/` is a real recording of this chain. All five have 0 deadline misses.
- The twin's "Try to break it" panel runs the same decision core compiled to WebAssembly (`make -C core wasm`), so anyone can build a situation and watch the real code decide.

Details: [docs/architecture.md](docs/architecture.md), [docs/models.md](docs/models.md), [docs/can.md](docs/can.md).

## Digital twin

`twin/` is an X-ray twin of the car that replays the recorded sessions in the browser and on Meta Quest (AR/VR, Meta IWSDK). Components light up, the CAN harness shows traffic, the timeline can be paused, and every unit can be inspected down to its last CAN frame.

```
cd twin && npm install && npm run dev
```

## Build and run

Requirements: QNX SDP 8.0 (free non-commercial licence), QEMU, Renode 1.15+, `arm-none-eabi-gcc`, a host C compiler and Node ≥ 22.

```
make -C core test                              # decision core + classifier tests
source ~/qnx800/qnxsdp-env.sh
tools/qnx-image.sh                             # QNX x86_64 image with the four daemons
QNX_PIN=0 QNX_CPUS=1 tools/qnx-run.sh          # boot it in QEMU
CAN_PIN=1 tools/can-run.sh <path-to-renode>    # 5 ECUs on CAN FD
make -C core hil
core/build/hil_host ev-street sessions/ev-street.jsonl --speed 20 --hog 300 --calm 700 --crash 900
```

The ECUs reset themselves when a new scenario starts, so one network can record every scenario. On a two-core machine, pin QEMU and Renode to different cores as shown, or the emulators fight for the CPU.

Scenarios: `ev-street`, `ice-garage`, `ev-low-battery`, `bag-on-seat`, `carer-returns`, `radar-fault` (the cabin radar ECU dies mid-rescue).

## Licence

MIT. The car models in the twin are CC BY 4.0 ("Minivan" by Han66st, Khronos CarConcept); see `twin/public/models/CREDITS.md`.
