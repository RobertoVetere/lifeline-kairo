/*
 * WebAssembly entry point for the twin's "try to break it" panel.
 *
 * Runs the same decision core, classifier and plant model as QNX and the tests, for a situation the visitor
 * builds (outside temperature, battery or fuel, EV or petrol, place, occupant). It runs on the browser's clock,
 * not under QNX, so it has decisions but no real-time timing: the twin labels these runs as simulations.
 *
 * Build: make -C core wasm  (clang --target=wasm32, no libc).
 */
#include "arbiter.h"
#include "classifier.h"
#include "sim.h"

#define TICK_MS 50u
#define ROW_MS 1000u
#define MAX_S 3600u
#define COLS 20

/* One row per second: the decision in force and the plant at that second (layout documented in twin/src/sandbox.ts). */
static float rows[MAX_S * COLS];
static ll_scenario custom;

/* Freestanding runtime: the compiler may emit calls to these for struct copies and clears. */
void *memset(void *d, int c, unsigned long n) {
    unsigned char *p = d;
    while (n--) *p++ = (unsigned char)c;
    return d;
}
void *memcpy(void *d, const void *s, unsigned long n) {
    unsigned char *p = d;
    const unsigned char *q = s;
    while (n--) *p++ = *q++;
    return d;
}

/** Pointer to the row buffer written by ll_wasm_run. */
__attribute__((export_name("ll_wasm_rows"))) float *ll_wasm_rows(void) { return rows; }

/** Values per row. */
__attribute__((export_name("ll_wasm_cols"))) int ll_wasm_cols(void) { return COLS; }

/**
 * Runs a custom situation for `minutes` (1..60) and returns the number of rows written.
 * vehicle: 0 EV, 1 petrol. place: 0 street, 1 open garage, 2 closed garage. occupant: ll_occupant.
 */
__attribute__((export_name("ll_wasm_run"))) int ll_wasm_run(float outside_c, float soc_pct, int vehicle, int place,
                                                            int occupant, int minutes) {
    if (minutes < 1) minutes = 1;
    if (minutes > (int)(MAX_S / 60u)) minutes = (int)(MAX_S / 60u);
    /* Start from the closest recorded scenario and change only what the visitor chose. */
    custom = *ll_scenario_get(vehicle == LL_VEHICLE_ICE ? 1 : 0);
    custom.id = "sandbox";
    custom.title = "Your situation";
    custom.vehicle = vehicle == LL_VEHICLE_ICE ? LL_VEHICLE_ICE : LL_VEHICLE_EV;
    custom.place = place < 0 || place > 2 ? LL_PLACE_STREET : (ll_place)place;
    custom.occupant = occupant < 0 || occupant > 4 ? LL_OCC_CHILD : (ll_occupant)occupant;
    custom.outside_temp_c = outside_c;
    custom.start_cabin_c = outside_c - 5.0f;
    custom.sun_gain_c = custom.place == LL_PLACE_STREET ? (outside_c > 20.0f ? 20.0f : 5.0f) : 6.0f;
    custom.soc_pct = soc_pct < 0.0f ? 0.0f : soc_pct > 100.0f ? 100.0f : soc_pct;
    custom.carer_ack_ms = 0;
    custom.door_open_ms = 0;
    custom.duration_ms = (uint32_t)minutes * 60000u;

    ll_plant p;
    ll_state s;
    ll_inputs in;
    ll_outputs out;
    memset(&out, 0, sizeof out);
    ll_plant_init(&p, &custom);
    ll_init(&s);
    ll_class cls;
    memset(&cls, 0, sizeof cls);
    int n = 0;
    uint8_t bits = 0;
    while (p.t_ms < custom.duration_ms && n < (int)MAX_S) {
        ll_sense(&p, &custom, &in);
        if (p.t_ms % 500u == 0) { /* the radar window advances at 8 Hz; classifying twice a second is enough here */
            int8_t wave[LL_WAVE_LEN];
            ll_radar_window(&p, &custom, wave);
            cls = ll_classify(wave);
        }
        in.occupant = cls.occupant;
        in.occupant_conf = cls.confidence;
        ll_step(&s, &in, &out);
        bits |= (uint8_t)((out.notify_app ? 1 : 0) | (out.horn ? 2 : 0) | (out.lights ? 4 : 0) |
                          (out.engine_start ? 8 : 0) | (out.ecall ? 16 : 0));
        ll_plant_step(&p, &custom, &out, TICK_MS);
        if (p.t_ms % ROW_MS == 0) {
            float *r = rows + n * COLS;
            r[0] = (float)p.t_ms;
            r[1] = p.cabin_c;
            r[2] = p.co_ppm;
            r[3] = p.soc_pct;
            r[4] = p.radar_motion_mm;
            r[5] = p.breaths_per_min;
            r[6] = (float)out.stage;
            r[7] = (float)out.hvac;
            r[8] = out.hvac_setpoint_c;
            r[9] = (float)out.windows_pct;
            r[10] = (float)bits;
            r[11] = out.minutes_to_harm;
            r[12] = out.minutes_of_energy;
            r[13] = (float)out.reason;
            r[14] = (float)out.interlocks;
            r[15] = (float)cls.occupant;
            r[16] = cls.confidence;
            r[17] = cls.periodicity;
            r[18] = cls.breaths_per_min;
            r[19] = cls.rms_mm;
            n++;
            bits = 0;
        }
    }
    return n;
}

/* sinf for the freestanding build: reduce to [-pi, pi], then a 9th-order odd polynomial on [-pi/2, pi/2]. */
float sinf(float x) {
    const float two_pi = 6.28318530718f, pi = 3.14159265359f, half_pi = 1.57079632679f;
    x -= two_pi * __builtin_floorf(x / two_pi + 0.5f);
    if (x > half_pi) x = pi - x;
    else if (x < -half_pi) x = -pi - x;
    float x2 = x * x;
    return x * (1.0f + x2 * (-1.0f / 6 + x2 * (1.0f / 120 + x2 * (-1.0f / 5040 + x2 * (1.0f / 362880)))));
}
