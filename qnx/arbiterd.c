/*
 * arbiterd: the Lifeline rescue arbiter as a QNX OS 8.0 process.
 *
 * Runs the portable core (core/arbiter.c) on a periodic timer pulse at a high SCHED_FIFO priority, reads the
 * latest sensor frame from the vehicle side, sends back the decision and measures its own timing on every tick
 * with ClockCycles(): wake-up lateness, execution time and deadline misses. If no frame arrives for 4 periods
 * the arbiter keeps its last decision and flags the sensors as stale.
 */
#include <errno.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/neutrino.h>
#include <sys/socket.h>
#include <sys/syspage.h>
#include <time.h>
#include <unistd.h>

#include "../core/arbiter.h"
#include "../core/wire.h"
#include "lifeline_msg.h"
#include <sys/dispatch.h>

#define PULSE_CODE_TICK (_PULSE_CODE_MINAVAIL + 1)

typedef struct {
    const char *host;
    int priority;
    int period_ms;
} options;

static void usage(void) {
    fprintf(stderr, "usage: arbiterd [-h report_host] [-P priority] [-T period_ms]\n");
    exit(2);
}

static options parse(int argc, char **argv) {
    options o = {"10.0.2.2", 60, 50};
    int c;
    while ((c = getopt(argc, argv, "h:P:T:")) != -1) {
        switch (c) {
        case 'h': o.host = optarg; break;
        case 'P': o.priority = atoi(optarg); break;
        case 'T': o.period_ms = atoi(optarg); break;
        default: usage();
        }
    }
    return o;
}

static void frame_to_inputs(const ll_wire_frame *f, ll_inputs *in) {
    in->t_ms = f->t_ms;
    in->cabin_temp_c = f->cabin_temp_c;
    in->outside_temp_c = f->outside_temp_c;
    in->co_ppm = f->co_ppm;
    in->soc_pct = f->soc_pct;
    in->battery_kwh = f->battery_kwh;
    in->occupant = (ll_occupant)f->occupant;
    in->occupant_conf = (float)f->occupant_conf_pct / 100.0f;
    in->car_locked = (f->flags & LL_F_LOCKED) != 0;
    in->key_nearby = (f->flags & LL_F_KEY_NEARBY) != 0;
    in->door_opened = (f->flags & LL_F_DOOR_OPENED) != 0;
    in->carer_ack = (f->flags & LL_F_CARER_ACK) != 0;
    in->occupant_sensor_lost = (f->flags & LL_F_RADAR_LOST) != 0;
    in->vehicle = (ll_vehicle)f->vehicle;
    in->place = (ll_place)f->place;
}

int main(int argc, char **argv) {
    options opt = parse(argc, argv);

    struct sched_param sp = {.sched_priority = opt.priority};
    if (pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp) != 0) perror("arbiterd: setschedparam");

    int chid = ChannelCreate(_NTO_CHF_PRIVATE);
    int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (chid == -1 || coid == -1) {
        perror("arbiterd: channel");
        return 1;
    }

    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, coid, opt.priority, PULSE_CODE_TICK, 0);
    timer_t timer;
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer) == -1) {
        perror("arbiterd: timer_create");
        return 1;
    }

    int sock = socket(AF_INET, SOCK_DGRAM, 0);
    struct sockaddr_in local = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_FRAME), .sin_addr.s_addr = INADDR_ANY};
    if (sock < 0 || bind(sock, (struct sockaddr *)&local, sizeof local) != 0) {
        perror("arbiterd: socket");
        return 1;
    }
    struct sockaddr_in peer = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_REPORT)};
    inet_pton(AF_INET, opt.host, &peer.sin_addr);

    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    const uint64_t period_cycles = cps * (uint64_t)opt.period_ms / 1000u;

    struct itimerspec its = {
        .it_value = {.tv_sec = 0, .tv_nsec = (long)opt.period_ms * 1000000L},
        .it_interval = {.tv_sec = 0, .tv_nsec = (long)opt.period_ms * 1000000L},
    };
    timer_settime(timer, 0, &its, NULL);

    ll_state state;
    ll_init(&state);
    ll_inputs in;
    memset(&in, 0, sizeof in);
    ll_outputs out;
    memset(&out, 0, sizeof out);
    ll_wire_frame frame;
    memset(&frame, 0, sizeof frame);
    bool have_frame = false;
    uint32_t tick = 0, misses = 0, worst_late = 0, stale_ticks = 0;
    uint64_t prev_woke = 0;

    int cls_coid = -1;
    ll_class cls = {LL_OCC_NONE, 0.0f, 0.0f, 0.0f, 0.0f};
    bool cls_ok = false;
    uint32_t cls_us = 0;

    printf("arbiterd: running at priority %d, period %d ms, reporting to %s:%d\n", opt.priority, opt.period_ms,
           opt.host, LL_PORT_REPORT);
    fflush(stdout);

    for (;;) {
        struct _pulse pulse;
        if (MsgReceivePulse(chid, &pulse, sizeof pulse, NULL) == -1) continue;
        if (pulse.code != PULSE_CODE_TICK) continue;

        /* Period jitter: how far the real interval between two wake-ups is from the nominal period. */
        uint64_t woke = ClockCycles();
        uint64_t interval = prev_woke ? woke - prev_woke : period_cycles;
        prev_woke = woke;
        uint64_t dev = interval > period_cycles ? interval - period_cycles : period_cycles - interval;
        uint32_t late_us = (uint32_t)(dev * 1000000u / cps);
        if (late_us > worst_late) worst_late = late_us;
        bool slot_missed = interval > period_cycles + period_cycles / 2;

        /* Drain the socket and keep only the newest frame. */
        bool fresh = false;
        for (;;) {
            ll_wire_frame f;
            ssize_t n = recvfrom(sock, &f, sizeof f, MSG_DONTWAIT, NULL, NULL);
            if (n < 0) break;
            if (n == (ssize_t)sizeof f && f.magic == LL_WIRE_FRAME_MAGIC) {
                if (have_frame && (f.seq < frame.seq || f.t_ms + 5000u < frame.t_ms)) {
                    /* A new scenario started on the vehicle side: fresh arbiter state and statistics. */
                    ll_init(&state);
                    memset(&out, 0, sizeof out);
                    misses = 0;
                    worst_late = 0;
                    tick = 0;
                    printf("arbiterd: new session, state reset\n");
                    fflush(stdout);
                }
                frame = f;
                have_frame = true;
                fresh = true;
            }
        }
        stale_ticks = fresh ? 0 : stale_ticks + 1;
        bool stale = stale_ticks >= 4;

        if (have_frame && !stale) {
            frame_to_inputs(&frame, &in);
            /* Ask the classifier service (native QNX message passing, priority inherited). */
            if (cls_coid == -1) cls_coid = name_open(LL_CLASSIFIER_NAME, 0);
            cls_ok = false;
            if (cls_coid != -1) {
                ll_msg_classify req;
                req.hdr.type = LL_MSG_CLASSIFY;
                req.hdr.subtype = 0;
                memcpy(req.wave, frame.radar_wave, sizeof req.wave);
                ll_msg_class_reply rep;
                uint64_t c0 = ClockCycles();
                if (MsgSend(cls_coid, &req, sizeof req, &rep, sizeof rep) == -1) {
                    name_close(cls_coid); /* the service died: reconnect on the next tick */
                    cls_coid = -1;
                } else {
                    cls = rep.result;
                    cls_ok = true;
                }
                cls_us = (uint32_t)((ClockCycles() - c0) * 1000000u / cps);
            }
            /* Without a fresh verdict the arbiter keeps the last one: it never invents an occupant. */
            in.occupant = cls.occupant;
            in.occupant_conf = cls.confidence;
            if (in.occupant_sensor_lost) { /* the window is frozen: the arbiter falls back to its fail-safe rule */
                in.occupant = LL_OCC_NONE;
                in.occupant_conf = 0.0f;
                cls_ok = false;
            }
            ll_step(&state, &in, &out);
        }

        uint64_t done = ClockCycles();
        uint32_t exec_us = (uint32_t)((done - woke) * 1000000u / cps);
        if (slot_missed || done - woke > period_cycles) misses++;

        ll_wire_report r;
        memset(&r, 0, sizeof r);
        r.magic = LL_WIRE_REPORT_MAGIC;
        r.tick = tick++;
        r.frame_seq = frame.seq;
        r.t_ms = frame.t_ms;
        r.stage = (uint8_t)out.stage;
        r.hvac = (uint8_t)out.hvac;
        r.windows_pct = out.windows_pct;
        r.bits = (uint8_t)((out.notify_app ? LL_RB_NOTIFY : 0) | (out.horn ? LL_RB_HORN : 0) |
                           (out.lights ? LL_RB_LIGHTS : 0) | (out.engine_start ? LL_RB_ENGINE : 0) |
                           (out.ecall ? LL_RB_ECALL : 0) | (stale ? LL_RB_STALE : 0));
        r.hvac_setpoint_c = out.hvac_setpoint_c;
        r.minutes_to_harm = out.minutes_to_harm;
        r.minutes_of_energy = out.minutes_of_energy;
        r.reason = out.reason;
        r.interlocks = out.interlocks;
        r.wake_late_us = late_us;
        r.exec_us = exec_us;
        r.worst_late_us = worst_late;
        r.deadline_misses = misses;
        r.period_us = (uint32_t)opt.period_ms * 1000u;
        r.occupant = (uint8_t)cls.occupant;
        r.occupant_conf_pct = (uint8_t)(cls.confidence * 100.0f);
        r.periodicity_pct = (uint8_t)(cls.periodicity * 100.0f);
        r.classifier_ok = cls_ok ? 1 : 0;
        r.breaths_per_min = cls.breaths_per_min;
        r.motion_rms_mm = cls.rms_mm;
        r.classifier_us = cls_us;
        sendto(sock, &r, sizeof r, 0, (struct sockaddr *)&peer, sizeof peer);
    }
}
