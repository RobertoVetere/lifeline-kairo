/*
 * Lifeline rescue arbiter: portable, deterministic core.
 *
 * The same C11 code runs inside the QNX arbiter process and, compiled to WebAssembly, in the digital twin.
 * No heap, no I/O, no clock: every input arrives in `ll_inputs` and every decision leaves in `ll_outputs`,
 * so a tick has a fixed worst-case cost and the same inputs always give the same decision.
 */
#ifndef LIFELINE_ARBITER_H
#define LIFELINE_ARBITER_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** What the cabin radar classifier believes is in the car. */
typedef enum {
    LL_OCC_NONE = 0,
    LL_OCC_CHILD = 1,
    LL_OCC_ADULT = 2,
    LL_OCC_PET = 3,
    LL_OCC_OBJECT = 4
} ll_occupant;

typedef enum { LL_VEHICLE_EV = 0, LL_VEHICLE_ICE = 1 } ll_vehicle;

typedef enum { LL_PLACE_STREET = 0, LL_PLACE_GARAGE_OPEN = 1, LL_PLACE_GARAGE_CLOSED = 2 } ll_place;

/** Escalation stage reached by the arbiter. Stages only move forward until a carer opens a door. */
typedef enum {
    LL_STAGE_IDLE = 0,        /* nobody alone in the car */
    LL_STAGE_CONFIRMING = 1,  /* someone detected, waiting for a stable reading */
    LL_STAGE_WARN_CARER = 2,  /* phone notification + short exterior signal */
    LL_STAGE_ALARM = 3,       /* exterior alarm: horn and lights */
    LL_STAGE_EMERGENCY = 4    /* emergency call placed */
} ll_stage;

typedef enum { LL_HVAC_OFF = 0, LL_HVAC_FAN = 1, LL_HVAC_COOL = 2, LL_HVAC_HEAT = 3 } ll_hvac;

/** Inputs for one tick. Times are scenario milliseconds, not wall-clock time. */
typedef struct {
    uint32_t t_ms;            /* scenario time */
    float cabin_temp_c;
    float outside_temp_c;
    float co_ppm;             /* carbon monoxide inside the cabin */
    float soc_pct;            /* EV battery state of charge, or ICE fuel level, 0..100 */
    float battery_kwh;        /* EV usable capacity (ignored for ICE) */
    ll_occupant occupant;     /* classifier output */
    float occupant_conf;      /* 0..1 */
    bool car_locked;          /* driver has locked the car */
    bool key_nearby;          /* the key or phone of the driver is near the car */
    bool door_opened;         /* any door opened this tick (a carer is back) */
    bool carer_ack;           /* the carer acknowledged the phone warning */
    bool occupant_sensor_lost; /* the cabin radar stopped reporting (ECU or bus fault) */
    ll_vehicle vehicle;
    ll_place place;
} ll_inputs;

/** Decision of one tick: what the actuators must do and why. */
typedef struct {
    ll_stage stage;
    bool notify_app;          /* push a warning to the carer's phone this tick */
    bool horn;
    bool lights;
    ll_hvac hvac;
    float hvac_setpoint_c;
    uint8_t windows_pct;      /* 0 = closed */
    bool engine_start;        /* only ever true for ICE in a safe place */
    bool ecall;               /* emergency call active */
    float minutes_to_harm;    /* forecast, 999 when not rising */
    float minutes_of_energy;  /* how long the chosen intervention can be sustained */
    uint16_t reason;          /* LL_R_* code of the last decision change */
    uint16_t interlocks;      /* LL_I_* bit set of hazards that blocked an action */
} ll_outputs;

/* Reason codes (stable, used by the twin and the logs). */
#define LL_R_NONE 0u
#define LL_R_OCCUPANT_DETECTED 1u
#define LL_R_CONFIRMED_ALONE 2u
#define LL_R_NO_CARER_RESPONSE 3u
#define LL_R_HEAT_RISING 4u
#define LL_R_HARM_IMMINENT 5u
#define LL_R_ENERGY_LOW 6u
#define LL_R_NO_SAFE_CLIMATE 7u
#define LL_R_CARER_RETURNED 8u
#define LL_R_COLD_RISK 9u
#define LL_R_ACKED_WAITING 10u
#define LL_R_SENSOR_LOST 11u

/* Interlock bits: hazards that made the arbiter refuse an action. */
#define LL_I_ENGINE_ENCLOSED 0x0001u   /* combustion engine in an enclosed space */
#define LL_I_CO_HIGH 0x0002u           /* carbon monoxide already high */
#define LL_I_ENERGY_RESERVE 0x0004u    /* battery kept for the emergency call */
#define LL_I_WINDOWS_STREET 0x0008u    /* windows kept almost closed in a public place */
#define LL_I_NOT_A_PERSON 0x0010u      /* the occupant is an object: no rescue */
#define LL_I_SENSOR_LOST 0x0020u       /* cabin radar lost: the occupant is assumed to be still inside */

/** Tuning constants, public so the twin can show them. */
#define LL_CONFIRM_MS 10000u            /* stable detection before acting (Euro NCAP style) */
#define LL_ALARM_AFTER_MS 90000u        /* no carer response -> exterior alarm */
#define LL_ECALL_AFTER_MS 600000u       /* no carer response -> emergency call */
#define LL_HARM_TEMP_C 40.0f            /* cabin temperature treated as harmful for a child */
#define LL_COMFORT_HIGH_C 27.0f         /* start cooling above this */
#define LL_COMFORT_LOW_C 10.0f          /* start heating below this */
#define LL_ECALL_HARM_MIN 10.0f         /* call emergency services when harm is this close */
#define LL_RESERVE_PCT 8.0f             /* battery kept for the emergency call and the 12 V net */
#define LL_CO_LIMIT_PPM 35.0f           /* never run a combustion engine above this */

/** Internal state. Plain data: copying it snapshots the arbiter. */
typedef struct {
    ll_stage stage;
    uint32_t first_seen_ms;
    uint32_t confirmed_ms;
    bool acked;
    float prev_temp_c;
    uint32_t prev_t_ms;
    float slope_c_per_min;   /* smoothed cabin temperature trend */
    bool have_prev;
    uint16_t last_reason;
    int32_t last_notify_bucket;  /* phone reminders are repeated once per minute */
    uint32_t last_signature;     /* compact copy of the last decision, to report changes */
    bool sensor_lost;            /* the cabin radar was lost on the previous tick */
} ll_state;

/** Resets the arbiter to its idle state. */
void ll_init(ll_state *s);

/**
 * Runs one arbiter tick: reads `in`, updates `s` and writes the decision to `out`.
 * Fixed cost, no allocation, no I/O. Returns true when the decision changed this tick.
 */
bool ll_step(ll_state *s, const ll_inputs *in, ll_outputs *out);

/** Forecast minutes until the cabin reaches LL_HARM_TEMP_C at the given trend (999 when not rising). */
float ll_minutes_to_harm(float cabin_temp_c, float slope_c_per_min);

/** Minutes the chosen climate mode can run with the energy left above the reserve. */
float ll_minutes_of_energy(ll_vehicle v, float soc_pct, float battery_kwh, ll_hvac mode);

/** Short English label of a reason code, for logs and the twin. */
const char *ll_reason_text(uint16_t reason);

#ifdef __cplusplus
}
#endif

#endif /* LIFELINE_ARBITER_H */
