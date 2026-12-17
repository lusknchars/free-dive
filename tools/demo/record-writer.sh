#!/usr/bin/env bash
# Record FreeDive driving LibreOffice Writer by voice, in Docker.
#
#   tools/demo/record-writer.sh <voice dir with 1.wav … 4.wav> [out dir]
#
# Makes freedive-writer.mp4 (with sound), freedive-writer.gif (silent
# preview) and freedive-writer.json (captions and a step log). The speech
# model is cached in ~/.cache/free-dive (set FREEDIVE_CACHE to change it).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
voice=$(cd "${1:?usage: record-writer.sh <voice dir> [out dir]}" && pwd)
out=${2:-$repo/out/writer}
cache=${FREEDIVE_CACHE:-$HOME/.cache/free-dive}
mkdir -p "$out" "$cache"
out=$(cd "$out" && pwd)
docker build -t freedive-demo "$here"
docker run --rm --init --shm-size=1g -e FREEDIVE_BENCH -e FREEDIVE_ACCESSIBILITY \
  -v "$repo:/repo:ro" -v "$voice:/voice:ro" -v "$out:/out" -v "$cache:/home/demo/.cache/free-dive" \
  freedive-demo bash -c '
    set -e
    mkdir -p ~/src
    tar -C /repo --exclude=./node_modules --exclude=./out --exclude=./.git -cf - . | tar -C ~/src -xf -
    cd ~/src
    npm ci --no-audit --no-fund
    npx install-electron
    [ -n "$(ls ~/.cache/free-dive 2>/dev/null)" ] || npm run voice:install
    source tools/demo/desktop.sh
    FREEDIVE_PRIVATE_XVFB=$DISPLAY FREEDIVE_TEST_NO_SANDBOX=1 node tools/demo-writer.mjs /voice /out'
