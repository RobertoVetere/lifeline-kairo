#!/usr/bin/env bash
# Builds a QNX OS 8.0 x86_64 QEMU image with the Lifeline processes started at boot.
# Requires the QNX SDP 8.0 environment (source <sdp>/qnxsdp-env.sh). Builds the QNX binaries first.
# usage: tools/qnx-image.sh [workdir]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${1:-$ROOT/qnx/vm}"
make -C "$ROOT/qnx" >/dev/null
BIN="$ROOT/qnx/build/x86_64"

for f in lifelined lifeline-classifierd lifeline-arbiterd lifeline-infotainmentd; do
  [ -x "$BIN/$f" ] || { echo "missing $BIN/$f: run make -C qnx" >&2; exit 1; }
done

mkdir -p "$WORK"
cd "$WORK"
if [ ! -d local/snippets ]; then
  mkqnximage --type=qemu --arch=x86_64 --noprompt --hostname=lifeline --build >/dev/null
fi

cat > local/snippets/system_files.custom <<EOF
# Lifeline processes
[perms=0755] bin/lifelined=$BIN/lifelined
[perms=0755] bin/lifeline-classifierd=$BIN/lifeline-classifierd
[perms=0755] bin/lifeline-arbiterd=$BIN/lifeline-arbiterd
[perms=0755] bin/lifeline-infotainmentd=$BIN/lifeline-infotainmentd
EOF

cat > local/snippets/post_start.custom <<'EOF'
# Lifeline: supervisor starts the arbiter and the infotainment stand-in; reports go to the QEMU host.
echo "---> Starting Lifeline"
lifelined 10.0.2.2 /system/bin &
EOF

mkqnximage --type=qemu --arch=x86_64 --noprompt --hostname=lifeline --build >/dev/null
echo "image ready in $WORK/output"
