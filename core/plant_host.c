/*
 * plant_host: runs a scenario's vehicle and cabin model on the host and drives the real QNX arbiter over UDP.
 *
 * Every 50 ms of wall time it advances the plant by 50 ms x speed of scenario time, sends a sensor frame to
 * arbiterd, applies the newest decision report it got back and records both in a JSON Lines session file that
 * the digital twin replays. Fault injection for the infotainment can be scheduled at scenario times.
 *
 * usage: plant_host <scenario-id> <session.jsonl> [--qnx host] [--speed N] [--hog sec] [--calm sec] [--crash sec]
 */
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>

#include "arbiter.h"
#include "sim.h"
#include "wire.h"

static double now_s(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec / 1e9;
}

static const char *wave_json(const int8_t *w, char *buf, size_t n) {
    size_t at = 0;
    buf[0] = 0;
    for (int i = 0; i < LL_WAVE_LEN && at + 6 < n; i++) at += (size_t)snprintf(buf + at, n - at, i ? ",%d" : "%d", w[i]);
    return buf;
}

static void send_chaos(int sock, const char *host, const char *cmd) {
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_CHAOS)};
    inet_pton(AF_INET, host, &a.sin_addr);
    sendto(sock, cmd, strlen(cmd), 0, (struct sockaddr *)&a, sizeof a);
}

int main(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "usage: plant_host <scenario-id> <session.jsonl> [--qnx host] [--speed N] [--hog s] [--calm s] [--crash s]\n");
        return 2;
    }
    const char *id = argv[1];
    const char *path = argv[2];
    const char *qnx = "127.0.0.1";
    double speed = 10.0, hog_s = -1, calm_s = -1, crash_s = -1;
    for (int i = 3; i + 1 < argc; i += 2) {
        if (!strcmp(argv[i], "--qnx")) qnx = argv[i + 1];
        else if (!strcmp(argv[i], "--speed")) speed = atof(argv[i + 1]);
        else if (!strcmp(argv[i], "--hog")) hog_s = atof(argv[i + 1]);
        else if (!strcmp(argv[i], "--calm")) calm_s = atof(argv[i + 1]);
        else if (!strcmp(argv[i], "--crash")) crash_s = atof(argv[i + 1]);
    }

    const ll_scenario *sc = NULL;
    for (int i = 0; i < ll_scenario_count(); i++)
        if (!strcmp(ll_scenario_get(i)->id, id)) sc = ll_scenario_get(i);
    if (!sc) {
        fprintf(stderr, "unknown scenario %s\n", id);
        return 2;
    }

    int sock = socket(AF_INET, SOCK_DGRAM, 0);
    struct sockaddr_in local = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_REPORT), .sin_addr.s_addr = INADDR_ANY};
    if (bind(sock, (struct sockaddr *)&local, sizeof local) != 0) {
        perror("bind");
        return 1;
    }
    struct sockaddr_in arb = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_FRAME)};
    inet_pton(AF_INET, qnx, &arb.sin_addr);

    FILE *out = fopen(path, "w");
    if (!out) {
        perror(path);
        return 1;
    }
    fprintf(out, "{\"type\":\"session\",\"scenario\":\"%s\",\"title\":\"%s\",\"vehicle\":%d,\"place\":%d,\"occupant\":%d,"
                 "\"outside_c\":%.1f,\"speed\":%.1f,\"source\":\"qnx\"}\n",
            sc->id, sc->title, sc->vehicle, sc->place, sc->occupant, sc->outside_temp_c, speed);

    ll_plant p;
    ll_plant_init(&p, sc);
    ll_outputs cmd;
    memset(&cmd, 0, sizeof cmd);
    ll_inputs in;
    uint32_t seq = 0, reports = 0;
    const double tick_s = 0.05;
    const uint32_t dt_ms = (uint32_t)(50.0 * speed);
    double next = now_s();
    char wbuf[512];
    ll_wire_frame f;
    memset(&f, 0, sizeof f);
    int hog_sent = 0, calm_sent = 0, crash_sent = 0;

    while (p.t_ms < sc->duration_ms) {
        double t_s = p.t_ms / 1000.0;
        if (hog_s >= 0 && !hog_sent && t_s >= hog_s) { send_chaos(sock, qnx, "hog"); hog_sent = 1;
            fprintf(out, "{\"type\":\"event\",\"t_ms\":%u,\"event\":\"infotainment_hog\"}\n", p.t_ms); }
        if (calm_s >= 0 && !calm_sent && t_s >= calm_s) { send_chaos(sock, qnx, "calm"); calm_sent = 1;
            fprintf(out, "{\"type\":\"event\",\"t_ms\":%u,\"event\":\"infotainment_calm\"}\n", p.t_ms); }
        if (crash_s >= 0 && !crash_sent && t_s >= crash_s) { send_chaos(sock, qnx, "crash"); crash_sent = 1;
            fprintf(out, "{\"type\":\"event\",\"t_ms\":%u,\"event\":\"infotainment_crash\"}\n", p.t_ms); }

        ll_sense(&p, sc, &in);
        memset(&f, 0, sizeof f);
        f.magic = LL_WIRE_FRAME_MAGIC;
        f.seq = ++seq;
        f.t_ms = in.t_ms;
        f.cabin_temp_c = in.cabin_temp_c;
        f.outside_temp_c = in.outside_temp_c;
        f.co_ppm = in.co_ppm;
        f.soc_pct = in.soc_pct;
        f.battery_kwh = in.battery_kwh;
        f.radar_motion_mm = p.radar_motion_mm;
        f.breaths_per_min = p.breaths_per_min;
        f.occupant = (uint8_t)in.occupant;
        f.occupant_conf_pct = (uint8_t)(in.occupant_conf * 100.0f);
        f.flags = (uint8_t)((in.car_locked ? LL_F_LOCKED : 0) | (in.key_nearby ? LL_F_KEY_NEARBY : 0) |
                            (in.door_opened ? LL_F_DOOR_OPENED : 0) | (in.carer_ack ? LL_F_CARER_ACK : 0) |
                            (in.occupant_sensor_lost ? LL_F_RADAR_LOST : 0));
        f.vehicle = (uint8_t)in.vehicle;
        f.place = (uint8_t)in.place;
        ll_radar_window(&p, sc, f.radar_wave);
        sendto(sock, &f, sizeof f, 0, (struct sockaddr *)&arb, sizeof arb);

        /* Wait for the next tick while collecting reports. */
        next += tick_s;
        for (;;) {
            double left = next - now_s();
            if (left <= 0) break;
            struct timeval tv = {0, (long)(left * 1e6)};
            setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
            ll_wire_report r;
            ssize_t n = recvfrom(sock, &r, sizeof r, 0, NULL, NULL);
            if (n != (ssize_t)sizeof r || r.magic != LL_WIRE_REPORT_MAGIC) continue;
            reports++;
            cmd.stage = (ll_stage)r.stage;
            cmd.hvac = (ll_hvac)r.hvac;
            cmd.hvac_setpoint_c = r.hvac_setpoint_c;
            cmd.windows_pct = r.windows_pct;
            cmd.engine_start = (r.bits & LL_RB_ENGINE) != 0;
            cmd.horn = (r.bits & LL_RB_HORN) != 0;
            cmd.lights = (r.bits & LL_RB_LIGHTS) != 0;
            cmd.ecall = (r.bits & LL_RB_ECALL) != 0;
            fprintf(out,
                    "{\"type\":\"tick\",\"t_ms\":%u,\"tick\":%u,\"cabin_c\":%.2f,\"co_ppm\":%.1f,\"soc\":%.2f,"
                    "\"motion_mm\":%.2f,\"bpm\":%.0f,\"stage\":%u,\"hvac\":%u,\"setpoint\":%.1f,\"windows\":%u,"
                    "\"bits\":%u,\"mth\":%.1f,\"energy_min\":%.0f,\"reason\":%u,\"interlocks\":%u,"
                    "\"late_us\":%u,\"exec_us\":%u,\"worst_late_us\":%u,\"misses\":%u,\"period_us\":%u,"
                    "\"cls\":%u,\"cls_conf\":%u,\"cls_per\":%u,\"cls_ok\":%u,\"cls_bpm\":%.1f,\"cls_rms\":%.2f,\"cls_us\":%u,"
                    "\"wave\":[%s]}\n",
                    r.t_ms, r.tick, p.cabin_c, p.co_ppm, p.soc_pct, p.radar_motion_mm, p.breaths_per_min, r.stage,
                    r.hvac, r.hvac_setpoint_c, r.windows_pct, r.bits, r.minutes_to_harm, r.minutes_of_energy,
                    r.reason, r.interlocks, r.wake_late_us, r.exec_us, r.worst_late_us, r.deadline_misses,
                    r.period_us, r.occupant, r.occupant_conf_pct, r.periodicity_pct, r.classifier_ok,
                    r.breaths_per_min, r.motion_rms_mm, r.classifier_us, wave_json(f.radar_wave, wbuf, sizeof wbuf));
        }
        ll_plant_step(&p, sc, &cmd, dt_ms);
    }
    fclose(out);
    printf("%s: %u frames sent, %u reports received\n", id, seq, reports);
    return reports > 0 ? 0 : 1;
}
