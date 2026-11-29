/* Lifeline rescue arbiter: portable, deterministic core. See arbiter.h. */
#include "arbiter.h"

#define LL_NEVER 999.0f
#define LL_NOTIFY_EVERY_MS 60000u
#define LL_SLOPE_ALPHA 0.2f
#define LL_ICE_TANK_L 50.0f
#define LL_ICE_IDLE_L_PER_H 0.9f
#define LL_ICE_FAN_MIN 120.0f   /* fan on the 12 V battery with the engine off */
#define LL_WINDOW_CRACK_PCT 5u
#define LL_WINDOW_GARAGE_PCT 30u
#define LL_NO_CLIMATE_ECALL_C 35.0f

void ll_init(ll_state *s) {
    s->stage = LL_STAGE_IDLE;
    s->first_seen_ms = 0;
    s->confirmed_ms = 0;
    s->acked = false;
    s->prev_temp_c = 0.0f;
    s->prev_t_ms = 0;
    s->slope_c_per_min = 0.0f;
    s->have_prev = false;
    s->last_reason = LL_R_NONE;
    s->last_notify_bucket = -1;
    s->last_signature = 0;
    s->sensor_lost = false;
}

float ll_minutes_to_harm(float cabin_temp_c, float slope_c_per_min) {
    if (cabin_temp_c >= LL_HARM_TEMP_C) return 0.0f;
    if (slope_c_per_min <= 0.01f) return LL_NEVER;
    /* A cold cabin warming up is not a heat hazard: only extrapolate from within 20 °C of harm. */
    if (cabin_temp_c < LL_HARM_TEMP_C - 20.0f) return LL_NEVER;
    float m = (LL_HARM_TEMP_C - cabin_temp_c) / slope_c_per_min;
    return m > LL_NEVER ? LL_NEVER : m;
}

/* Average power draw of each climate mode on an EV, in kW. */
static float ev_power_kw(ll_hvac mode) {
    switch (mode) {
    case LL_HVAC_COOL: return 2.5f;
    case LL_HVAC_HEAT: return 3.0f;
    case LL_HVAC_FAN: return 0.3f;
    default: return 0.0f;
    }
}

float ll_minutes_of_energy(ll_vehicle v, float soc_pct, float battery_kwh, ll_hvac mode) {
    if (mode == LL_HVAC_OFF) return LL_NEVER;
    float usable_pct = soc_pct - LL_RESERVE_PCT;
    if (usable_pct <= 0.0f) return 0.0f;
    float m;
    if (v == LL_VEHICLE_EV) {
        m = (battery_kwh * usable_pct / 100.0f) / ev_power_kw(mode) * 60.0f;
    } else {
        if (mode == LL_HVAC_FAN) return LL_ICE_FAN_MIN;
        m = (LL_ICE_TANK_L * usable_pct / 100.0f) / LL_ICE_IDLE_L_PER_H * 60.0f;
    }
    return m > LL_NEVER ? LL_NEVER : m;
}

const char *ll_reason_text(uint16_t reason) {
    switch (reason) {
    case LL_R_OCCUPANT_DETECTED: return "Occupant detected in a locked car";
    case LL_R_CONFIRMED_ALONE: return "Confirmed alone: warning the carer";
    case LL_R_NO_CARER_RESPONSE: return "No response from the carer: exterior alarm";
    case LL_R_HEAT_RISING: return "Cabin heating up: climate intervention";
    case LL_R_HARM_IMMINENT: return "Harm imminent: emergency call";
    case LL_R_ENERGY_LOW: return "Energy low: economy climate to last longer";
    case LL_R_NO_SAFE_CLIMATE: return "No safe climate option: emergency call";
    case LL_R_CARER_RETURNED: return "Carer returned: standing down";
    case LL_R_COLD_RISK: return "Cabin too cold: heating";
    case LL_R_ACKED_WAITING: return "Carer on the way: keeping the cabin safe";
    case LL_R_SENSOR_LOST: return "Cabin radar lost: assuming the child is still inside";
    default: return "Monitoring";
    }
}

static void clear_outputs(ll_outputs *o) {
    o->stage = LL_STAGE_IDLE;
    o->notify_app = false;
    o->horn = false;
    o->lights = false;
    o->hvac = LL_HVAC_OFF;
    o->hvac_setpoint_c = 0.0f;
    o->windows_pct = 0;
    o->engine_start = false;
    o->ecall = false;
    o->minutes_to_harm = LL_NEVER;
    o->minutes_of_energy = LL_NEVER;
    o->reason = LL_R_NONE;
    o->interlocks = 0;
}

static uint32_t signature(const ll_outputs *o) {
    uint32_t sp = (uint32_t)(o->hvac_setpoint_c + 0.5f) & 0x3Fu;
    return (uint32_t)o->stage | ((uint32_t)o->hvac << 3) | (sp << 5) | ((uint32_t)o->windows_pct << 11) |
           ((uint32_t)o->engine_start << 18) | ((uint32_t)o->ecall << 19) | ((uint32_t)o->horn << 20) |
           ((uint32_t)o->lights << 21);
}

static void update_trend(ll_state *s, const ll_inputs *in) {
    if (s->have_prev && in->t_ms > s->prev_t_ms) {
        float dt_min = (float)(in->t_ms - s->prev_t_ms) / 60000.0f;
        float inst = (in->cabin_temp_c - s->prev_temp_c) / dt_min;
        s->slope_c_per_min += LL_SLOPE_ALPHA * (inst - s->slope_c_per_min);
    }
    s->prev_temp_c = in->cabin_temp_c;
    s->prev_t_ms = in->t_ms;
    s->have_prev = true;
}

static bool is_vulnerable(ll_occupant o) { return o == LL_OCC_CHILD || o == LL_OCC_PET; }

/* Chooses the climate intervention and the hazards that limit it. Returns true if any climate is running. */
static bool choose_climate(const ll_inputs *in, ll_outputs *o, uint16_t *reason, ll_hvac running) {
    /* Hysteresis: once conditioning, keep going until the cabin is comfortably inside the band. */
    bool too_hot = in->cabin_temp_c > LL_COMFORT_HIGH_C || o->minutes_to_harm < 30.0f ||
                   (running == LL_HVAC_COOL && in->cabin_temp_c > LL_COMFORT_HIGH_C - 4.0f);
    bool too_cold = in->cabin_temp_c < LL_COMFORT_LOW_C ||
                    (running == LL_HVAC_HEAT && in->cabin_temp_c < LL_COMFORT_LOW_C + 4.0f);
    if (!too_hot && !too_cold) return false;
    ll_hvac want = too_hot ? LL_HVAC_COOL : LL_HVAC_HEAT;
    *reason = too_hot ? LL_R_HEAT_RISING : LL_R_COLD_RISK;

    if (in->vehicle == LL_VEHICLE_ICE) {
        bool enclosed = in->place == LL_PLACE_GARAGE_CLOSED;
        bool co_high = in->co_ppm > LL_CO_LIMIT_PPM;
        if (enclosed) o->interlocks |= LL_I_ENGINE_ENCLOSED;
        if (co_high) o->interlocks |= LL_I_CO_HIGH;
        if (enclosed || co_high || in->soc_pct <= LL_RESERVE_PCT) {
            /* Never run the engine: fan on the 12 V battery and, in a private enclosed place, open windows. */
            o->hvac = LL_HVAC_FAN;
            o->minutes_of_energy = LL_ICE_FAN_MIN;
            if (enclosed) o->windows_pct = LL_WINDOW_GARAGE_PCT;
            return false;
        }
        o->engine_start = true;
        o->hvac = want;
        o->hvac_setpoint_c = too_hot ? 24.0f : 20.0f;
        o->minutes_of_energy = ll_minutes_of_energy(in->vehicle, in->soc_pct, in->battery_kwh, want);
        return true;
    }

    float full = ll_minutes_of_energy(in->vehicle, in->soc_pct, in->battery_kwh, want);
    if (full <= 0.0f) {
        o->interlocks |= LL_I_ENERGY_RESERVE;
        return false;
    }
    o->hvac = want;
    o->hvac_setpoint_c = too_hot ? 24.0f : 20.0f;
    o->minutes_of_energy = full;
    if (full < 120.0f) {
        /* Economy: a milder setpoint keeps the cabin safe for longer with the energy left. */
        o->hvac_setpoint_c = too_hot ? 28.0f : 16.0f;
        o->minutes_of_energy = full * 1.6f;
        *reason = LL_R_ENERGY_LOW;
    }
    return true;
}

bool ll_step(ll_state *s, const ll_inputs *in, ll_outputs *out) {
    clear_outputs(out);
    update_trend(s, in);
    out->minutes_to_harm = ll_minutes_to_harm(in->cabin_temp_c, s->slope_c_per_min);

    uint16_t reason = s->last_reason;

    if (in->door_opened && s->stage != LL_STAGE_IDLE) {
        ll_init(s);
        reason = LL_R_CARER_RETURNED;
    }

    bool person = is_vulnerable(in->occupant) && in->occupant_conf >= 0.6f;
    if (in->occupant == LL_OCC_OBJECT && !in->occupant_sensor_lost) out->interlocks |= LL_I_NOT_A_PERSON;
    bool alone = person && in->car_locked && !in->key_nearby;

    /*
     * Fail safe on sensor loss: without the radar nobody can see the child leave, so once an occupant has been
     * detected the arbiter keeps assuming they are inside and carries on with the rescue. Before any detection
     * there is nothing to rescue, only a fault to report.
     */
    bool lost_now = false;
    if (in->occupant_sensor_lost) {
        out->interlocks |= LL_I_SENSOR_LOST;
        if (s->stage != LL_STAGE_IDLE) {
            person = true;
            alone = in->car_locked && !in->key_nearby;
            if (!s->sensor_lost) {
                lost_now = true;
                reason = LL_R_SENSOR_LOST;
            }
        }
    }
    s->sensor_lost = in->occupant_sensor_lost;

    if (!person && s->stage != LL_STAGE_IDLE) {
        s->stage = LL_STAGE_IDLE;
        s->acked = false;
        s->last_notify_bucket = -1;
        reason = LL_R_NONE;
    }

    switch (s->stage) {
    case LL_STAGE_IDLE:
        if (alone) {
            s->stage = LL_STAGE_CONFIRMING;
            s->first_seen_ms = in->t_ms;
            reason = LL_R_OCCUPANT_DETECTED;
        }
        break;
    case LL_STAGE_CONFIRMING:
        if (!alone) {
            s->stage = LL_STAGE_IDLE;
            reason = LL_R_NONE;
        } else if (in->t_ms - s->first_seen_ms >= LL_CONFIRM_MS) {
            s->stage = LL_STAGE_WARN_CARER;
            s->confirmed_ms = in->t_ms;
            reason = LL_R_CONFIRMED_ALONE;
        }
        break;
    default:
        break;
    }

    if (s->stage >= LL_STAGE_WARN_CARER) {
        uint32_t since = in->t_ms - s->confirmed_ms;
        if (in->carer_ack && !s->acked) {
            s->acked = true;
            reason = LL_R_ACKED_WAITING;
        }
        if (!s->acked && s->stage == LL_STAGE_WARN_CARER && since >= LL_ALARM_AFTER_MS) {
            s->stage = LL_STAGE_ALARM;
            reason = LL_R_NO_CARER_RESPONSE;
        }
        if (!s->acked && s->stage < LL_STAGE_EMERGENCY && since >= LL_ECALL_AFTER_MS) {
            s->stage = LL_STAGE_EMERGENCY;
            reason = LL_R_NO_CARER_RESPONSE;
        }

        uint16_t climate_reason = LL_R_NONE;
        ll_hvac running = (ll_hvac)(s->last_signature >> 3 & 0x3u);
        bool climate = choose_climate(in, out, &climate_reason, running);
        bool was_climate = running != LL_HVAC_OFF;
        if (climate_reason != LL_R_NONE && (!was_climate || climate_reason == LL_R_ENERGY_LOW) &&
            s->stage < LL_STAGE_EMERGENCY)
            reason = climate_reason;

        bool too_hot = in->cabin_temp_c > LL_NO_CLIMATE_ECALL_C;
        bool needs_climate = climate_reason != LL_R_NONE;
        if (s->stage < LL_STAGE_EMERGENCY) {
            if (in->cabin_temp_c >= LL_HARM_TEMP_C - 1.0f ||
                (!climate && out->minutes_to_harm < LL_ECALL_HARM_MIN)) {
                /* With climate running the trend reverses; harm is only imminent if it cannot. */
                s->stage = LL_STAGE_EMERGENCY;
                reason = LL_R_HARM_IMMINENT;
            } else if (!climate && (too_hot || (needs_climate && since >= LL_ALARM_AFTER_MS))) {
                /* No safe way to condition the cabin: do not wait the full 10 minutes for help. */
                s->stage = LL_STAGE_EMERGENCY;
                reason = LL_R_NO_SAFE_CLIMATE;
            }
        }
        if (!climate && too_hot && in->place == LL_PLACE_STREET && out->windows_pct == 0) {
            out->windows_pct = LL_WINDOW_CRACK_PCT;
            out->interlocks |= LL_I_WINDOWS_STREET;
        }

        int32_t bucket = (int32_t)(since / LL_NOTIFY_EVERY_MS);
        out->notify_app = bucket != s->last_notify_bucket || lost_now; /* tell the carer at once */
        s->last_notify_bucket = bucket;
        out->lights = true;
        out->horn = s->stage >= LL_STAGE_ALARM && !s->acked;
        out->ecall = s->stage == LL_STAGE_EMERGENCY;
    }

    out->stage = s->stage;
    out->reason = reason;
    s->last_reason = reason;
    uint32_t sig = signature(out);
    bool changed = sig != s->last_signature;
    s->last_signature = sig;
    return changed;
}
