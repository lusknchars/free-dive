# Record the demos

These scripts record FreeDive at work: it writes and saves a document in LibreOffice Writer, and it builds a phone screen in the Figma desktop app on a Mac. The Writer demo records on a private Linux desktop inside Docker. The [Figma demo](#figma) needs a real Mac.

## The Writer demo

This one runs on a private Linux desktop inside Docker. It does not touch your own desktop, microphone or Documents folder.

You need Docker and about 3 GB of free disk space: the recording image is about 2 GB. No API key is used.

### 1. Make the voice

```sh
tools/demo/voice.sh voice 4 tools/demo/hands-free-lines.txt
```

This speaks each line of [`hands-free-lines.txt`](hands-free-lines.txt) four times with [Piper](https://github.com/rhasspy/piper) 1.3.0 and the `en_US-ljspeech-high` voice, and writes `voice/takes/l<line>v<take>.wav`. The voice was trained on the [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/), which is in the public domain. The script downloads the voice from Hugging Face and checks its SHA-256 hash.

Copy one take per line to `voice/1.wav` … `voice/4.wav`:

```sh
for i in 1 2 3 4; do cp voice/takes/l${i}v1.wav voice/$i.wav; done
```

### 2. Record

```sh
tools/demo/record-writer.sh voice out/writer
```

This builds the image from [`Dockerfile`](Dockerfile) (Ubuntu 24.04, LibreOffice Writer, Tesseract, Xvfb, PulseAudio and Node.js), copies the repository into the container and installs it. The first run downloads the 134 MB speech pack into `~/.cache/free-dive`, or the folder in `FREEDIVE_CACHE`. Then [`desktop.sh`](desktop.sh) starts the private desktop and [`demo-writer.mjs`](../demo-writer.mjs) turns on **Hands-free** in the pill's card. From there on only the voice works FreeDive.

It writes three files to `out/writer`:

- `freedive-writer.mp4`, the video with sound and captions
- `freedive-writer.gif`, a silent preview for the README
- `freedive-writer.json`, the captions and a log of what was said, heard and done

The script fails unless the saved `rooftop party.odt` contains all three lines and the heading in the Title style.

<a id="speed-check"></a>

### Speed check

```sh
tools/demo/voice.sh voice-bench 4
for i in 1 2 3 4; do cp voice-bench/takes/l${i}v1.wav voice-bench/$i.wav; done
FREEDIVE_BENCH=1 tools/demo/record-writer.sh voice-bench out/bench
FREEDIVE_BENCH=1 FREEDIVE_ACCESSIBILITY=0 tools/demo/record-writer.sh voice-bench out/bench-ocr
```

With `FREEDIVE_BENCH=1` nothing is recorded and **Hands-free** stays off. So the lines in [`lines.txt`](lines.txt) come without the name “FreeDive”, and FreeDive asks before each step. **Allow** is pressed as soon as a question appears, and `freedive-writer.bench.json` lists, for each command, the time from the end of the audio to the first question, the time of each step from the yes to the next question, and FreeDive's own stage timings. A misheard word is logged instead of failing the run, since the times stay valid. The last line turns the accessibility tree off to compare with OCR only. `desktop.sh` starts a D-Bus session so the tree is available inside the container.

### What is real and what is staged

**Real.** FreeDive starts as the pill, as it does for everybody. Each WAV plays into a virtual microphone. FreeDive hears it with the same offline speech model as the app, plans the steps with its local command parser, finds **Styles** and **Title** in Writer's accessibility tree (local OCR when the tree has no single match), and clicks and types with real X11 input. None of these steps is risky, so it asks nothing on the way.

**Staged.** The voice is synthetic, and the script turns on **Hands-free** with one click before it records. Writer's help tips are off, so none stays open under the resting pointer. The desktop is a fixed 1440 × 900 screen, and two small GTK style settings in `desktop.sh` give menu labels more room so OCR reads each one as its own word.

### If a run fails

- **A word is misheard.** Look at the `heard` lines in the log. Speech recognition can mishear a synthetic take, so try another take of that line. Piper adds a little randomness, so each take sounds slightly different, and takes cycle through normal speed, 10% slower and 20% slower. `node tools/benchmark-speech.mjs <wav>…` shows what the speech model hears without recording.
- **“FreeDive did not go on”.** FreeDive asked something or stopped. The rest of that line says what the pill showed, and `failed.png` shows the screen.

<a id="figma"></a>

## The Figma demo

[`demo-figma.mjs`](../demo-figma.mjs) records FreeDive building a phone screen in the Figma desktop app: an Android Compact frame with vertical auto layout, the title “weekend hikes” in Bold 40 and the subtitle “three trails near you” in Regular 20. Figma's desktop app has no Linux version, so this one runs on your own Mac and takes over the main display for about two minutes. Leave the mouse and keyboard alone while it runs.

### Before you start

- **Figma.** Open the Figma desktop app, signed in, with an empty draft named **FreeDive demo** in the front tab and the layers on the left. The script checks the window title and then clears that canvas, so use a draft with nothing in it. Set `FREEDIVE_FIGMA_FILE` to use another name.
- **Permissions.** Give the app that runs the script (Terminal, for example) **Accessibility** and **Screen Recording** in System Settings › Privacy & Security.
- **Tools.** Install `ffmpeg` with Homebrew for the screen capture. The captions are burned in by the `freedive-demo` Docker image, which `record-writer.sh` builds.
- **Privacy.** The video shows the whole work area of the main display, without the menu bar and the Dock. Close private windows first. The script lays a plain backdrop over the desktop, blurs the Figma account picture and covers the margins around Figma in the video, because macOS draws desktop widgets above any app's backdrop.
- **Stay unlocked.** A locked screen ends desktop control, and the script then fails. Keep the Mac awake, for example with `caffeinate` as below.

### Make the voice and record

```sh
tools/demo/voice.sh voice-figma 3 tools/demo/figma-lines.txt
for i in 1 2 3 4 5; do cp voice-figma/takes/l${i}v1.wav voice-figma/$i.wav; done
caffeinate -d -u -t 600 &
node tools/demo-figma.mjs voice-figma out/figma
```

The five lines are in [`figma-lines.txt`](figma-lines.txt). Check each take with `node tools/benchmark-speech.mjs voice-figma/<n>.wav` first: numbers and short words such as “bold” are easy to mishear, and another take or speed often fixes it.

It writes `freedive-figma.mp4`, `freedive-figma.gif` and `freedive-figma.json` to `out/figma`. After the recording, the script selects each layer in Figma and fails unless the frame keeps the 412 × 917 shape with auto layout, and both texts sit inside it, title on top, with the right font style and size.

### What is real and what is staged

**Real.** FreeDive hears each line with its offline speech model, plans the steps with the local command parser, finds the named controls in Figma's macOS accessibility tree (`FREEDIVE_ACCESSIBILITY=1`, set by the script), and presses keys, clicks and pastes with real macOS input.

**Staged.** The voice is synthetic and plays straight into FreeDive's microphone input instead of through a speaker, with its pauses inside a line shortened. The script clicks **Approve** on each review, moves the Figma window under the FreeDive bar and clears the canvas first. Text in Figma takes the last style used, so the title starts in whatever style the previous run ended with; the font style step sets it either way.

### If a run fails

- **“FreeDive stopped listening”.** Someone moved the mouse, touched the trackpad or pressed a key. FreeDive hands control back to the person at the Mac and turns the microphone off, as it should. Start again and leave the Mac alone until the script ends.
- **“Can't get window 1 of process Figma”.** The screen is locked, or Figma is on another Space. Unlock the Mac and bring the draft to the front.
- **A command lands on the practice canvas.** Desktop control ended halfway. The log ends with the `display changes` FreeDive saw; a locked screen or a changed display resolution ends control on purpose.
- **A layer check fails.** Look at the canvas: an empty text layer left over from an earlier try can take the click. The script presses Esc twice before it starts, which removes empty text layers.
