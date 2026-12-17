# Record the LibreOffice Writer demo

The video at the top of the [README](../../README.md) shows FreeDive writing and saving a document in LibreOffice Writer by voice. These scripts record it again on a private Linux desktop inside Docker. They do not touch your own desktop, microphone or Documents folder.

You need Docker and about 3 GB of free disk space: the recording image is about 2 GB. No API key is used.

## 1. Make the voice

```sh
tools/demo/voice.sh voice 4
```

This speaks each line of [`lines.txt`](lines.txt) four times with [Piper](https://github.com/rhasspy/piper) 1.3.0 and the `en_US-ljspeech-high` voice, and writes `voice/takes/l<line>v<take>.wav`. The voice was trained on the [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/), which is in the public domain. The script downloads the voice from Hugging Face and checks its SHA-256 hash.

Copy one take per line to `voice/1.wav` … `voice/4.wav`:

```sh
for i in 1 2 3 4; do cp voice/takes/l${i}v1.wav voice/$i.wav; done
```

## 2. Record

```sh
tools/demo/record-writer.sh voice out/writer
```

This builds the image from [`Dockerfile`](Dockerfile) (Ubuntu 24.04, LibreOffice Writer, Tesseract, Xvfb, PulseAudio and Node.js), copies the repository into the container and installs it. The first run downloads the 134 MB speech pack into `~/.cache/free-dive`, or the folder in `FREEDIVE_CACHE`. Then [`desktop.sh`](desktop.sh) starts the private desktop and [`demo-writer.mjs`](../demo-writer.mjs) runs the four commands.

It writes three files to `out/writer`:

- `freedive-writer.mp4`, the video with sound and captions
- `freedive-writer.gif`, a silent preview for the README
- `freedive-writer.json`, the captions and a log of what was said, heard, reviewed and done

The script fails unless the saved `rooftop party.odt` contains all three lines and the heading in the Title style.

<a id="speed-check"></a>

## Speed check

```sh
FREEDIVE_BENCH=1 tools/demo/record-writer.sh voice out/bench
FREEDIVE_BENCH=1 FREEDIVE_ACCESSIBILITY=0 tools/demo/record-writer.sh voice out/bench-ocr
```

With `FREEDIVE_BENCH=1` nothing is recorded. Approve is pressed as soon as a review appears, and `freedive-writer.bench.json` lists, for each command, the time from the end of the audio to the first review, the time of each step from approval to the next review, and FreeDive's own stage timings. A misheard word is logged instead of failing the run, since the times stay valid. The second line turns the accessibility tree off to compare with OCR only. `desktop.sh` starts a D-Bus session so the tree is available inside the container.

## What is real and what is staged

**Real.** Each WAV plays into a virtual microphone. FreeDive hears it with the same offline speech model as the app, plans the steps with its local command parser, finds **Styles** and **Title** in Writer's accessibility tree (local OCR when the tree has no single match), and clicks and types with real X11 input.

**Staged.** The voice is synthetic, and the script clicks **Approve** on each review. The desktop is a fixed 1440 × 900 screen, and two small GTK style settings in `desktop.sh` give menu labels more room so OCR reads each one as its own word.

## If a run fails

- **A word is misheard.** Look at the `heard` lines in the log. Speech recognition can mishear a synthetic take, so try another take of that line. Piper adds a little randomness, so each take sounds slightly different. Odd takes use normal speed and even takes are 10% slower.
- **The file is saved as “Untitled 1rooftop party”.** Keep “press backspace” in line 4. Typing goes through the clipboard, and on X11 that also clears a highlighted file name before the paste lands.
