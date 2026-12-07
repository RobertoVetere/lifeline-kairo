# Lifeline — plant models and decision rules

The plant model (`core/sim.c`) stands in for the physical car. It is deliberately simple, deterministic and
documented here so every number on screen can be traced. The arbiter (`core/arbiter.c`) never reads the plant:
it only sees sensor frames.

## Cabin heat
A parked car's cabin approaches an equilibrium temperature `T_eq = T_outside + sun_gain − windows × 0.15 °C/%`
with a first-order lag of 25 minutes. This reproduces the shape reported by hot-car studies: most of the rise
happens in the first 30 minutes. With active climate the cabin approaches the set-point with a 6-minute time
constant; a fan alone pulls weakly towards outside air (30 minutes).

## Energy
- Electric car: cooling 2.5 kW, heating 3 kW, fan 0.3 kW; the economy set-point (28 °C) draws 62 % of full cooling.
  8 % of the battery is always kept for the emergency call and the 12 V network.
- Combustion car: idling with A/C burns 0.9 l/h from a 50 l tank; the fan runs on the 12 V battery for 120 minutes.

## Carbon monoxide
Only a combustion engine running in a closed garage adds carbon monoxide (30 ppm per minute). Lifeline never lets
that happen: the engine interlock blocks it, so the CO level stays at background in every recorded scenario.

## Radar
The occupant's chest moves 2.5 mm at 32 breaths per minute (child) or 24 (pet); an object sways slowly without
a breathing rhythm. The rig sends 8 s of micro-motion (64 samples at 8 Hz, 0.05 mm steps) on CAN; the radar ECU
validates it and QNX's `classifierd` classifies it (`core/classifier.c`): no motion means nobody; no clear
periodicity (autocorrelation below 0.8) means an object; otherwise the breathing rate separates a child
(≥ 27 breaths/min) from a pet (≥ 19), and below that a large chest amplitude means an adult.

## Decision rules (arbiter)
| Rule | Value |
| --- | --- |
| Stable detection before acting | 10 s |
| Carer warned | immediately after confirmation, repeated every minute |
| Exterior alarm (horn, lights) | 90 s without the carer acknowledging |
| Emergency call | 10 min without acknowledgement, or harm forecast < 10 min with no climate possible, or no safe climate option once the alarm stage is reached, or cabin ≥ 39 °C |
| Cooling | cabin > 27 °C or harm forecast < 30 min; continues until 23 °C |
| Harm forecast | linear extrapolation of the smoothed cabin trend to 40 °C, only from within 20 °C of it (a cold cabin warming up is not a heat risk) |
| Harm threshold | 40 °C cabin |
| Engine interlock | never start a combustion engine in a closed garage or with CO > 35 ppm |
| Radar lost | fail safe: once an occupant has been detected, the rescue carries on as if they were still inside and the carer is told at once; before any detection only the fault is reported |
| Energy reserve | 8 % battery kept for the emergency call |
| Economy climate | when the climate would last less than 2 hours |
| Windows | 30 % in a closed private garage (fan only); 5 % crack in a public place only when no climate is possible and the cabin passes 35 °C |

These thresholds are design choices for the prototype, aligned with the Euro NCAP child presence detection
protocol's escalation timing; they are not validated medical limits.
