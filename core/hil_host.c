/*
 * hil_host: hardware-in-the-loop rig for Lifeline.
 *
 * The plant model plays the physical car. It talks only to the vehicle network: it injects sensor values as
 * CAN restbus frames through the zonal gateway (an STM32 ECU in Renode) and reads back what the ECUs actually
 * do (compressor duty, window position, horn, engine). The gateway builds the central computer's frames from
 * ECU data; this program only carries them over the "Ethernet" leg to QNX (UDP) and carries the decisions back.
 * Every tick is recorded as JSON Lines for the digital twin.
 *
 * usage: hil_host <scenario-id> <session.jsonl> [--gateway host:port] [--qnx host] [--speed N]
 *                 [--hog s] [--calm s] [--crash s]
 */
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#include "../ecu/canmap.h"
#include "arbiter.h"
#include "sim.h"
#include "wire.h"

static double now_s(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec / 1e9;
}

/* ---- SLIP link to the gateway ---- */
static int gw = -1;
static uint8_t rxbuf[1 << 16];
static size_t rxlen;

static void slip_send(uint8_t type, const void *a, size_t na, const void *b, size_t nb) {
    uint8_t out[512];
    size_t n = 0;
    out[n++] = SLIP_END;
    const uint8_t *parts[3] = {&type, a, b};
    size_t lens[3] = {1, na, nb};
    for (int k = 0; k < 3; k++)
        for (size_t i = 0; i < lens[k]; i++) {
            uint8_t c = parts[k][i];
            if (c == SLIP_END) { out[n++] = SLIP_ESC; out[n++] = SLIP_ESC_END; }
            else if (c == SLIP_ESC) { out[n++] = SLIP_ESC; out[n++] = SLIP_ESC_ESC; }
            else out[n++] = c;
        }
    out[n++] = SLIP_END;
    ssize_t w = send(gw, out, n, 0);
    (void)w;
}

static void inject(uint16_t id, const void *data, uint8_t len) {
    uint8_t hdr[3] = {(uint8_t)(id & 0xFF), (uint8_t)(id >> 8), len};
    slip_send(LINK_REC_CAN, hdr, 3, data, len);
}

/* ECU state as seen on the bus. */
typedef struct {
    uint8_t mode, setpoint, duty, fan;       /* climate */
    uint8_t horn, lights, window, locked, door, ack, ecall, notifications; /* body */
    uint8_t engine, refused;                 /* power */
    uint16_t radar_rms_cmm;
    uint32_t radar_seq;
    uint32_t frames;                         /* CAN frames seen */
    uint8_t last_210[12], last_311[12], last_410[16], last_121[8];
} ecu_view;

static void on_can(ecu_view *v, uint16_t id, const uint8_t *d, uint8_t len) {
    v->frames++;
    if (id == CAN_CLIMATE_STATUS && len >= 12) {
        v->mode = d[8]; v->setpoint = d[9]; v->duty = d[10]; v->fan = d[11];
        memcpy(v->last_210, d, 12);
    } else if (id == CAN_BODY_STATUS && len >= 12) {
        v->horn = d[0]; v->lights = d[1]; v->window = d[2]; v->locked = d[3]; v->door = d[4]; v->ack = d[5];
        v->ecall = d[6]; v->notifications = d[7];
        memcpy(v->last_311, d, 12);
    } else if (id == CAN_POWER_STATUS && len >= 16) {
        v->engine = d[12]; v->refused = d[15];
        memcpy(v->last_410, d, 16);
    } else if (id == CAN_RADAR_STATUS && len >= 8) {
        memcpy(&v->radar_seq, d, 4);
        memcpy(&v->radar_rms_cmm, d + 4, 2);
        memcpy(v->last_121, d, 8);
    }
}

static const char *hex(const uint8_t *d, size_t n, char *buf) {
    for (size_t i = 0; i < n; i++) sprintf(buf + 2 * i, "%02x", d[i]);
    buf[2 * n] = 0;
    return buf;
}

int main(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "usage: hil_host <scenario-id> <session.jsonl> [--gateway host:port] [--qnx host] [--speed N] [--hog s] [--calm s] [--crash s]\n");
        return 2;
    }
    const char *id = argv[1], *path = argv[2], *qnx = "127.0.0.1";
    char gwhost[64] = "127.0.0.1";
    int gwport = 3456;
    double speed = 10.0, hog_s = -1, calm_s = -1, crash_s = -1;
    for (int i = 3; i + 1 < argc; i += 2) {
        if (!strcmp(argv[i], "--qnx")) qnx = argv[i + 1];
        else if (!strcmp(argv[i], "--speed")) speed = atof(argv[i + 1]);
        else if (!strcmp(argv[i], "--hog")) hog_s = atof(argv[i + 1]);
        else if (!strcmp(argv[i], "--calm")) calm_s = atof(argv[i + 1]);
        else if (!strcmp(argv[i], "--crash")) crash_s = atof(argv[i + 1]);
        else if (!strcmp(argv[i], "--gateway")) {
            char *c = strchr(argv[i + 1], ':');
            if (c) { gwport = atoi(c + 1); snprintf(gwhost, sizeof gwhost, "%.*s", (int)(c - argv[i + 1]), argv[i + 1]); }
        }
    }
    const ll_scenario *sc = NULL;
    for (int i = 0; i < ll_scenario_count(); i++)
        if (!strcmp(ll_scenario_get(i)->id, id)) sc = ll_scenario_get(i);
    if (!sc) { fprintf(stderr, "unknown scenario %s\n", id); return 2; }

    gw = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in ga = {.sin_family = AF_INET, .sin_port = htons((uint16_t)gwport)};
    inet_pton(AF_INET, gwhost, &ga.sin_addr);
    if (connect(gw, (struct sockaddr *)&ga, sizeof ga) != 0) { perror("gateway"); return 1; }
    int one = 1;
    setsockopt(gw, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
    fcntl(gw, F_SETFL, O_NONBLOCK);

    int udp = socket(AF_INET, SOCK_DGRAM, 0);
    struct sockaddr_in local = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_REPORT), .sin_addr.s_addr = INADDR_ANY};
    if (bind(udp, (struct sockaddr *)&local, sizeof local) != 0) { perror("bind"); return 1; }
    fcntl(udp, F_SETFL, O_NONBLOCK);
    struct sockaddr_in arb = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_FRAME)};
    inet_pton(AF_INET, qnx, &arb.sin_addr);
    struct sockaddr_in chaos = arb;
    chaos.sin_port = htons(LL_PORT_CHAOS);

    FILE *out = fopen(path, "w");
    if (!out) { perror(path); return 1; }
    fprintf(out, "{\"type\":\"session\",\"scenario\":\"%s\",\"title\":\"%s\",\"vehicle\":%d,\"place\":%d,\"occupant\":%d,"
                 "\"outside_c\":%.1f,\"speed\":%.1f,\"source\":\"qnx+can\"}\n",
            sc->id, sc->title, sc->vehicle, sc->place, sc->occupant, sc->outside_temp_c, speed);

    ll_plant p;
    ll_plant_init(&p, sc);
    ecu_view v;
    memset(&v, 0, sizeof v);
    ll_outputs act;
    memset(&act, 0, sizeof act);
    const uint32_t dt_ms = (uint32_t)(50.0 * speed);
    double next = now_s();
    uint32_t eth_up = 0, reports = 0;
    int hog_sent = 0, calm_sent = 0, crash_sent = 0, fault_sent = 0;
    char h1[40], h2[40], h3[40], h4[40];

    /* Let the network settle and the arbiter see a fresh session. */
    while (p.t_ms < sc->duration_ms) {
        double t_s = p.t_ms / 1000.0;
        if (hog_s >= 0 && !hog_sent && t_s >= hog_s) { sendto(udp, "hog", 3, 0, (struct sockaddr *)&chaos, sizeof chaos); hog_sent = 1;
            fprintf(out, "{\"type\":\"event\",\"t_ms\":%u,\"event\":\"infotainment_hog\"}\n", p.t_ms); }
        if (calm_s >= 0 && !calm_sent && t_s >= calm_s) { sendto(udp, "calm", 4, 0, (struct sockaddr *)&chaos, sizeof chaos); calm_sent = 1;
            fprintf(out, "{\"type\":\"event\",\"t_ms\":%u,\"event\":\"infotainment_calm\"}\n", p.t_ms); }
        if (crash_s >= 0 && !crash_sent && t_s >= crash_s) { sendto(udp, "crash", 5, 0, (struct sockaddr *)&chaos, sizeof chaos); crash_sent = 1;
            fprintf(out, "{\"type\":\"event\",\"t_ms\":%u,\"event\":\"infotainment_crash\"}\n", p.t_ms); }

        /* Restbus: the physical world as the sensors would measure it. */
        ll_inputs in;
        ll_sense(&p, sc, &in);
        if (in.occupant_sensor_lost && !fault_sent) { /* fault injection: the radar ECU hangs */
            uint8_t target = 1;
            inject(CAN_HIL_FAULT, &target, 1);
            fault_sent = 1;
            fprintf(out, "{\"type\":\"event\",\"t_ms\":%u,\"event\":\"radar_ecu_fault\"}\n", p.t_ms);
        }
        int8_t wave[LL_WAVE_LEN];
        ll_radar_window(&p, sc, wave);
        inject(CAN_HIL_RADAR_RAW, wave, 64);
        uint8_t cab[8];
        memcpy(cab, &in.cabin_temp_c, 4);
        memcpy(cab + 4, &in.outside_temp_c, 4);
        inject(CAN_HIL_CABIN, cab, 8);
        uint8_t pw[16] = {0};
        memcpy(pw, &in.soc_pct, 4);
        memcpy(pw + 4, &in.co_ppm, 4);
        memcpy(pw + 8, &in.battery_kwh, 4);
        pw[12] = (uint8_t)in.vehicle;
        pw[13] = (uint8_t)in.place;
        inject(CAN_HIL_POWER, pw, 16);
        uint8_t bd[8] = {in.car_locked, in.key_nearby, in.door_opened, in.carer_ack};
        memcpy(bd + 4, &in.t_ms, 4);
        inject(CAN_HIL_BODY, bd, 8);

        /* Pump both links until the next tick. */
        next += 0.05;
        for (;;) {
            ssize_t n = recv(gw, rxbuf + rxlen, sizeof rxbuf - rxlen, 0);
            if (n > 0) rxlen += (size_t)n;
            size_t start = 0;
            for (size_t i = 0; i < rxlen; i++) {
                if (rxbuf[i] != SLIP_END) continue;
                uint8_t rec[600];
                size_t m = 0;
                for (size_t k = start; k < i && m < sizeof rec; k++) {
                    uint8_t c = rxbuf[k];
                    if (c == SLIP_ESC && k + 1 < i) { c = rxbuf[++k] == SLIP_ESC_END ? SLIP_END : SLIP_ESC; }
                    rec[m++] = c;
                }
                start = i + 1;
                if (m >= 4 && rec[0] == LINK_REC_CAN) on_can(&v, (uint16_t)(rec[1] | (rec[2] << 8)), rec + 4, rec[3]);
                else if (m == 1 + sizeof(ll_wire_frame) && rec[0] == LINK_REC_ETH) {
                    sendto(udp, rec + 1, sizeof(ll_wire_frame), 0, (struct sockaddr *)&arb, sizeof arb);
                    eth_up++;
                }
            }
            memmove(rxbuf, rxbuf + start, rxlen - start);
            rxlen -= start;

            ll_wire_report r;
            while (recvfrom(udp, &r, sizeof r, 0, NULL, NULL) == (ssize_t)sizeof r) {
                if (r.magic != LL_WIRE_REPORT_MAGIC) continue;
                if (r.t_ms > p.t_ms + 5000u) continue; /* left over from the previous scenario */
                reports++;
                slip_send(LINK_REC_ETH, &r, sizeof r, NULL, 0); /* decision back to the gateway */
                fprintf(out,
                        "{\"type\":\"tick\",\"t_ms\":%u,\"tick\":%u,\"cabin_c\":%.2f,\"co_ppm\":%.1f,\"soc\":%.2f,"
                        "\"motion_mm\":%.2f,\"bpm\":%.1f,\"stage\":%u,\"hvac\":%u,\"setpoint\":%.1f,\"windows\":%u,"
                        "\"bits\":%u,\"mth\":%.1f,\"energy_min\":%.0f,\"reason\":%u,\"interlocks\":%u,"
                        "\"late_us\":%u,\"exec_us\":%u,\"worst_late_us\":%u,\"misses\":%u,\"period_us\":%u,"
                        "\"cls\":%u,\"cls_conf\":%u,\"cls_per\":%u,\"cls_ok\":%u,\"cls_bpm\":%.1f,\"cls_rms\":%.2f,\"cls_us\":%u,"
                        "\"ecu\":{\"duty\":%u,\"fan\":%u,\"mode\":%u,\"setpoint\":%u,\"window\":%u,\"horn\":%u,\"lights\":%u,"
                        "\"ecall\":%u,\"notes\":%u,\"engine\":%u,\"refused\":%u,\"radar_seq\":%u,\"frames\":%u,"
                        "\"x210\":\"%s\",\"x311\":\"%s\",\"x410\":\"%s\",\"x121\":\"%s\"}}\n",
                        r.t_ms, r.tick, p.cabin_c, p.co_ppm, p.soc_pct, v.radar_rms_cmm / 100.0, r.breaths_per_min,
                        r.stage, r.hvac, r.hvac_setpoint_c, v.window, r.bits, r.minutes_to_harm, r.minutes_of_energy,
                        r.reason, r.interlocks, r.wake_late_us, r.exec_us, r.worst_late_us, r.deadline_misses,
                        r.period_us, r.occupant, r.occupant_conf_pct, r.periodicity_pct, r.classifier_ok,
                        r.breaths_per_min, r.motion_rms_mm, r.classifier_us, v.duty, v.fan, v.mode, v.setpoint,
                        v.window, v.horn, v.lights, v.ecall, v.notifications, v.engine, v.refused, v.radar_seq,
                        v.frames, hex(v.last_210, 12, h1), hex(v.last_311, 12, h2), hex(v.last_410, 16, h3),
                        hex(v.last_121, 8, h4));
            }
            double left = next - now_s();
            if (left <= 0) break;
            struct timespec ts = {0, (long)(left > 0.002 ? 2e6 : left * 1e9)};
            nanosleep(&ts, NULL);
        }

        /* The plant reacts only to what the ECUs actually do. */
        act.hvac = (ll_hvac)v.mode;
        act.hvac_setpoint_c = (float)v.setpoint;
        if (act.hvac >= LL_HVAC_COOL && v.duty == 0 && v.mode != 0) act.hvac = LL_HVAC_FAN; /* compressor idle */
        act.windows_pct = v.window;
        act.engine_start = v.engine != 0;
        act.horn = v.horn != 0;
        act.lights = v.lights != 0;
        act.ecall = v.ecall != 0;
        ll_plant_step(&p, sc, &act, dt_ms);
    }
    fclose(out);
    printf("%s: %u frames up via the gateway, %u decisions back, %u CAN frames seen\n", id, eth_up, reports, v.frames);
    return reports > 0 ? 0 : 1;
}
