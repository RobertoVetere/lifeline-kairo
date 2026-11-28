#!/usr/bin/env bash
# Installs headless Blender (the official `bpy` wheel) in an isolated Python 3.11 environment.
# Idempotent: does nothing if the environment is already there. Used by `fw forge` on first run.
set -euo pipefail
BLENDER_VERSION="${PRESEPE_BLENDER_VERSION:-5.0.1}"
VENV="${PRESEPE_FORGE_VENV:-$HOME/.cache/presepe/blender-$BLENDER_VERSION}"
PY="$VENV/bin/python"
if [ -x "$PY" ] && "$PY" -c "import bpy" >/dev/null 2>&1; then
  echo "$PY"
  exit 0
fi
if ! command -v uv >/dev/null 2>&1; then
  echo "forge: installing uv (Python environment manager)" >&2
  python3 -m pip install -q --user uv >&2 2>/dev/null || python3 -m pip install -q --break-system-packages uv >&2
  export PATH="$HOME/.local/bin:$PATH"
fi
echo "forge: creating Python 3.11 environment in $VENV (bpy $BLENDER_VERSION needs exactly 3.11)" >&2
uv venv -q --python 3.11 "$VENV" >&2
echo "forge: installing Blender $BLENDER_VERSION as a Python module (~370 MB, once)" >&2
uv pip install -q --python "$PY" "bpy==$BLENDER_VERSION" >&2
"$PY" -c "import bpy; print('forge: Blender', bpy.app.version_string, 'ready', file=__import__('sys').stderr)"
echo "$PY"
