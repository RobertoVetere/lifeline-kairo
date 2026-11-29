/* Lifeline vehicle and cabin simulator. See sim.h and docs/models.md. */
#include "sim.h"

#include <math.h>

#define TAU_PARKED_MIN 25.0f   /* parked cabin approaches its equilibrium with this time constant */
#define TAU_COOL_MIN 6.0f      /* active climate pulls towards the setpoint */
#define TAU_FAN_MIN 30.0f      /* fan only: weak pull towards outside air */
#define CO_ENGINE_PPM_MIN 30.0f
#define CO_DECAY_MIN 20.0f
#define ICE_FUEL_PCT_PER_MIN (0.9f / 60.0f / 50.0f * 100.0f)

static const ll_scenario SCENARIOS[] = {
    {"ev-street", "EV parked in the street, 35 °C, sunny", LL_VEHICLE_EV, LL_PLACE_STREET, LL_OCC_CHILD,
     35.0f, 30.0f, 20.0f, 62.0f, 60.0f, 0, 0, 40u * 60000u, 0},
    {"ice-garage", "Petrol car in a closed garage, 32 °C", LL_VEHICLE_ICE, LL_PLACE_GARAGE_CLOSED, LL_OCC_CHILD,
     32.0f, 29.0f, 6.0f, 70.0f, 0.0f, 0, 0, 40u * 60000u, 0},
    {"ev-low-battery", "EV with 14 % battery in the street, 33 °C", LL_VEHICLE_EV, LL_PLACE_STREET, LL_OCC_CHILD,
     33.0f, 29.0f, 18.0f, 14.0f, 60.0f, 0, 0, 40u * 60000u, 0},
    {"bag-on-seat", "Shopping bag moving on the seat (no person)", LL_VEHICLE_EV, LL_PLACE_STREET, LL_OCC_OBJECT,
     35.0f, 30.0f, 20.0f, 62.0f, 60.0f, 0, 0, 10u * 60000u, 0},
    {"radar-fault", "Cabin radar ECU fails while the child is alone", LL_VEHICLE_EV, LL_PLACE_STREET, LL_OCC_CHILD,
     35.0f, 30.0f, 20.0f, 62.0f, 60.0f, 0, 0, 15u * 60000u, 180000u},
    {"carer-returns", "Carer answers and comes back after 4 minutes", LL_VEHICLE_EV, LL_PLACE_STREET, LL_OCC_CHILD,
     35.0f, 30.0f, 20.0f, 62.0f, 60.0f, 60000u, 240000u, 8u * 60000u, 0},
};

int ll_scenario_count(void) { return (int)(sizeof SCENARIOS / sizeof SCENARIOS[0]); }

const ll_scenario *ll_scenario_get(int index) {
    if (index < 0 || index >= ll_scenario_count()) return 0;
    return &SCENARIOS[index];
}

void ll_plant_init(ll_plant *p, const ll_scenario *sc) {
    p->t_ms = 0;
    p->cabin_c = sc->start_cabin_c;
    p->co_ppm = 2.0f;
    p->soc_pct = sc->soc_pct;
    p->breath_phase = 0.0f;
    p->radar_motion_mm = 0.0f;
    p->breaths_per_min = sc->occupant == LL_OCC_CHILD ? 32.0f : sc->occupant == LL_OCC_PET ? 24.0f : 0.0f;
}

void ll_plant_step(ll_plant *p, const ll_scenario *sc, const ll_outputs *cmd, uint32_t dt_ms) {
    float dt_min = (float)dt_ms / 60000.0f;
    float window_cool = (float)cmd->windows_pct * 0.15f;
    float equilibrium = sc->outside_temp_c + sc->sun_gain_c - window_cool;
    float d = (equilibrium - p->cabin_c) / TAU_PARKED_MIN;

    bool powered = sc->vehicle == LL_VEHICLE_EV ? p->soc_pct > 0.5f : cmd->engine_start;
    if ((cmd->hvac == LL_HVAC_COOL || cmd->hvac == LL_HVAC_HEAT) && powered) {
        d = (cmd->hvac_setpoint_c - p->cabin_c) / TAU_COOL_MIN;
    } else if (cmd->hvac == LL_HVAC_FAN) {
        d += (sc->outside_temp_c - p->cabin_c) / TAU_FAN_MIN;
    }
    p->cabin_c += d * dt_min;

    if (sc->vehicle == LL_VEHICLE_EV) {
        float kw = cmd->hvac == LL_HVAC_COOL ? 2.5f : cmd->hvac == LL_HVAC_HEAT ? 3.0f : cmd->hvac == LL_HVAC_FAN ? 0.3f : 0.0f;
        if (cmd->hvac_setpoint_c >= 27.5f) kw *= 0.62f; /* economy setpoint */
        if (sc->battery_kwh > 0.0f) p->soc_pct -= kw * (dt_min / 60.0f) / sc->battery_kwh * 100.0f;
    } else if (cmd->engine_start) {
        p->soc_pct -= ICE_FUEL_PCT_PER_MIN * dt_min;
    }
    if (p->soc_pct < 0.0f) p->soc_pct = 0.0f;

    bool exhaust_inside = sc->vehicle == LL_VEHICLE_ICE && cmd->engine_start && sc->place == LL_PLACE_GARAGE_CLOSED;
    if (exhaust_inside) p->co_ppm += CO_ENGINE_PPM_MIN * dt_min;
    else p->co_ppm += (2.0f - p->co_ppm) / CO_DECAY_MIN * dt_min;

    if (p->breaths_per_min > 0.0f) {
        p->breath_phase += 6.2831853f * p->breaths_per_min * dt_min;
        if (p->breath_phase > 6.2831853f) p->breath_phase = fmodf(p->breath_phase, 6.2831853f);
        p->radar_motion_mm = 2.5f * sinf(p->breath_phase);
    } else if (sc->occupant == LL_OCC_OBJECT) {
        p->radar_motion_mm = 1.0f * sinf((float)p->t_ms * 0.0007f); /* slow, irregular sway */
    }
    p->t_ms += dt_ms;
}

void ll_sense(const ll_plant *p, const ll_scenario *sc, ll_inputs *in) {
    in->t_ms = p->t_ms;
    in->cabin_temp_c = p->cabin_c;
    in->outside_temp_c = sc->outside_temp_c;
    in->co_ppm = p->co_ppm;
    in->soc_pct = p->soc_pct;
    in->battery_kwh = sc->battery_kwh;
    in->occupant = sc->occupant;
    in->occupant_conf = sc->occupant == LL_OCC_NONE ? 0.0f : 0.92f;
    in->car_locked = sc->door_open_ms == 0 || p->t_ms < sc->door_open_ms;
    in->key_nearby = false;
    in->occupant_sensor_lost = sc->radar_fault_ms != 0 && p->t_ms >= sc->radar_fault_ms;
    in->door_opened = sc->door_open_ms != 0 && p->t_ms >= sc->door_open_ms && p->t_ms < sc->door_open_ms + 200u;
    in->carer_ack = sc->carer_ack_ms != 0 && p->t_ms >= sc->carer_ack_ms;
    in->vehicle = sc->vehicle;
    in->place = sc->place;
}

/* Deterministic hash noise in [-1, 1]. */
static float hnoise(uint32_t n) {
    n = (n << 13) ^ n;
    n = n * (n * n * 15731u + 789221u) + 1376312589u;
    return 1.0f - (float)(n & 0x7fffffffu) / 1073741824.0f;
}

/* Smooth aperiodic value noise with knots every second. */
static float vnoise(float t_s, uint32_t seed) {
    float k = floorf(t_s);
    float f = t_s - k;
    float a = hnoise((uint32_t)k * 2654435761u + seed);
    float b = hnoise((uint32_t)(k + 1.0f) * 2654435761u + seed);
    float w = f * f * (3.0f - 2.0f * f);
    return a + (b - a) * w;
}

void ll_radar_window(const ll_plant *p, const ll_scenario *sc, int8_t wave[LL_WAVE_LEN]) {
    float bpm = 0.0f, amp = 0.0f;
    switch (sc->occupant) {
    case LL_OCC_CHILD: bpm = 32.0f; amp = 2.5f; break;
    case LL_OCC_PET: bpm = 24.0f; amp = 1.5f; break;
    case LL_OCC_ADULT: bpm = 15.0f; amp = 5.0f; break;
    default: break;
    }
    float now_s = (float)p->t_ms / 1000.0f;
    for (int i = 0; i < LL_WAVE_LEN; i++) {
        float t = now_s - (float)(LL_WAVE_LEN - 1 - i) / (float)LL_WAVE_HZ;
        uint32_t tick = (uint32_t)(t * (float)LL_WAVE_HZ + 100000.0f);
        float mm = 0.06f * hnoise(tick * 7919u + 17u);
        if (bpm > 0.0f) {
            float wobble = 0.5f * vnoise(t * 0.15f, 3u); /* natural phase drift of breathing */
            mm += amp * sinf(6.2831853f * bpm / 60.0f * t + wobble) + 0.12f * hnoise(tick * 104729u + 5u);
        } else if (sc->occupant == LL_OCC_OBJECT) {
            mm += 1.2f * vnoise(t * 1.3f, 11u) + 0.7f * vnoise(t * 3.1f, 29u) + 0.4f * vnoise(t * 5.3f, 47u);
        }
        float q = mm / LL_WAVE_STEP_MM;
        if (q > 127.0f) q = 127.0f;
        if (q < -127.0f) q = -127.0f;
        wave[i] = (int8_t)lrintf(q);
    }
}
