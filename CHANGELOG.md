# Changelog

FreeDive is a fork of [Open Skydive](https://github.com/Valen-Team/open-skydive) 0.4.0 (commit `cc2df15`). This file lists what FreeDive changes. For earlier history, see the Open Skydive repository.

## Unreleased

### Use any AI model, or none

- **A simpler first screen.** It asks one question, “How should FreeDive think?”, with three answers: **Cloud AI** (paste one key), **On this computer** (free and private) or **No AI** (offline commands). The Start button stays in view on small windows.
- **More services.** Cloud AI covers DeepSeek, OpenAI, Anthropic, Google Gemini, OpenRouter and any other OpenAI-compatible service. Gemini uses Google's OpenAI-compatible endpoint, and OpenRouter and Gemini need no address.
- **Find models.** One button lists the models your key or local server offers, so you pick a name instead of typing it. Errors say what went wrong in plain words: wrong key, no credit, service down, or no server running.
- **Where do I get a key?** Each service links to its own key page.
- **Ollama and LM Studio.** On this computer fills in the local address and the model to download, with a link to get the app.
- **No AI.** Starts built-in offline commands with **Click buttons by name (offline)** already on, and shows example commands to try.
- **Plainer labels.** For example **Control my computer**, **Built-in commands (offline)**, **Click buttons by name (offline)** and **Settings → Connect an AI model**.

### Let AI apps use FreeDive (MCP)

- **AI apps & agents panel** in Settings, also linked from the first screen. One click adds FreeDive to Claude Desktop, Cursor or Codex. Copy buttons cover Claude Code, VS Code and a JSON block for any other MCP app. Then you can ask your AI chat to use FreeDive, and you still approve each click.
- **No password in AI app settings.** The switch **Let AI apps use FreeDive** starts the bridge with a random token kept in `agent-bridge.json` (readable only by you). App configs only point at that file through `FREEDIVE_BRIDGE_FILE`, so turning the switch off cuts every app off. The bridge comes back on its own the next time FreeDive starts.
- **Safe edits.** FreeDive changes only its own `free-dive` entry, keeps a `.free-dive.bak` copy the first time, and leaves a file alone when it cannot read it safely.
- **Installed builds include the MCP server** and run it with FreeDive's own program, so no separate Node.js is needed.
- **New `freedive_status` tool** tells an agent whether FreeDive is open and whether screen control is on, so it can ask you to turn it on instead of failing.

## 0.5.0 · first FreeDive release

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

### Design apps on a Mac

These came up while recording FreeDive building a phone screen in the Figma desktop app by voice, with the macOS accessibility reader turned on (`FREEDIVE_ACCESSIBILITY=1`). It stays opt-in.

- **Electron apps share their controls.** Figma, Slack, VS Code and other Electron or Chromium apps give the macOS accessibility API only their window frame until a screen reader asks for more. The reader now asks once per app. The app builds its tree in the background, so the first lookup in it can still fall back to OCR.
- **A field named with its value.** Web apps often name a field after its label and its value, such as “Font size: 12 px”. “Click font size” now finds it, on macOS and on Linux.
- **A sidebar with no size is searched.** Figma reports its whole right sidebar as a wrapper with zero width and height. The reader skipped it as off screen; it now checks the controls inside one by one.
- **An open list wins over the field above it.** With Figma's font style list open, the current style shows twice: in the field and in the list. “Click bold” gave up as ambiguous; it now picks the list entry. The reader marks text drawn inside a combo box's own outline as its current value.
- **The check after hovering stays on the approved point.** Hovering a font in Figma's list previews it in the field, so the same name can appear twice. The tree check now only confirms that the approved point still has a control with that name under it, and never moves it.
- **Tool keys.** “Press F”, “press T” and “press shift A” pick tools in design apps. A single letter or digit and Shift+letter are now allowed keys, for the local parser and for vision models. The macOS fallback key table covers every letter and digit.
- **Spoken numbers.** Speech recognition writes numbers as words. “Click five hundred, seven hundred” now clicks that point, and “type forty” types 40. Other text keeps its words. When recognition drops the comma, a run is read as the fewest numbers it can be: “five hundred five hundred” is 500 and 500.
- **The Dock and Stage Manager no longer end control.** macOS reports a display change when the Dock or Stage Manager resizes the work area, and when color or refresh settings change. Each one ended desktop control halfway through a command. Now only a change to the display's size, scale or rotation does.
- **A locked screen ends control.** Locking the screen now ends desktop control and stops listening, as sleep already did.

### Demo

- New README video next to the Writer one: FreeDive builds a phone screen in the Figma desktop app on a Mac by voice, an Android Compact frame with auto layout, a bold title and a subtitle. `tools/demo-figma.mjs` records it on your own Mac, blurs the account picture, hides the desktop around Figma and checks the result in Figma's accessibility tree.
- `tools/demo/voice.sh` takes a lines file, and its takes cycle through three speeds.
- New README video: FreeDive types a heading, sets the Title style, adds two lines and saves `rooftop party.odt` in LibreOffice Writer, all by voice and offline. It replaces the Open Skydive demos, which are no longer in the README. The setup guide still walks through them.
- The README credits section is shorter: the Open Skydive contributor list is gone, and `NOTICE` keeps the license attribution.
- `tools/demo/` records it again in Docker: `voice.sh` makes the voice with Piper and the public-domain LJSpeech voice, and `record-writer.sh` records and checks the saved file.

### Runs on more computers

- Installers for six targets: Mac with Apple silicon and Intel, Windows on x64 and Arm, Linux on x64 and Arm64. Open Skydive 0.4.0 shipped three.
- Windows on Arm gets its own installer, which refuses to run on x64 PCs. The x64 installer still runs on Arm through emulation.
- Debian packages and portable archives for Linux Arm64, including Raspberry Pi 5.
- The Debian package starts on a bare Ubuntu 24.04. It asked for the old sound library name first, and apt picked a stand-in library that Electron cannot use. Checked in clean Ubuntu 24.04, Ubuntu 22.04 and Debian 12 containers.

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

### Known limit

- On Linux X11, typing goes through the clipboard, which also takes the primary selection. A text field with highlighted text, such as the suggested name in a GTK Save dialog, drops the highlight before the paste lands, so the text is added instead of replaced. Say “press backspace” first to clear the highlighted text. “Select all” does not help here, because the field drops that highlight too.
