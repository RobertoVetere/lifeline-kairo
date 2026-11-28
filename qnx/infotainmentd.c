/*
 * infotainmentd: stands in for the rest of the car's software (maps, media, apps).
 *
 * Normally it does light periodic work. Fault injection arrives as UDP text commands on LL_PORT_CHAOS:
 *   "hog"   - saturate every CPU with busy threads at its own (lower) priority
 *   "calm"  - stop the busy threads
 *   "crash" - dereference a bad pointer, exactly like a real bug; the supervisor restarts the process
 * The point of the demo: none of this may delay the arbiter.
 */
#include <netinet/in.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/syspage.h>
#include <unistd.h>

#include "../core/wire.h"

#define MAX_HOGS 8

static atomic_int hogging = 0;
static volatile unsigned long sink;

static void *hog(void *arg) {
    (void)arg;
    for (;;) {
        if (atomic_load(&hogging)) {
            for (unsigned long i = 0; i < 1000000ul; i++) sink += i * 2654435761ul;
        } else {
            usleep(20000);
        }
    }
    return NULL;
}

int main(int argc, char **argv) {
    int priority = argc > 1 ? atoi(argv[1]) : 20;
    struct sched_param sp = {.sched_priority = priority};
    pthread_setschedparam(pthread_self(), SCHED_RR, &sp);

    int cpus = _syspage_ptr->num_cpu;
    if (cpus > MAX_HOGS) cpus = MAX_HOGS;
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setinheritsched(&attr, PTHREAD_EXPLICIT_SCHED);
    pthread_attr_setschedpolicy(&attr, SCHED_RR);
    pthread_attr_setschedparam(&attr, &sp);
    for (int i = 0; i < cpus * 2; i++) {
        pthread_t t;
        pthread_create(&t, &attr, hog, NULL);
    }

    int sock = socket(AF_INET, SOCK_DGRAM, 0);
    struct sockaddr_in local = {.sin_family = AF_INET, .sin_port = htons(LL_PORT_CHAOS), .sin_addr.s_addr = INADDR_ANY};
    if (sock < 0 || bind(sock, (struct sockaddr *)&local, sizeof local) != 0) {
        perror("infotainmentd: socket");
        return 1;
    }
    printf("infotainmentd: up at priority %d with %d worker threads\n", priority, cpus * 2);
    fflush(stdout);

    char buf[32];
    for (;;) {
        ssize_t n = recvfrom(sock, buf, sizeof buf - 1, 0, NULL, NULL);
        if (n <= 0) continue;
        buf[n] = 0;
        if (strncmp(buf, "hog", 3) == 0) {
            atomic_store(&hogging, 1);
            printf("infotainmentd: saturating the CPU\n");
        } else if (strncmp(buf, "calm", 4) == 0) {
            atomic_store(&hogging, 0);
            printf("infotainmentd: back to normal\n");
        } else if (strncmp(buf, "crash", 5) == 0) {
            printf("infotainmentd: crashing now\n");
            fflush(stdout);
            raise(SIGSEGV); /* same outcome as a wild pointer write */
        }
        fflush(stdout);
    }
}
