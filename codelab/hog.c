/*
 * hog: a misbehaving neighbour. After a delay it runs one busy thread per CPU at the given priority for a while,
 * the way a runaway infotainment process would, then exits.
 *
 * usage: hog [-P priority] [-d delay_s] [-s seconds]
 */
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syspage.h>
#include <time.h>
#include <unistd.h>

#define MAX_THREADS 16

static struct timespec stop_at;
static volatile uint32_t sink;

static int past_stop(void) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return now.tv_sec > stop_at.tv_sec || (now.tv_sec == stop_at.tv_sec && now.tv_nsec >= stop_at.tv_nsec);
}

static void *burn(void *arg) {
    (void)arg;
    while (!past_stop()) {
        for (uint32_t i = 0; i < 1000000u; i++) sink += i * 2654435761u;
    }
    return NULL;
}

int main(int argc, char **argv) {
    int prio = 20, delay = 10, seconds = 10, c;
    while ((c = getopt(argc, argv, "P:d:s:")) != -1) {
        switch (c) {
        case 'P': prio = atoi(optarg); break;
        case 'd': delay = atoi(optarg); break;
        case 's': seconds = atoi(optarg); break;
        default:
            fprintf(stderr, "usage: hog [-P priority] [-d delay_s] [-s seconds]\n");
            return 2;
        }
    }
    sleep((unsigned)delay);

    int cpus = _syspage_ptr->num_cpu;
    if (cpus > MAX_THREADS) cpus = MAX_THREADS;
    clock_gettime(CLOCK_MONOTONIC, &stop_at);
    stop_at.tv_sec += seconds;

    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setinheritsched(&attr, PTHREAD_EXPLICIT_SCHED);
    pthread_attr_setschedpolicy(&attr, SCHED_RR);
    struct sched_param sp = {.sched_priority = prio};
    pthread_attr_setschedparam(&attr, &sp);

    printf("hog: %d busy threads at SCHED_RR priority %d for %d s\n", cpus, prio, seconds);
    fflush(stdout);
    pthread_t th[MAX_THREADS];
    int started = 0;
    for (int i = 0; i < cpus; i++) {
        int err = pthread_create(&th[i], &attr, burn, NULL);
        if (err != 0) {
            fprintf(stderr, "hog: pthread_create: %s\n", strerror(err));
            break;
        }
        started++;
    }
    for (int i = 0; i < started; i++) pthread_join(th[i], NULL);
    printf("hog: done\n");
    fflush(stdout);
    return 0;
}
