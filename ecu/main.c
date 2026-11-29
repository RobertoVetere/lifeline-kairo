/*
 * Lifeline ECU firmware for STM32L552 (bare metal). One source, one role per build (-DROLE_*):
 *   ROLE_RADAR    cabin radar ECU: validates micro-motion windows and publishes them
 *   ROLE_CLIMATE  climate ECU: closed-loop compressor control towards the commanded mode and set-point
 *   ROLE_BODY     body ECU: horn pattern, hazard lights, window motors, door/lock sensing, phone and eCall modem
 *   ROLE_POWER    battery / engine ECU: energy state, CO sensing and its own engine interlock (defence in depth)
 *   ROLE_GATEWAY  zonal gateway: CAN <-> central computer link (SLIP over USART1 in the emulator)
 */
#include <string.h>

#include "../core/wire.h"
#include "canmap.h"
#include "hal.h"

#define STATUS_PERIOD_MS 100u

__attribute__((unused)) static float rd_f32(const uint8_t *p) {
    float f;
    memcpy(&f, p, 4);
    return f;
}
__attribute__((unused)) static void wr_f32(uint8_t *p, float f) { memcpy(p, &f, 4); }
__attribute__((unused)) static uint32_t rd_u32(const uint8_t *p) {
    uint32_t v;
    memcpy(&v, p, 4);
    return v;
}
__attribute__((unused)) static void wr_u32(uint8_t *p, uint32_t v) { memcpy(p, &v, 4); }

/*
 * New scenario detection: the HIL rig's scenario clock (0x703) going backwards means the car was "parked again",
 * so every ECU returns to its power-on state instead of carrying actuators over from the previous run.
 */
__attribute__((unused)) static bool new_scenario(const can_frame *f, uint32_t *last_t) {
    if (f->id != CAN_HIL_BODY || f->len < 8) return false;
    uint32_t t = rd_u32(f->data + 4);
    bool reset = t < *last_t;
    *last_t = t;
    return reset;
}

#if defined(ROLE_RADAR)
int main(void) {
    hal_init();
    can_init();
    uint32_t seq = 0, t_last = 0;
    bool silent = false; /* injected fault: the ECU hangs and stops publishing until the next scenario */
    can_frame f;
    for (;;) {
        hal_ms();
        if (!can_recv(&f)) {
            hal_sleep();
            continue;
        }
        if (new_scenario(&f, &t_last)) seq = 0, silent = false;
        if (f.id == CAN_HIL_FAULT && f.len >= 1 && f.data[0] == 1) silent = true;
        if (silent || f.id != CAN_HIL_RADAR_RAW || f.len != 64) continue;
        /* Validation: reject saturated windows (sensor fault) before publishing. */
        int32_t sum = 0, sat = 0;
        int64_t sq = 0;
        for (int i = 0; i < 64; i++) {
            int8_t s = (int8_t)f.data[i];
            sum += s;
            sq += (int64_t)s * s;
            sat += (s == 127 || s == -127);
        }
        int32_t mean = sum / 64;
        int64_t var = sq / 64 - (int64_t)mean * mean;
        uint32_t rms_steps = 0;
        while ((int64_t)(rms_steps + 1) * (rms_steps + 1) <= var) rms_steps++;
        uint8_t st[8];
        wr_u32(st, ++seq);
        uint16_t rms_cmm = (uint16_t)(rms_steps * 5u); /* 0.05 mm steps -> 0.01 mm */
        memcpy(st + 4, &rms_cmm, 2);
        st[6] = sat < 4 ? 1 : 0; /* health */
        st[7] = 0;
        if (st[6]) can_send(CAN_RADAR_WINDOW, f.data, 64);
        can_send(CAN_RADAR_STATUS, st, 8);
    }
}

#elif defined(ROLE_CLIMATE)
int main(void) {
    hal_init();
    can_init();
    float cabin = 25.0f, outside = 25.0f;
    uint8_t mode = 0, setpoint = 0;
    uint32_t next = 0, t_last = 0;
    can_frame f;
    for (;;) {
        uint32_t now = hal_ms();
        while (can_recv(&f)) {
            if (new_scenario(&f, &t_last)) mode = setpoint = 0;
            if (f.id == CAN_HIL_CABIN && f.len >= 8) {
                cabin = rd_f32(f.data);
                outside = rd_f32(f.data + 4);
            } else if (f.id == CAN_CMD_CLIMATE && f.len >= 2) {
                mode = f.data[0];
                setpoint = f.data[1];
            }
        }
        if (now < next) {
            hal_sleep();
            continue;
        }
        next = now + STATUS_PERIOD_MS;
        /* Proportional compressor / heater control, saturated to 0..100 %. */
        float err = mode == 2 ? cabin - (float)setpoint : mode == 3 ? (float)setpoint - cabin : 0.0f;
        float duty = err * 25.0f;
        if (duty < 0.0f) duty = 0.0f;
        if (duty > 100.0f) duty = 100.0f;
        uint8_t fan = mode == 0 ? 0 : mode == 1 ? 60 : (uint8_t)(30.0f + duty * 0.7f);
        uint8_t st[12];
        wr_f32(st, cabin);
        wr_f32(st + 4, outside);
        st[8] = mode;
        st[9] = setpoint;
        st[10] = (uint8_t)duty;
        st[11] = fan;
        can_send(CAN_CLIMATE_STATUS, st, 12);
    }
}

#elif defined(ROLE_BODY)
int main(void) {
    hal_init();
    can_init();
    uint8_t horn_cmd = 0, lights_cmd = 0, win_target = 0, bits = 0, prev_bits = 0;
    uint8_t locked = 0, door = 0, ack = 0, notifications = 0;
    uint32_t t_scn = 0;
    float window = 0.0f;
    uint32_t next = 0, last = 0, t_last = 0;
    can_frame f;
    for (;;) {
        uint32_t now = hal_ms();
        while (can_recv(&f)) {
            if (new_scenario(&f, &t_last)) {
                horn_cmd = lights_cmd = win_target = bits = prev_bits = notifications = 0;
                window = 0.0f;
            }
            if (f.id == CAN_CMD_BODY && f.len >= 4) {
                horn_cmd = f.data[0];
                lights_cmd = f.data[1];
                win_target = f.data[2] > 100 ? 100 : f.data[2];
                bits = f.data[3];
                if ((bits & 1u) && !(prev_bits & 1u)) notifications++; /* phone push on rising edge */
                prev_bits = bits;
            } else if (f.id == CAN_HIL_BODY && f.len >= 8) {
                locked = f.data[0];
                door = f.data[2];
                ack = f.data[3];
                t_scn = rd_u32(f.data + 4);
            }
        }
        if (now < next) {
            hal_sleep();
            continue;
        }
        uint32_t dt = now - last;
        last = now;
        next = now + STATUS_PERIOD_MS;
        /* Window motor: 10 % of travel per second. */
        float step = 0.01f * (float)dt;
        if (window < (float)win_target) window = window + step > (float)win_target ? (float)win_target : window + step;
        else if (window > (float)win_target) window = window - step < (float)win_target ? (float)win_target : window - step;
        uint8_t horn_out = horn_cmd && ((now / 500u) & 1u);   /* 0.5 s on / 0.5 s off */
        uint8_t lights_out = lights_cmd && ((now / 400u) & 1u); /* hazard flasher */
        uint8_t st[12];
        st[0] = horn_out;
        st[1] = lights_out;
        st[2] = (uint8_t)(window + 0.5f);
        st[3] = locked;
        st[4] = door;
        st[5] = ack;
        st[6] = (bits & 2u) ? 1 : 0; /* eCall modem active */
        st[7] = notifications;
        wr_u32(st + 8, t_scn);
        can_send(CAN_BODY_STATUS, st, 12);
    }
}

#elif defined(ROLE_POWER)
int main(void) {
    hal_init();
    can_init();
    float soc = 50.0f, co = 2.0f, kwh = 0.0f;
    uint8_t vehicle = 0, place = 0, request = 0;
    uint32_t next = 0, t_last = 0;
    can_frame f;
    for (;;) {
        uint32_t now = hal_ms();
        while (can_recv(&f)) {
            if (new_scenario(&f, &t_last)) request = 0;
            if (f.id == CAN_HIL_POWER && f.len >= 14) {
                soc = rd_f32(f.data);
                co = rd_f32(f.data + 4);
                kwh = rd_f32(f.data + 8);
                vehicle = f.data[12];
                place = f.data[13];
            } else if (f.id == CAN_CMD_POWER && f.len >= 1) {
                request = f.data[0];
            }
        }
        if (now < next) {
            hal_sleep();
            continue;
        }
        next = now + STATUS_PERIOD_MS;
        /* The engine ECU refuses on its own too: never run in a closed garage, with CO high or without fuel. */
        uint8_t refused = request && (vehicle != 1 || place == 2 || co > 35.0f || soc <= 0.5f);
        uint8_t engine = request && !refused;
        uint8_t st[16];
        wr_f32(st, soc);
        wr_f32(st + 4, co);
        wr_f32(st + 8, kwh);
        st[12] = engine;
        st[13] = vehicle;
        st[14] = place;
        st[15] = refused;
        can_send(CAN_POWER_STATUS, st, 16);
    }
}

#elif defined(ROLE_GATEWAY)
static void slip_put(uint8_t b) {
    if (b == SLIP_END) {
        uart_put(SLIP_ESC);
        uart_put(SLIP_ESC_END);
    } else if (b == SLIP_ESC) {
        uart_put(SLIP_ESC);
        uart_put(SLIP_ESC_ESC);
    } else uart_put(b);
}

static void send_record(uint8_t type, const uint8_t *a, uint32_t na, const uint8_t *b, uint32_t nb) {
    uart_put(SLIP_END);
    slip_put(type);
    for (uint32_t i = 0; i < na; i++) slip_put(a[i]);
    for (uint32_t i = 0; i < nb; i++) slip_put(b[i]);
    uart_put(SLIP_END);
}

static uint8_t rx[256];
static uint32_t rx_len;
static bool rx_esc;

int main(void) {
    hal_init();
    can_init();
    uart_init();
    static ll_wire_frame out;
    static ll_wire_report rep;
    bool have_rep = false;
    uint8_t radar[64] = {0};
    uint16_t radar_rms = 0;
    uint8_t climate[12] = {0}, body[12] = {0}, power[16] = {0};
    uint32_t seq = 0, next_cmd = 0, t_last = 0;
    bool frame_due = false;
    uint32_t quiet_until = 0, radar_last = 0; /* radar_last: when the radar ECU last reported */
    uint8_t seen = 0; /* ECUs heard from since the scenario started: no frame for QNX until all four reported */
    uint8_t last_climate[2] = {0xFF, 0xFF}, last_body[4] = {0xFF, 0xFF, 0xFF, 0xFF}, last_power = 0xFF;
    can_frame f;

    for (;;) {
        uint32_t now = hal_ms();

        /* Vehicle bus -> aggregate state, and mirror every frame to the host (HIL rig and logging). */
        /* Status frames already in flight when the scenario restarted describe the old run: wait one period. */
        bool settled = now >= quiet_until;
        while (can_recv(&f)) {
            if (f.id == CAN_RADAR_WINDOW && f.len == 64) memcpy(radar, f.data, 64), seen |= settled ? 1u : 0u;
            else if (f.id == CAN_RADAR_STATUS && f.len >= 6) memcpy(&radar_rms, f.data + 4, 2), radar_last = now;
            else if (f.id == CAN_CLIMATE_STATUS && f.len >= 12) memcpy(climate, f.data, 12), seen |= settled ? 2u : 0u;
            else if (f.id == CAN_BODY_STATUS && f.len >= 12) memcpy(body, f.data, 12), seen |= settled ? 4u : 0u;
            else if (f.id == CAN_POWER_STATUS && f.len >= 16) memcpy(power, f.data, 16), seen |= settled ? 8u : 0u;
            uint8_t hdr[3] = {(uint8_t)(f.id & 0xFF), (uint8_t)(f.id >> 8), f.len};
            send_record(LINK_REC_CAN, hdr, 3, f.data, f.len);
        }

        /* Host link -> CAN injection or a decision report from the central computer. */
        int c;
        while ((c = uart_get()) >= 0) {
            uint8_t b = (uint8_t)c;
            if (b == SLIP_END) {
                if (rx_len >= 4 && rx[0] == LINK_REC_CAN) {
                    uint16_t id = (uint16_t)(rx[1] | (rx[2] << 8));
                    uint8_t len = rx[3];
                    if (len <= 64 && rx_len >= 4u + len) {
                        can_frame inj = {.id = id, .len = len};
                        memcpy(inj.data, rx + 4, len);
                        if (inj.id == CAN_HIL_BODY) frame_due = true; /* last frame of each 50 ms restbus cycle */
                        if (new_scenario(&inj, &t_last)) {
                            /* Parked again: forget the last decision and the previous run's ECU state. */
                            have_rep = false;
                            seen = 0;
                            quiet_until = hal_ms() + 2u * STATUS_PERIOD_MS;
                            radar_last = hal_ms();
                            memset(climate, 0, sizeof climate);
                            memset(body, 0, sizeof body);
                            memset(power, 0, sizeof power);
                            memset(radar, 0, sizeof radar);
                            radar_rms = 0;
                        }
                        can_send(id, rx + 4, len);
                    }
                } else if (rx_len == 1 + sizeof rep && rx[0] == LINK_REC_ETH) {
                    memcpy(&rep, rx + 1, sizeof rep);
                    if (rep.magic == LL_WIRE_REPORT_MAGIC) have_rep = true;
                }
                rx_len = 0;
                rx_esc = false;
                continue;
            }
            if (rx_esc) {
                b = b == SLIP_ESC_END ? SLIP_END : b == SLIP_ESC_ESC ? SLIP_ESC : b;
                rx_esc = false;
            } else if (b == SLIP_ESC) {
                rx_esc = true;
                continue;
            }
            if (rx_len < sizeof rx) rx[rx_len++] = b;
        }

        /* Decisions -> actuator commands on the bus (on change, and refreshed every 200 ms). */
        if (have_rep && now >= next_cmd) {
            bool refresh = true;
            next_cmd = now + 200u;
            uint8_t cl[2] = {rep.hvac, (uint8_t)(rep.hvac_setpoint_c + 0.5f)};
            uint8_t bd[4] = {(uint8_t)((rep.bits & LL_RB_HORN) != 0), (uint8_t)((rep.bits & LL_RB_LIGHTS) != 0),
                             rep.windows_pct,
                             (uint8_t)(((rep.bits & LL_RB_NOTIFY) ? 1u : 0u) | ((rep.bits & LL_RB_ECALL) ? 2u : 0u))};
            uint8_t pw = (rep.bits & LL_RB_ENGINE) ? 1 : 0;
            if (refresh || memcmp(cl, last_climate, 2)) can_send(CAN_CMD_CLIMATE, cl, 2);
            if (refresh || memcmp(bd, last_body, 4)) can_send(CAN_CMD_BODY, bd, 4);
            if (refresh || pw != last_power) can_send(CAN_CMD_POWER, &pw, 1);
            memcpy(last_climate, cl, 2);
            memcpy(last_body, bd, 4);
            last_power = pw;
        }

        /*
         * One sensor frame for the central computer per 50 ms restbus cycle, built only from ECU data. It is paced by
         * the cycle rather than the emulated clock, so the frame rate stays exact however fast Renode runs.
         */
        if (frame_due && seen == 0x0Fu) {
            frame_due = false;
            memset(&out, 0, sizeof out);
            out.magic = LL_WIRE_FRAME_MAGIC;
            out.seq = ++seq;
            out.t_ms = t_last; /* scenario time of this cycle */
            out.cabin_temp_c = rd_f32(climate);
            out.outside_temp_c = rd_f32(climate + 4);
            out.soc_pct = rd_f32(power);
            out.co_ppm = rd_f32(power + 4);
            out.battery_kwh = rd_f32(power + 8);
            out.vehicle = power[13];
            out.place = power[14];
            out.radar_motion_mm = (float)radar_rms / 100.0f;
            out.flags = (uint8_t)((body[3] ? LL_F_LOCKED : 0) | (body[4] ? LL_F_DOOR_OPENED : 0) |
                                  (body[5] ? LL_F_CARER_ACK : 0) |
                                  (now - radar_last > 500u ? LL_F_RADAR_LOST : 0)); /* 10 radar cycles missed */
            memcpy(out.radar_wave, radar, 64);
            send_record(LINK_REC_ETH, (const uint8_t *)&out, sizeof out, 0, 0);
        }
        hal_sleep();
    }
}
#else
#error "build with one of -DROLE_RADAR -DROLE_CLIMATE -DROLE_BODY -DROLE_POWER -DROLE_GATEWAY"
#endif
