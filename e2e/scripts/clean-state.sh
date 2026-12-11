#!/usr/bin/env bash
# E2E のローカル D1 の置き場を空にして作り直す（DX-01）。想定外のフォルダを消さないよう、
# 消してよいのは e2e/ の下か、名前が e2e-state で始まるフォルダだけ（実際のパスに直してから確かめる）。
#   e2e/scripts/clean-state.sh <dir>
set -euo pipefail
dir="${1:?置き場のフォルダを渡す}"
e2e="$(cd "$(dirname "$0")/.." && pwd -P)"
real="$(realpath -m -- "$dir")"
name="$(basename -- "$real")"
case "$real/" in
  "$e2e"/?*/) ok=1 ;;
  *) [[ "$name" == e2e-state* && "$real" != "/" ]] && ok=1 || ok=0 ;;
esac
if [ "$ok" != 1 ]; then
  echo "E2E の置き場として消せない: $dir（e2e/ の下か、名前が e2e-state で始まるフォルダにする）" >&2
  exit 2
fi
rm -rf -- "$real"
mkdir -p -- "$real"
