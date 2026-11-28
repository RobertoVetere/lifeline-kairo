# Lifeline — architecture

Lifeline is a real-time **rescue arbiter** for children left in parked cars, running on **QNX OS 8.0**.
Detecting the child is solved by the industry; Lifeline decides **how to rescue safely** with what the car has
right now, and keeps doing it even when the rest of the car's software fails.

> Research prototype. Not an automotive or medical safety device.

## Thesis
1. **The life-saving function never depends on the infotainment.** Separate QNX processes, strict priorities and
   a supervisor: if the infotainment crashes or floods the CPU, the arbiter still meets every deadline.
2. **The rescue must fit the situation.** Turning on the A/C is not always safe: a combustion car in a closed garage
   (carbon monoxide), a low battery (the A/C stops halfway), open windows (exposure). The arbiter weighs these hazards.
3. **Every decision is explainable and timed.** Each tick logs inputs, decision, reason and deadline margin.

## Pieces

```
 ┌──────────────── QNX OS 8.0 (QEMU or Raspberry Pi 5) ────────────────┐
 │                                                                      │
 │  cabin-sensord  ──msg──▶  classifierd ──msg──▶  arbiterd  ──▶ actuatord
 │  (/dev/cabin)            (child / pet /        (50 ms tick,      (A/C, fan,
 │   resource manager)       object, on-device)    highest prio)     windows, horn,
 │        ▲                                          │               lights, eCall)
 │        │                                          ▼                    │
 │   bridged  ◀────────── telemetry (decisions, deadlines) ───────────────┘
 │        ▲                                                             │
 │  supervisord: restarts crashed processes, never the arbiter's budget │
 │  infotainmentd: low priority, has a "chaos" switch (crash / CPU hog) │
 └────────┼─────────────────────────────────────────────────────────────┘
          │ UDP (sensor frames in, telemetry out)
 ┌────────┴──────────── Digital twin (presepe-fwk + Meta IWSDK) ────────┐
 │ Car, child, cabin heat, radar sweep, garage, sun; Euro NCAP CPD       │
 │ scenarios; browser for judges, Quest AR/VR for the video.             │
 │ Live mode (talks to QNX) and replay mode (recorded QNX sessions).     │
 └───────────────────────────────────────────────────────────────────────┘
```

### On QNX (C11, `qnx/`)
- **cabin-sensord** — resource manager exposing `/dev/cabin`. Receives sensor frames (radar micro-motion, cabin and
  outside temperature, CO, battery state of charge, doors, locks, engine type, enclosed-space flag) and serves them to
  readers with native message passing.
- **classifierd** — classifies radar micro-motion into child, adult, pet or object (breathing-rate band, amplitude,
  stability). Small model in plain C with a fixed worst-case execution time.
- **arbiterd** — the core. Periodic timer pulse every 50 ms, `SCHED_FIFO` at the highest application priority.
  Each tick:
  1. **Time to harm**: cabin temperature trend → minutes until heat-stroke risk for a child.
  2. **Energy budget**: battery or fuel → how long each intervention can be sustained.
  3. **Hazard interlocks**: never run a combustion engine in an enclosed space or with CO rising; keep a battery
     reserve for the emergency call; windows only partially and only if the car is not in an unsafe place.
  4. **Escalation ladder** (aligned with Euro NCAP CPD timings): warn the carer → exterior alarm → climate
     intervention → emergency call with location.
  5. Logs decision, reason and deadline margin.
- **actuatord** — applies commands to the (simulated) vehicle and reports back.
- **supervisord** — watches every process and restarts the ones that die.
- **infotainmentd** — stands in for the rest of the car's software; can crash or saturate the CPU on demand.
- **bridged** — UDP link with the twin.

### Twin (`twin/`, generated with presepe-fwk `fw new`)
- Quality 3D assets (car, child seat, garage, street); never hand-built shapes.
- Physical models: cabin heating curves from published measurements, radar breathing signal synthesis, CO build-up
  in a closed garage, battery drain per intervention.
- Scenarios: the Euro NCAP CPD cases plus Lifeline's three showcase cases (EV in the street, combustion car in a
  closed garage, EV with low battery).
- Judges' path: a hosted web page in replay mode that needs no QNX and no headset.

## Measurements
Deadline margins are measured on QNX. Numbers shown in the video come from a machine with hardware virtualisation
(KVM) or a Raspberry Pi 5; plain software emulation is used for development only.

## Repository rules
- Everything in the repository is in English.
- Never commit QNX license keys or `~/.qnx/`.
- Private during development; public with the Apache-2.0 license before submission.
