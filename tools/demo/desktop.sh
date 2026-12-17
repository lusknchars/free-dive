#!/bin/bash
# Source this inside the demo container. It starts a private X11 desktop
# (1440 × 900, so OCR reads the screen without scaling) and a virtual
# microphone: a PulseAudio null sink called "voice" whose monitor is the
# default input. Play a WAV into it with: paplay --device=voice file.wav
set -e
# Roomier menu bar items, and no empty radio/check columns in menus, so OCR
# reads each label as its own word.
mkdir -p ~/.config/gtk-3.0
cat > ~/.config/gtk-3.0/gtk.css <<'CSS'
menubar > menuitem { padding-left: 12px; padding-right: 12px; }
menu menuitem radio, menu menuitem check { opacity: 0; min-width: 0; min-height: 0; margin: 0; -gtk-icon-source: none; border: none; background: none; box-shadow: none; }
CSS
printf '[Settings]\ngtk-font-name=Noto Sans 11\n' > ~/.config/gtk-3.0/settings.ini
export XDG_RUNTIME_DIR=/tmp/run-demo
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
Xvfb :7 -screen 0 1440x900x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
for i in $(seq 50); do [ -e /tmp/.X11-unix/X7 ] && break; sleep 0.1; done
export DISPLAY=:7
# A session bus, so apps publish their accessibility tree (AT-SPI). FreeDive
# finds named controls there first and falls back to OCR.
eval "$(dbus-launch --sh-syntax)"
xcompmgr -n >/dev/null 2>&1 &
openbox >/tmp/openbox.log 2>&1 &
pulseaudio -D --exit-idle-time=-1 --disallow-exit >/tmp/pulse.log 2>&1 || true
for i in $(seq 50); do pactl info >/dev/null 2>&1 && break; sleep 0.1; done
pactl load-module module-null-sink sink_name=voice sink_properties=device.description=Voice >/dev/null
pactl set-default-sink voice
# Chromium skips monitor sources, so expose the sink as a normal microphone.
pactl load-module module-remap-source master=voice.monitor source_name=mic source_properties=device.description=Microphone >/dev/null
pactl set-default-source mic
set +e
