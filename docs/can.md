# Vehicle network and HIL rig

Five bare-metal firmwares (`ecu/`, about 1.3–3.5 KB each) run on emulated STM32L552 microcontrollers (Cortex-M33) in Renode (`can/vehicle.resc`). They share one CAN FD bus. The source of truth for identifiers and payloads is `ecu/canmap.h`.

## CAN matrix

| ID | Sender | Size | Content |
| --- | --- | --- | --- |
| 0x700 | HIL rig | 64 B | radar micro-motion samples (int8, 0.05 mm, 8 Hz) |
| 0x701 | HIL rig | 8 B | cabin and outside temperature |
| 0x702 | HIL rig | 16 B | state of charge, CO, battery energy, vehicle type, place |
| 0x703 | HIL rig | 8 B | locks, key, door, carer acknowledgement, scenario time |
| 0x7F0 | HIL rig | 1 B | fault injection: target ECU (1 = the cabin radar goes silent) |
| 0x120 | radar ECU | 64 B | validated radar window |
| 0x121 | radar ECU | 8 B | window sequence, motion RMS, sensor health |
| 0x210 | climate ECU | 12 B | temperatures, mode, setpoint, compressor %, fan % |
| 0x311 | body ECU | 12 B | horn, lights, window %, locks, eCall, notifications, time |
| 0x410 | power ECU | 16 B | state of charge, CO, energy, engine, refusal flag |
| 0x300 | gateway | 2 B | climate command: mode, setpoint |
| 0x310 | gateway | 4 B | body command: horn, lights, window target, eCall and notify bits |
| 0x320 | gateway | 1 B | engine start request |

## Roles

- **Radar ECU**: checks the raw window for saturation, computes motion RMS and republishes it as the validated window. The breathing classification itself runs on QNX (`classifierd`).
- **Climate ECU**: proportional compressor control towards the commanded setpoint, plus fan.
- **Body ECU**: window motor at 10 %/s, horn pattern, hazard flasher, notification counter and eCall flag.
- **Power ECU**: owns its engine interlock. It refuses a start if the car is electric, in a closed garage, CO is above 35 ppm or fuel is empty, whatever the central computer asks.
- **Zonal gateway**: builds one frame for the central computer per 50 ms restbus cycle from ECU status, turns each decision into the three commands (refreshed every 200 ms) and mirrors every bus frame to the host link. Pacing the frame by the cycle, not by the emulated clock, keeps exactly 20 frames per second however fast Renode runs. If the radar ECU stays silent for 500 ms the gateway flags it as lost in every frame, and QNX switches to its fail-safe rule.

## HIL rig

`core/hil_host` plays the physical world, the way a restbus simulator does on an automotive bench. It injects sensor values as CAN frames every 50 ms and moves the plant only from what the ECUs report: compressor mode and setpoint, window position and engine state. The QNX decision does not reach the plant directly. Each tick is logged to `sessions/<scenario>.jsonl` with the decision, the QNX timing and the ECU view, which the twin replays.

When the rig's scenario clock (0x703) goes backwards, a new scenario has started: every ECU and the gateway return to their power-on state, so nothing carries over from the previous run.

The ECUs sleep on `WFI` between SysTick interrupts, and Renode runs with a 1 ms global quantum so virtual time tracks wall time.
