#!/usr/bin/env bash
# Boots the Lifeline QNX image in QEMU, headless. Uses KVM when available (needed for credible timing).
# UDP 5100 (frames) and 5102 (fault injection) are forwarded from the host to QNX; QNX reports to host 5101.
# usage: tools/qnx-run.sh [workdir]   (console log: <workdir>/output/console.log, stop: kill $(cat <workdir>/output/qemu.pid))
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${1:-$ROOT/qnx/vm}"
cd "$WORK"
ACCEL=(-cpu max)
if [ -w /dev/kvm ]; then ACCEL=(-enable-kvm -cpu host); fi
rm -f output/console.log
${QNX_PIN:+taskset -c $QNX_PIN} qemu-system-x86_64 "${ACCEL[@]}" -smp "${QNX_CPUS:-2}" -m 1G \
  -drive file=output/disk-qemu.vmdk,if=ide,id=drv0 \
  -netdev user,id=net0,hostfwd=udp::5100-:5100,hostfwd=udp::5102-:5102 \
  -device virtio-net-pci,netdev=net0 \
  -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
  -kernel output/ifs.bin -serial file:output/console.log -display none \
  -pidfile output/qemu.pid -daemonize
echo "QNX booting (accel: ${ACCEL[*]}); console: $WORK/output/console.log"
