/*
 * lifelined: supervisor of the Lifeline processes on QNX.
 *
 * Starts the arbiter and the infotainment stand-in and restarts any of them that dies. It never touches the
 * arbiter's scheduling: the arbiter keeps its priority whatever happens to the rest.
 */
#include <errno.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

typedef struct {
    const char *name;
    char *const *argv;
    pid_t pid;
    unsigned restarts;
} child;

static pid_t start(child *c) {
    pid_t pid;
    if (posix_spawn(&pid, c->argv[0], NULL, NULL, c->argv, environ) != 0) {
        fprintf(stderr, "lifelined: cannot start %s: %s\n", c->name, strerror(errno));
        return -1;
    }
    printf("lifelined: started %s (pid %d)\n", c->name, (int)pid);
    fflush(stdout);
    return pid;
}

int main(int argc, char **argv) {
    const char *host = argc > 1 ? argv[1] : "10.0.2.2";
    const char *dir = argc > 2 ? argv[2] : "/system/bin";
    char arb[128], inf[128], cls[128];
    snprintf(cls, sizeof cls, "%s/lifeline-classifierd", dir);
    snprintf(arb, sizeof arb, "%s/lifeline-arbiterd", dir);
    snprintf(inf, sizeof inf, "%s/lifeline-infotainmentd", dir);
    char *arb_argv[] = {arb, "-h", (char *)host, "-P", "60", "-T", "50", NULL};
    char *inf_argv[] = {inf, "20", NULL};
    char *cls_argv[] = {cls, NULL};
    child kids[] = {{"classifierd", cls_argv, -1, 0}, {"arbiterd", arb_argv, -1, 0}, {"infotainmentd", inf_argv, -1, 0}};
    const int n = (int)(sizeof kids / sizeof kids[0]);

    for (int i = 0; i < n; i++) kids[i].pid = start(&kids[i]);

    for (;;) {
        int status;
        pid_t dead = wait(&status);
        if (dead < 0) {
            if (errno == EINTR) continue;
            sleep(1);
            continue;
        }
        for (int i = 0; i < n; i++) {
            if (kids[i].pid != dead) continue;
            kids[i].restarts++;
            printf("lifelined: %s (pid %d) died (%s %d), restart #%u\n", kids[i].name, (int)dead,
                   WIFSIGNALED(status) ? "signal" : "exit",
                   WIFSIGNALED(status) ? WTERMSIG(status) : WEXITSTATUS(status), kids[i].restarts);
            fflush(stdout);
            kids[i].pid = start(&kids[i]);
        }
    }
}
