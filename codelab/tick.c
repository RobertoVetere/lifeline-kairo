/*
 * tick: a periodic real-time task on QNX OS 8.0 that measures its own timing.
 *
 * A CLOCK_MONOTONIC timer delivers a pulse every period to a private channel; the thread waits for it with
 * MsgReceivePulse() at a SCHED_FIFO priority, does a fixed amount of work and measures, with ClockCycles(), how far
 * each wake-up interval is from the period and how long the work took. Once per second it prints the worst values.
 *
 * usage: tick [-P priority] [-T period_ms] [-n seconds]
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/neutrino.h>
#include <sys/syspage.h>
#include <time.h>
#include <unistd.h>

#define PULSE_CODE_TICK (_PULSE_CODE_MINAVAIL + 1)

static volatile uint32_t sink;

/* Stands in for the real control work: always the same amount of computation. */
static void work(void) {
    for (uint32_t i = 0; i < 20000u; i++) sink += i * 2654435761u;
}

int main(int argc, char **argv) {
    int prio = 60, period_ms = 10, seconds = 30, c;
    while ((c = getopt(argc, argv, "P:T:n:")) != -1) {
        switch (c) {
        case 'P': prio = atoi(optarg); break;
        case 'T': period_ms = atoi(optarg); break;
        case 'n': seconds = atoi(optarg); break;
        default:
            fprintf(stderr, "usage: tick [-P priority] [-T period_ms] [-n seconds]\n");
            return 2;
        }
    }
    if (period_ms < 1 || period_ms > 1000 || 1000 % period_ms != 0) {
        fprintf(stderr, "tick: the period must divide 1000 ms\n");
        return 2;
    }

    /* 1. Real-time priority for this thread. */
    struct sched_param sp = {.sched_priority = prio};
    int err = pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
    if (err != 0) {
        fprintf(stderr, "tick: pthread_setschedparam: %s\n", strerror(err));
        return 1;
    }

    /* 2. A private channel and a connection to it: the timer will send its pulses here. */
    int chid = ChannelCreate(_NTO_CHF_PRIVATE);
    int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (chid == -1 || coid == -1) {
        perror("tick: channel");
        return 1;
    }

    /* 3. A periodic timer whose event is a pulse, delivered at our priority. */
    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, coid, prio, PULSE_CODE_TICK, 0);
    timer_t timer;
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer) == -1) {
        perror("tick: timer_create");
        return 1;
    }
    struct itimerspec its = {
        .it_value = {.tv_sec = 0, .tv_nsec = (long)period_ms * 1000000L},
        .it_interval = {.tv_sec = 0, .tv_nsec = (long)period_ms * 1000000L},
    };
    if (period_ms == 1000) {
        its.it_value.tv_sec = its.it_interval.tv_sec = 1;
        its.it_value.tv_nsec = its.it_interval.tv_nsec = 0;
    }
    timer_settime(timer, 0, &its, NULL);

    /* 4. ClockCycles() counts CPU cycles; the system page says how many there are per second. */
    const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    const uint64_t period = cps * (uint64_t)period_ms / 1000u;
    const uint32_t per_second = 1000u / (uint32_t)period_ms;

    printf("tick: SCHED_FIFO priority %d, period %d ms, %d s\n", prio, period_ms, seconds);
    fflush(stdout);

    uint64_t prev = 0;
    uint32_t worst_jitter_us = 0, worst_exec_us = 0, late = 0, total_late = 0;
    uint32_t ticks = 0, target = (uint32_t)seconds * per_second;
    while (ticks < target) {
        struct _pulse pulse;
        if (MsgReceivePulse(chid, &pulse, sizeof pulse, NULL) == -1) {
            if (errno == EINTR) continue;
            perror("tick: MsgReceivePulse");
            return 1;
        }
        if (pulse.code != PULSE_CODE_TICK) continue;
        ticks++;

        /* 5. Jitter: distance between the real wake-up interval and the period. */
        uint64_t woke = ClockCycles();
        if (prev != 0) {
            uint64_t interval = woke - prev;
            uint64_t dev = interval > period ? interval - period : period - interval;
            uint32_t jitter_us = (uint32_t)(dev * 1000000u / cps);
            if (jitter_us > worst_jitter_us) worst_jitter_us = jitter_us;
            if (interval > period + period / 2) late++; /* woke more than half a period late */
        }
        prev = woke;

        work();
        uint32_t exec_us = (uint32_t)((ClockCycles() - woke) * 1000000u / cps);
        if (exec_us > worst_exec_us) worst_exec_us = exec_us;

        if (ticks % per_second == 0) {
            printf("tick: t=%3us  worst jitter %7u us  worst work %5u us  late wake-ups %u\n",
                   (unsigned)(ticks / per_second), (unsigned)worst_jitter_us, (unsigned)worst_exec_us, (unsigned)late);
            fflush(stdout);
            total_late += late;
            worst_jitter_us = worst_exec_us = late = 0;
        }
    }
    printf("tick: done, %u late wake-ups in %d s\n", (unsigned)total_late, seconds);
    return 0;
}
