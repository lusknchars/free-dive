# Changelog

FreeDive is a fork of [Open Skydive](https://github.com/Valen-Team/open-skydive) 0.4.0 (commit `cc2df15`). This file lists what FreeDive changes. For earlier history, see the Open Skydive repository.

## Unreleased

### Faster steps after you speak

Measured on the Writer demo below, with the same voice recordings: the four commands take 5.4 s of work after approval instead of 7.3 s. Speech recognition time is not counted and did not change. See [performance](docs/performance.md#named-controls-and-step-gaps).

- **Named buttons and menus come from the accessibility tree.** “Click styles” used to need a screenshot and an OCR pass of about 300 to 400 ms. On Linux FreeDive now asks the desktop's accessibility service (AT-SPI) for a visible control with that exact name, which takes about 160 ms. It runs in its own helper process with a 600 ms limit. OCR still decides when the tree has no single match, is slow, or is missing. The check after hovering uses the same source as the first look.
- **The tree's point is where you would click.** On a wide menu row the point sits near the words, like OCR, and never under FreeDive's own control bar. A zero-height copy of a menu bar that LibreOffice keeps for itself is ignored.
- **No fixed pause after keys that stay in the window.** Backspace, Delete, arrows, Tab, Home, End, Page Up/Down, select all and copy no longer wait half a second for focus to settle. Backspace to the next step went from 646 ms to 48 ms.
- **Shorter wait once a dialog has taken focus.** After a shortcut such as Ctrl+S, FreeDive waits 250 ms of quiet once focus has moved, instead of 500 ms. Ctrl+S to the next step went from 815 ms to 495 ms.
- **Shorter pointer glide.** At normal speed the visible pointer move is capped at 600 ms instead of 1.4 s. Slow mode keeps the old cap.
- **macOS reader, opt-in.** The same lookup through the macOS accessibility API (AX) is included but off by default until it has been checked against real Mac apps. Set `FREEDIVE_ACCESSIBILITY=1` to try it. Windows keeps using OCR.
- `FREEDIVE_BENCH=1` runs the Writer demo without recording and writes per-step times to `freedive-writer.bench.json`. `FREEDIVE_TIMINGS=1` now also logs `locateTree` and `locateOcr`.

### New look

- New app icon and wordmark: a frosted-glass parachute on a sky-blue tile. The README opens with a banner. The wordmark uses Inter (SIL Open Font License), credited in `NOTICE`.
- The README banner is animated: the parachute drops in and sways, a sheen crosses the glass and the name slides in. It is a 25 KB SVG; it asks browsers to keep it still for people who turn on reduced motion, and tools that ignore animation show the static banner. `node tools/animate-logo.mjs --video <dir>` rebuilds it and renders an MP4 and a GIF.

### Voice control of everyday apps

These came up while recording FreeDive writing and saving a document in LibreOffice Writer by voice.

- **Menu items under the pointer are found again.** Before each OCR click, FreeDive hovers the target and reads the screen again. A hovered menu item changes colors, so Tesseract could no longer read it and the click was cancelled. FreeDive now re-reads that small spot, enlarged three times and in grayscale, and only accepts the same label in the same place.
- **Typing goes into the dialog a shortcut opened.** In “press control S, then type rooftop party, then press enter”, the typing step was planned for the document window, so it was refused once the Save dialog took focus. In local mode FreeDive now waits up to two seconds for focus to settle after a shortcut when more steps follow.
- **A pause inside a shortcut no longer splits it.** Speech recognition can cut “press control … S” into two sentences, and “press control” then failed as an unsupported shortcut. FreeDive now treats a command ending in a bare modifier as unfinished and joins it with the next sentence. Sentences ending in “click” or “then” were already joined, but only when a model was preparing a plan, so it did not work in local mode without an API key. Now it does.

### Demo

- New README video: FreeDive types a heading, sets the Title style, adds two lines and saves `rooftop party.odt` in LibreOffice Writer, all by voice and offline. It replaces the Open Skydive demos, which are no longer in the README. The setup guide still walks through them.
- The README credits section is shorter: the Open Skydive contributor list is gone, and `NOTICE` keeps the license attribution.
- `tools/demo/` records it again in Docker: `voice.sh` makes the voice with Piper and the public-domain LJSpeech voice, and `record-writer.sh` records and checks the saved file.

### Known limit

- On Linux X11, typing goes through the clipboard, which also takes the primary selection. A text field with highlighted text, such as the suggested name in a GTK Save dialog, drops the highlight before the paste lands, so the text is added instead of replaced. Say “press backspace” first to clear the highlighted text. “Select all” does not help here, because the field drops that highlight too.

## 0.5.0 · first FreeDive release

### Runs on more computers

- Installers for six targets: Mac with Apple silicon and Intel, Windows on x64 and Arm, Linux on x64 and Arm64. Open Skydive 0.4.0 shipped three.
- Windows on Arm gets its own installer, which refuses to run on x64 PCs. The x64 installer still runs on Arm through emulation.
- Debian packages and portable archives for Linux Arm64, including Raspberry Pi 5.

### Simpler builds

- `npm run package:installer -- <target>` now builds any target on a supported machine in one step.
- The pinned Electron build is downloaded automatically and checked against Electron's published checksums.
- For cross builds, `tools/fetch-native.mjs` fetches the target's native modules (Koffi and Sherpa ONNX) and checks each against the integrity hash in `package-lock.json`.
- The packaged runtime smoke test runs only when the build machine matches the target, and says so when skipped.

### Releases and testing

- New release workflow: pushing a `v*` tag builds all six targets on GitHub Actions, writes `SHA256SUMS.txt` and opens a draft release for review.
- Continuous integration now also runs the test suite on macOS and on Linux Arm64.

### Settings

- **Choose your own shortcuts.** Control+Space and Alt+Space clash with some input methods and with the Windows window menu. Set `FREEDIVE_SHORTCUT` and `FREEDIVE_VOICE_SHORTCUT` to other keys, a list of keys, or `off`. A mistyped key is skipped instead of stopping the app.
- **A settings file for installed apps.** Installed apps had nowhere to keep `FREEDIVE_` settings, and a Mac app opened from the Dock does not see shell variables. FreeDive now also reads them from `settings.env` in its user folder.
- The **System & permission check** shows the active shortcuts and where the settings file lives.
- Clearer guidance for Linux on Wayland, including how to check your session and switch to X11.

### Fixes

- **Mac shortcuts follow your keyboard layout.** They used fixed US key positions, so on a French AZERTY keyboard Command+A pressed Command+Q and quit the app, and on German QWERTZ Command+Z pressed Command+Y. A letter your layout cannot type is now refused instead of guessed.
- **Screenshots work with several monitors on Linux.** X11 offers one picture of the whole desktop, which used to fail every time. FreeDive now cuts out the primary display after checking the picture covers every monitor.
- **Local OCR finds Tesseract when the app is opened from the Dock or Start menu.** It also looks in Homebrew, MacPorts and `Program Files\Tesseract-OCR`, and `FREEDIVE_TESSERACT` can name the program directly.
- **Every desktop error has English text.** 47 messages, such as screen recording, keyboard focus and microphone errors, appeared in Chinese in the English interface. A new test keeps the list complete.
- **Windows installers build outside a login shell.** NSIS crashed without a UTF-8 locale.

### Name and identity

- Renamed to FreeDive with a new icon. Bundle id `io.github.lusknchars.free-dive`, Debian package `free-dive`, MCP command `free-dive-mcp`.
- Settings use the `FREEDIVE_` prefix. Old `SKYDIVE_*` names in `.env` files and launchers are still read; a `FREEDIVE_*` value wins when both are set.
- An Open Skydive speech pack in `~/.cache/open-skydive` is reused instead of downloaded again.
- MCP tools are renamed from `skydive_*` to `freedive_*` (`freedive_observe`, `freedive_locate`, `freedive_decide`, `freedive_act`, `freedive_annotate`, `freedive_stop`).
- Added `NOTICE` with attribution to Open Skydive. Every package includes it.
