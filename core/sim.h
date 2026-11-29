/*
 * Lifeline vehicle and cabin simulator (plant model).
 *
 * Stands in for the physical car during development and in the twin: cabin heat balance, carbon monoxide,
 * battery or fuel drain and the radar micro-motion signal of the occupant. It is the "world"; the arbiter
 * never reads it directly, only through sensor frames.
 *
 * Models are deliberately simple and documented in docs/models.md.
 */
#ifndef LIFELINE_SIM_H
#define LIFELINE_SIM_H

#include "arbiter.h"
#include "classifier.h"

#ifdef __cplusplus
extern "C" {
#endif

/** A scenario: the situation the car is left in. */
typedef struct {
    const char *id;
    const char *title;
    ll_vehicle vehicle;
    ll_place place;
    ll_occupant occupant;
    float outside_temp_c;
    float start_cabin_c;
    float sun_gain_c;        /* extra equilibrium heat from the sun on the parked car */
    float soc_pct;           /* EV state of charge or ICE fuel level */
    float battery_kwh;
    uint32_t carer_ack_ms;   /* 0 = carer never answers */
    uint32_t door_open_ms;   /* 0 = nobody comes back during the scenario */
    uint32_t duration_ms;
    uint32_t radar_fault_ms; /* 0 = never; otherwise the cabin radar ECU fails at this time */
} ll_scenario;

/** Plant state. */
typedef struct {
    uint32_t t_ms;
    float cabin_c;
    float co_ppm;
    float soc_pct;
    float breath_phase;      /* radians, drives the radar micro-motion signal */
    float radar_motion_mm;   /* chest displacement seen by the radar */
    float breaths_per_min;
} ll_plant;

/** Number of built-in scenarios. */
int ll_scenario_count(void);

/** Built-in scenario by index (0 .. count-1), or NULL. */
const ll_scenario *ll_scenario_get(int index);

/** Starts the plant for a scenario. */
void ll_plant_init(ll_plant *p, const ll_scenario *sc);

/** Advances the plant by dt_ms under the actuator commands of the last arbiter decision. */
void ll_plant_step(ll_plant *p, const ll_scenario *sc, const ll_outputs *cmd, uint32_t dt_ms);

/**
 * Synthesises the cabin radar's micro-motion window (LL_WAVE_LEN samples at LL_WAVE_HZ, ending now): breathing
 * for people and pets, aperiodic sway for objects, sensor noise for an empty seat. Deterministic in time.
 */
void ll_radar_window(const ll_plant *p, const ll_scenario *sc, int8_t wave[LL_WAVE_LEN]);

/** Builds the arbiter inputs (the sensor frame) from the plant at its current time. */
void ll_sense(const ll_plant *p, const ll_scenario *sc, ll_inputs *in);

#ifdef __cplusplus
}
#endif

#endif /* LIFELINE_SIM_H */
