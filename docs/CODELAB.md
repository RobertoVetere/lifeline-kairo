# Codelab: a periodic task that keeps its deadlines on QNX OS 8.0

**What you will build.** A periodic real-time task that wakes every 10 ms, does a fixed amount of work and
measures its own timing, plus a "noisy neighbour" that floods every CPU. You will run both on QNX OS 8.0 in QEMU
and see the deadline hold when the priorities are right, and break when they are wrong.

**What you will learn.**

- How to drive a periodic task with a timer that delivers a **pulse** to a channel (`timer_create()`,
  `SIGEV_PULSE_INIT`, `MsgReceivePulse()`), the QNX way to build a real-time loop.
- How to give a thread a real-time priority (`SCHED_FIFO`) and why priorities, not "being fast", protect a deadline.
- How to measure jitter and execution time on the target with `ClockCycles()` and the system page.
- How to put your own programs into a bootable QNX image with `mkqnximage` and run them at boot.

This is the pattern at the heart of [Lifeline](../README.md): `qnx/arbiterd.c` is this loop with the rescue logic
inside, and `qnx/infotainmentd.c` is the noisy neighbour.

**Time:** about 45 minutes. **Code:** [`codelab/`](../codelab) (`tick.c`, `hog.c`, `Makefile`).

---

## 1. Before you start

You need:

- A Linux host (Ubuntu 22.04 or later works well) with QEMU (`qemu-system-x86_64`).
- **QNX SDP 8.0**, free for non-commercial use through
  [QNX Everywhere](https://qnx.software/en/developers/get-started/qnx-everywhere): create a myQNX account, request
  the free licence, install the SDP with QNX Software Center. This codelab assumes it is in `~/qnx800`.
- Optional but recommended: KVM (`/dev/kvm` writable by your user). Without it QEMU emulates the CPU in software
  and every timing number is noisier.

Open a terminal and load the SDP environment. Every command below runs in this terminal:

```bash
source ~/qnx800/qnxsdp-env.sh
which qcc mkqnximage        # both must be found
```

## 2. The periodic task

Open [`codelab/tick.c`](../codelab/tick.c). It has five steps, numbered in the comments.

**Step 1: a real-time priority.** QNX schedules threads strictly by priority: a ready thread always runs before
any ready thread of lower priority, whatever else is going on. `SCHED_FIFO` means that, among equal priorities,
the thread keeps the CPU until it blocks.

```c
struct sched_param sp = {.sched_priority = prio};
pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
```

**Step 2: a channel.** Channels are where QNX delivers messages and pulses. The task creates a private one and a
connection to it, so the timer has somewhere to send its pulses.

```c
int chid = ChannelCreate(_NTO_CHF_PRIVATE);
int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
```

**Step 3: a timer that sends pulses.** A pulse is a tiny, non-blocking message. `SIGEV_PULSE_INIT` says: on every
expiry, send a pulse with this code to this connection, **at this priority**. The kernel delivers it; nothing in
user space has to poll a clock.

```c
struct sigevent ev;
SIGEV_PULSE_INIT(&ev, coid, prio, PULSE_CODE_TICK, 0);
timer_create(CLOCK_MONOTONIC, &ev, &timer);
timer_settime(timer, 0, &its, NULL);      /* first expiry and interval: the period */
```

**Step 4: a clock you can trust for measurements.** `ClockCycles()` reads a free-running cycle counter; the system
page tells you how many cycles there are per second.

```c
const uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
```

**Step 5: the loop.** Block until the next pulse, note the time, do the work, measure.

```c
MsgReceivePulse(chid, &pulse, sizeof pulse, NULL);
uint64_t woke = ClockCycles();
/* jitter = |(woke - prev) - period|, late if the interval is above 1.5 periods */
work();
/* execution time = ClockCycles() - woke */
```

Once per second it prints the worst jitter, the worst execution time and the number of late wake-ups in that
second.

## 3. The noisy neighbour

[`codelab/hog.c`](../codelab/hog.c) waits a few seconds, then starts one busy thread per CPU
(`_syspage_ptr->num_cpu`) with an explicit `SCHED_RR` priority, burns them for a while and exits. That is what a
runaway process looks like to the scheduler: every CPU permanently ready to run.

```c
pthread_attr_setinheritsched(&attr, PTHREAD_EXPLICIT_SCHED);
pthread_attr_setschedpolicy(&attr, SCHED_RR);
pthread_attr_setschedparam(&attr, &sp);   /* the priority given with -P */
```

## 4. Build for QNX

```bash
cd codelab
make                      # x86_64 for QEMU; ARCH=aarch64le for a Raspberry Pi
ls build/x86_64           # hog  tick
```

`qcc -Vgcc_ntox86_64` is the SDP's compiler driver; the variant selects the target.

## 5. Put them in a QNX image that runs them at boot

`mkqnximage` builds a ready-to-boot QNX image for QEMU. Create one once, then add your files with two snippets:
`system_files.custom` lists files to copy into the image, `post_start.custom` is a script run at the end of boot.

```bash
mkdir -p ~/codelab-vm && cd ~/codelab-vm
mkqnximage --type=qemu --arch=x86_64 --noprompt --hostname=codelab --build

BIN=<path-to-repo>/codelab/build/x86_64
cat > local/snippets/system_files.custom <<EOF
[perms=0755] bin/tick=$BIN/tick
[perms=0755] bin/hog=$BIN/hog
EOF

cat > local/snippets/post_start.custom <<'EOF'
echo "---> codelab: experiment 1"
tick -P 60 -T 10 -n 30 &
hog -P 20 -d 10 -s 10 &
EOF

mkqnximage --type=qemu --arch=x86_64 --noprompt --hostname=codelab --build
```

The task runs at priority 60 for 30 s; between seconds 10 and 20 the hog floods every CPU at priority 20.

## 6. Boot and watch

Boot the image headless, with two CPUs, sending the console to a file (add `-enable-kvm -cpu host` instead of
`-cpu max` if you have KVM):

```bash
cd ~/codelab-vm
qemu-system-x86_64 -cpu max -smp 2 -m 1G \
  -drive file=output/disk-qemu.vmdk,if=ide,id=drv0 \
  -netdev user,id=net0 -device virtio-net-pci,netdev=net0 \
  -kernel output/ifs.bin -serial file:output/console.log -display none \
  -pidfile output/qemu.pid -daemonize
sleep 60; grep -E 'tick|hog' output/console.log
kill $(cat output/qemu.pid)
```

**What to look for.** Lines from `tick` every second. When `hog` starts, both CPUs are busy, yet the task keeps
waking every 10 ms: `late wake-ups` stays at 0 and the jitter does not change in any meaningful way between
seconds 10 and 20. The hog only gets the CPU time the task does not use.

## 7. Break it on purpose

Now give the task a priority **below** the hog. Edit the snippet:

```bash
sed -i 's/tick -P 60/tick -P 10/' local/snippets/post_start.custom
mkqnximage --type=qemu --arch=x86_64 --noprompt --hostname=codelab --build
```

Boot again and read the console. While the hog runs, `tick` prints nothing at all: a ready thread at priority 20 on
every CPU means a thread at priority 10 never runs. When the hog exits, the task resumes and reports a huge jitter
and late wake-ups for that second. Nothing in `tick.c` changed: only its priority. That is the lesson. On a
real-time OS a deadline is protected by the priority design of the whole system, not by how fast one program is.

## 8. Why it works

- **Strict, preemptive priorities.** The QNX scheduler always runs the highest-priority ready thread. When the
  timer pulse arrives for a thread at 60, it preempts the hog at 20 immediately, on whichever CPU is needed.
- **The pulse carries its priority.** `SIGEV_PULSE_INIT(..., prio, ...)` makes the kernel deliver the wake-up at
  the task's priority, so the wake-up itself is never queued behind lower-priority work.
- **The microkernel keeps services out of the way.** Drivers, the network stack and file systems are ordinary
  processes with their own priorities, so you can reason about who can preempt whom.

## 9. Going further

- **Message passing with priority inheritance.** In Lifeline the periodic task asks another process to classify a
  radar window on every tick (`MsgSend()` in `qnx/arbiterd.c`, `name_attach()` + `MsgReceive()` +
  `MsgReply()` in `qnx/classifierd.c`). QNX runs the server at the client's priority while it serves it, so the
  service inherits the deadline's priority and the noisy neighbour cannot delay it either.
- **Supervise and restart.** `qnx/lifelined.c` starts processes with `posix_spawn()` and restarts any that dies;
  `qnx/infotainmentd.c` crashes on purpose to show that the periodic task does not notice.
- **Budget, not only priority.** For code you do not trust, `SCHED_SPORADIC` gives a thread a CPU budget the kernel
  enforces: past it, the thread drops to a low priority until the budget is replenished.

You now have the core of a real-time control loop on QNX OS 8.0: a timer, a pulse, a channel, a priority and a
measurement you can trust.
