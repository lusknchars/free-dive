#!/usr/bin/env bash
# Speak the demo lines with Piper and the open en_US-ljspeech-high voice
# (trained on LJSpeech, a public-domain dataset), in Docker.
#
#   tools/demo/voice.sh [out dir] [takes per line] [lines file]
#
# The lines file defaults to tools/demo/lines.txt (the Writer demo); the Figma
# demo uses tools/demo/figma-lines.txt. Writes <out>/takes/l<line>v<take>.wav.
# Piper adds a little randomness, so each take sounds slightly different, and
# takes cycle through normal speed, 10% slower and 20% slower. Check what the
# speech model hears with `node tools/benchmark-speech.mjs <wav>…`, then copy
# the takes you like to <out>/1.wav, 2.wav and so on.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$(pwd)/voice}
takes=${2:-4}
lines=${3:-$here/lines.txt}
lines=$(cd "$(dirname "$lines")" && pwd)/$(basename "$lines")
mkdir -p "$out/takes" "$out/piper"
out=$(cd "$out" && pwd)
base=https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/ljspeech/high
fetch() {
  [ -f "$out/piper/$1" ] || curl -fsSL "$base/$1" -o "$out/piper/$1"
  echo "$2  $out/piper/$1" | shasum -a 256 -c - >/dev/null
}
fetch en_US-ljspeech-high.onnx 5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a
fetch en_US-ljspeech-high.onnx.json 7e1f4634af596d83cca997fb7a931ba80b70f8a316a2655ee69c55365e0ace14
docker run --rm -v "$lines:/lines.txt:ro" -v "$out:/out" -e TAKES="$takes" python:3.12-slim sh -c '
  set -e
  pip install -q --root-user-action=ignore piper-tts==1.3.0
  n=0
  while IFS= read -r line; do
    n=$((n + 1))
    for v in $(seq "$TAKES"); do
      speed=$(echo 1.0 1.1 1.2 | cut -d" " -f$(((v - 1) % 3 + 1)))
      echo "$line" | piper -m /out/piper/en_US-ljspeech-high.onnx --length-scale "$speed" -f "/out/takes/l${n}v${v}.wav" >/dev/null 2>&1
    done
  done < /lines.txt
  ls /out/takes'
