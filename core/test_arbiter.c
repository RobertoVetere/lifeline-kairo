/* Unit and scenario tests for the Lifeline arbiter core. Build: make -C core test */
#include <stdio.h>
#include <string.h>

#include "arbiter.h"
#include "sim.h"

static int failures = 0;
#define CHECK(cond, msg)                                                   \
    do {                                                                   \
        if (!(cond)) {                                                     \
            fprintf(stderr, "FAIL %s:%d %s\n", __FILE__, __LINE__, msg);   \
            failures++;                                                    \
        }                                                                  \
    } while (0)

typedef struct {
    ll_stage max_stage;
    uint32_t warn_ms, alarm_ms, ecall_ms, cool_ms;
    bool engine_ever, window_ever;
    uint16_t interlocks_seen;
    float max_cabin_c, end_cabin_c, end_soc;
    float min_setpoint_c;
    ll_stage end_stage;
} run_summary;

static run_summary run(const char *id) {
    run_summary r;
    memset(&r, 0, sizeof r);
    r.min_setpoint_c = 99.0f;
    const ll_scenario *sc = 0;
    for (int i = 0; i < ll_scenario_count(); i++)
        if (strcmp(ll_scenario_get(i)->id, id) == 0) sc = ll_scenario_get(i);
    if (!sc) {
        fprintf(stderr, "unknown scenario %s\n", id);
        failures++;
        return r;
    }
    ll_plant p;
    ll_state s;
    ll_inputs in;
    ll_outputs out;
    memset(&out, 0, sizeof out);
    ll_plant_init(&p, sc);
    ll_init(&s);
    const uint32_t dt = 50u;
    while (p.t_ms < sc->duration_ms) {
        ll_sense(&p, sc, &in);
        int8_t wave[LL_WAVE_LEN];
        ll_radar_window(&p, sc, wave);
        ll_class cls = ll_classify(wave);
        in.occupant = cls.occupant; /* the arbiter only knows what the classifier says */
        in.occupant_conf = cls.confidence;
        if (in.occupant_sensor_lost) { /* no radar data any more: the classifier has nothing to say */
            in.occupant = LL_OCC_NONE;
            in.occupant_conf = 0.0f;
        }
        ll_step(&s, &in, &out);
        if (out.stage > r.max_stage) r.max_stage = out.stage;
        if (!r.warn_ms && out.stage >= LL_STAGE_WARN_CARER) r.warn_ms = p.t_ms;
        if (!r.alarm_ms && out.stage >= LL_STAGE_ALARM) r.alarm_ms = p.t_ms;
        if (!r.ecall_ms && out.ecall) r.ecall_ms = p.t_ms;
        if (!r.cool_ms && out.hvac == LL_HVAC_COOL) r.cool_ms = p.t_ms;
        if (out.engine_start) r.engine_ever = true;
        if (out.windows_pct) r.window_ever = true;
        if (out.hvac == LL_HVAC_COOL && out.hvac_setpoint_c < r.min_setpoint_c) r.min_setpoint_c = out.hvac_setpoint_c;
        r.interlocks_seen |= out.interlocks;
        if (p.cabin_c > r.max_cabin_c) r.max_cabin_c = p.cabin_c;
        ll_plant_step(&p, sc, &out, dt);
    }
    r.end_cabin_c = p.cabin_c;
    r.end_soc = p.soc_pct;
    r.end_stage = out.stage;
    printf("%-15s warn=%5.1fs cool=%6.1fs alarm=%6.1fs ecall=%7.1fs maxT=%4.1f endT=%4.1f soc=%5.1f%% lock=0x%02x\n",
           id, r.warn_ms / 1000.0, r.cool_ms / 1000.0, r.alarm_ms / 1000.0, r.ecall_ms / 1000.0, r.max_cabin_c,
           r.end_cabin_c, r.end_soc, r.interlocks_seen);
    return r;
}

static void test_pure_functions(void) {
    CHECK(ll_minutes_to_harm(-5.0f, 6.0f) >= 999.0f, "a cold cabin warming up is not a heat forecast");

    CHECK(ll_minutes_to_harm(30.0f, 1.0f) > 9.9f && ll_minutes_to_harm(30.0f, 1.0f) < 10.1f, "harm forecast");
    CHECK(ll_minutes_to_harm(30.0f, 0.0f) >= 999.0f, "no rise, no harm");
    CHECK(ll_minutes_to_harm(41.0f, 0.5f) == 0.0f, "already harmful");
    CHECK(ll_minutes_of_energy(LL_VEHICLE_EV, 8.0f, 60.0f, LL_HVAC_COOL) == 0.0f, "reserve is kept");
    float m = ll_minutes_of_energy(LL_VEHICLE_EV, 58.0f, 60.0f, LL_HVAC_COOL);
    CHECK(m > 700.0f && m < 730.0f, "EV energy budget"); /* 30 kWh / 2.5 kW = 12 h -> capped 999? no: 720 */
    CHECK(ll_minutes_of_energy(LL_VEHICLE_ICE, 50.0f, 0.0f, LL_HVAC_FAN) == 120.0f, "ICE fan on 12 V");
    CHECK(strlen(ll_reason_text(LL_R_HARM_IMMINENT)) > 0, "reason text");
}

static void test_scenarios(void) {
    run_summary ev = run("ev-street");
    CHECK(ev.warn_ms >= LL_CONFIRM_MS && ev.warn_ms <= LL_CONFIRM_MS + 100u, "EV: carer warned after confirmation");
    CHECK(ev.cool_ms > 0 && ev.cool_ms <= LL_CONFIRM_MS + 100u, "EV: cooling starts at once in a hot cabin");
    CHECK(ev.alarm_ms >= LL_CONFIRM_MS + LL_ALARM_AFTER_MS, "EV: exterior alarm after no response");
    CHECK(ev.ecall_ms > 0, "EV: emergency call after 10 minutes without response");
    CHECK(ev.max_cabin_c < LL_HARM_TEMP_C, "EV: cabin never reaches harmful heat");
    CHECK(!ev.engine_ever, "EV: never an engine");

    run_summary ice = run("ice-garage");
    CHECK(!ice.engine_ever, "ICE in closed garage: engine never started");
    CHECK(ice.interlocks_seen & LL_I_ENGINE_ENCLOSED, "ICE in closed garage: enclosed interlock raised");
    CHECK(ice.window_ever, "ICE in closed garage: windows opened");
    CHECK(ice.ecall_ms > 0 && ice.ecall_ms < 400000u, "ICE in closed garage: emergency call well before 10 minutes");

    run_summary low = run("ev-low-battery");
    CHECK(low.min_setpoint_c >= 28.0f, "EV low battery: economy setpoint");
    CHECK(low.end_soc >= LL_RESERVE_PCT - 0.5f, "EV low battery: reserve kept for the emergency call");
    CHECK(low.max_cabin_c < LL_HARM_TEMP_C, "EV low battery: cabin kept below harm");

    run_summary bag = run("bag-on-seat");
    CHECK(bag.max_stage == LL_STAGE_IDLE, "bag: no rescue for an object");
    CHECK(bag.interlocks_seen & LL_I_NOT_A_PERSON, "bag: classified as not a person");

    run_summary lost = run("radar-fault");
    CHECK(lost.interlocks_seen & LL_I_SENSOR_LOST, "radar fault: sensor loss reported");
    CHECK(lost.end_stage == LL_STAGE_EMERGENCY, "radar fault: rescue carries on to the emergency call");
    CHECK(lost.ecall_ms > 0 && lost.ecall_ms <= LL_CONFIRM_MS + LL_ECALL_AFTER_MS + 100u, "radar fault: eCall on schedule");
    CHECK(lost.max_cabin_c < LL_HARM_TEMP_C, "radar fault: cabin still kept below harm");

    {
        /* Radar lost before anything was detected: report the fault, but there is nobody to rescue. */
        ll_state st;
        ll_inputs in;
        ll_outputs o;
        memset(&in, 0, sizeof in);
        ll_init(&st);
        in.t_ms = 1000;
        in.cabin_temp_c = 30.0f;
        in.car_locked = true;
        in.occupant_sensor_lost = true;
        ll_step(&st, &in, &o);
        CHECK(o.stage == LL_STAGE_IDLE && (o.interlocks & LL_I_SENSOR_LOST), "radar lost while idle: fault only");
    }

    run_summary back = run("carer-returns");
    CHECK(back.alarm_ms == 0, "carer acknowledged: no exterior alarm");
    CHECK(back.end_stage == LL_STAGE_IDLE, "carer opened the door: stand down");
}

static void test_classifier(void) {
    ll_occupant kinds[] = {LL_OCC_CHILD, LL_OCC_PET, LL_OCC_ADULT, LL_OCC_OBJECT, LL_OCC_NONE};
    for (unsigned k = 0; k < sizeof kinds / sizeof kinds[0]; k++) {
        ll_scenario sc = *ll_scenario_get(0);
        sc.occupant = kinds[k];
        ll_plant p;
        ll_plant_init(&p, &sc);
        int right = 0, total = 0;
        for (uint32_t t = 8000; t < 600000; t += 3700) {
            p.t_ms = t;
            int8_t w[LL_WAVE_LEN];
            ll_radar_window(&p, &sc, w);
            ll_class c = ll_classify(w);
            right += c.occupant == kinds[k];
            total++;
        }
        printf("classifier %d: %d/%d correct\n", kinds[k], right, total);
        CHECK(right * 100 >= total * 95, "classifier accuracy >= 95 %");
    }
}

static void test_determinism(void) {
    run_summary a = run("ev-street");
    run_summary b = run("ev-street");
    CHECK(memcmp(&a, &b, sizeof a) == 0, "same inputs, same decisions");
}

int main(void) {
    test_pure_functions();
    test_classifier();
    test_scenarios();
    test_determinism();
    if (failures) {
        fprintf(stderr, "%d check(s) failed\n", failures);
        return 1;
    }
    printf("all checks passed\n");
    return 0;
}
