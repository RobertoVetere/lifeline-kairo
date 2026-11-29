#!/usr/bin/env bash
# Starts the five-ECU CAN FD network in Renode, headless; the gateway link listens on TCP 3456.
# usage: tools/can-run.sh [renode-binary]   (stop: pkill -f -- "--disable-gui --console")
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RENODE="${1:-${RENODE:-renode}}"
make -C "$ROOT/ecu" >/dev/null
pkill -f -- "--disable-gui --console" 2>/dev/null || true
sleep 1
(tail -f /dev/null | ${CAN_PIN:+taskset -c $CAN_PIN} "$RENODE" --disable-gui --console \
  -e "\$fw=@$ROOT/ecu/build; include @$ROOT/can/vehicle.resc; start" > "${CAN_LOG:-/tmp/renode.log}" 2>&1 &)
for i in $(seq 1 60); do (exec 3<>/dev/tcp/127.0.0.1/3456) 2>/dev/null && { echo "vehicle network up"; exit 0; }; sleep 1; done
echo "vehicle network did not start" >&2; exit 1
