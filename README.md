<p align="center">
  <img src="docs/media/banner-animated.svg" width="820" alt="FreeDive">
</p>

<p align="center">
  <a href="https://github.com/lusknchars/free-dive/releases"><img src="https://img.shields.io/github/v/release/lusknchars/free-dive?include_prereleases&amp;style=flat&amp;color=ff6b4a&amp;labelColor=1E232C" alt="Latest release"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-c2407a?style=flat&amp;labelColor=1E232C" alt="macOS, Windows and Linux"></a>
  <a href="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml"><img src="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="Apache 2.0"></a>
</p>

<p align="center"><b>Control your desktop as you speak.</b><br>Speak in English or Mandarin, or type a request. Speech recognition runs on your computer and you approve each click.</p>

<p align="center"><b>English</b> · <a href="README.zh-CN.md">简体中文</a>　<a href="#first-run">Start here</a> · <a href="#download">Download</a> · <a href="#build">Run from source</a> · <a href="docs/getting-started.md">Setup guide</a> · <a href="#mcp">MCP</a></p>

> **FreeDive ships installers for every common desktop:** Intel and Apple silicon Macs, Windows on x64 and Arm, and Linux on x64 and Arm64. [See what's new](#whats-different).

<a id="workflows"></a>
<p align="center">
  <a href="docs/media/freedive-writer.mp4?raw=true"><img src="docs/media/freedive-writer.gif" width="720" alt="FreeDive writes a party invite in LibreOffice Writer by voice, styles the title and saves the file"></a>
  <br><strong>Write, style and save a document in LibreOffice Writer, by voice</strong>
  <br><a href="docs/media/freedive-writer.mp4?raw=true"><b>▶ Watch with sound · 55 s</b></a>
  <br><sub>One continuous run on Linux X11 at original speed · Synthetic open voice · A script clicks Approve</sub>
</p>

<p align="center">
  <a href="docs/media/freedive-figma.mp4?raw=true"><img src="docs/media/freedive-figma.gif" width="720" alt="FreeDive builds a phone screen in the Figma desktop app by voice: an Android frame with auto layout, a bold title and a subtitle"></a>
  <br><strong>Build a phone screen in the Figma desktop app on a Mac, by voice</strong>
  <br><a href="docs/media/freedive-figma.mp4?raw=true"><b>▶ Watch with sound · 90 s</b></a>
  <br><sub>One continuous run on macOS at original speed · Synthetic open voice · A script clicks Approve</sub>
</p>

## Use the apps you already have

FreeDive works in ordinary desktop apps. It does not need a special canvas or plugin. In the video it writes a party invite in LibreOffice Writer, the free Word-compatible word processor:

| You say | FreeDive does |
| --- | --- |
| “Type Friday rooftop party, then click styles, then click title.” | Types the heading, opens the **Styles** menu and picks **Title**. |
| “Press enter, then type June twentieth at seven, on the roof deck.” | Starts a new line and types the date. |
| “Press enter, then type bring a snack and a friend.” | Adds the last line. |
| “Press control S, then press backspace, then type rooftop party, then press enter.” | Opens **Save**, clears the suggested name, names the file and saves it. |

**What is real:** the offline speech model hears each sentence through a microphone, the local command parser turns it into steps, local OCR (reading text from the screen) finds **Styles** and **Title**, and real keyboard and mouse input does the work. The recorder then opened the saved `rooftop party.odt` and checked the title style and all three lines. **What is staged:** the voice is synthetic (the open [Piper](https://github.com/rhasspy/piper) voice trained on the public-domain [LJSpeech](https://keithito.com/LJ-Speech-Dataset/) recordings), a script clicks **Approve** on each review, and the recording desktop gives menu labels a little more room so OCR reads each one. We recorded a few runs and kept a clean one. No API key was used: speech and OCR ran on the computer. [Record it yourself](tools/demo/README.md)

**In Figma on a Mac** it builds a phone screen in the Figma desktop app. FreeDive points at the screen in thousandths, so “click five hundred, seven hundred” means halfway across and 70% of the way down.

| You say | FreeDive does |
| --- | --- |
| “Press F, then click Android compact, then click vertical.” | Picks the Frame tool, adds a 412 × 917 Android Compact frame and turns on vertical auto layout. |
| “Press T, then click five hundred five hundred, then type weekend hikes, then press escape.” | Picks the Text tool, clicks inside the frame and types the title. Auto layout puts it at the top. |
| “Click font style, then click bold, then click font size, then type forty, then press enter, then press escape.” | Sets the title to Bold, 40 px. |
| “Press T, then click five hundred, seven hundred, then type three trails near you, then press escape.” | Adds the subtitle under the title. |
| “Click font style, then click regular, then click font size, then type twenty, then press enter, then press escape.” | Sets the subtitle to Regular, 20 px. |

**What is real:** the offline speech model hears each sentence, the local command parser plans the steps, the macOS accessibility tree (the list of controls an app shares with screen readers) finds **Android Compact**, **Vertical**, **Font style**, **Bold** and **Font size**, and real macOS keys, clicks and pastes do the work. After the recording, the recorder selected each layer and read from Figma itself that the frame is 412 × 917 with auto layout and that both texts sit inside it with the right style and size. **What is staged:** the same synthetic voice plays straight into FreeDive's microphone input with its pauses shortened, a script clicks **Approve**, and it places the Figma window and clears the canvas before it starts. In the video the account picture is blurred and a plain backdrop hides the desktop around Figma. No API key was used. [Record it yourself](tools/demo/README.md#figma)

<a id="whats-different"></a>

## What's different from Open Skydive

| | Open Skydive 0.4.0 | FreeDive 0.5.0 |
| --- | --- | --- |
| Mac · Apple silicon installer | ✓ | ✓ |
| Mac · Intel installer | — | ✓ |
| Windows · x64 installer | ✓ | ✓ |
| Windows · Arm installer | — | ✓ |
| Linux · x64 (Debian package and portable) | ✓ | ✓ |
| Linux · Arm64 (Debian package and portable) | — | ✓ |
| Build any installer with one command | — | ✓ |
| Automatic release builds for all six targets | — | ✓ |
| Tests run on Linux x64, Linux Arm64 and macOS | — | ✓ |

- **Smoother voice control of everyday apps.** Found while recording the Writer demo:
  - **Menu items under the pointer.** Hovering a menu item changes its colors, and the OCR check before the click could no longer read it. FreeDive now re-reads that one spot, enlarged and in grayscale.
  - **Shortcuts that open a window.** In “press control S, then type rooftop party”, the typing was refused because the Save dialog took focus. FreeDive now waits for focus to settle after a shortcut and types into the new dialog.
  - **A pause in the middle of a shortcut.** Speech recognition can cut “press control … S” into two sentences, which ran “press control” alone. FreeDive now joins them, also in local mode without an API key.
- **Design apps on a Mac.** Found while recording the Figma demo, with the macOS accessibility reader turned on (`FREEDIVE_ACCESSIBILITY=1`):
  - **Figma's controls by name.** Figma, like other Electron apps, shares only its window frame with the accessibility API until a screen reader asks for more. FreeDive now asks, and “click font size” also finds a field that Figma names “Font size: 12 px”.
  - **Tool keys and spoken numbers.** “Press F” and “press T” pick tools. Speech recognition writes numbers as words, so “click five hundred, seven hundred” and “type forty” now become digits.
  - **An open list beats the field above it.** With the font style list open, “click bold” picks the list entry, not the current value shown in the field.
  - **Control keeps running when the Dock or Stage Manager moves.** Only a change to the screen's size, scale or rotation ends it now, or locking the screen.
- **Use any AI model, or none.** The first screen asks one question: **Cloud AI** (paste one key for DeepSeek, OpenAI, Anthropic, Gemini, OpenRouter or another compatible service), **On this computer** (Ollama or LM Studio, free and private) or **No AI** (built-in offline commands). **Find models** lists the models your key or local server offers, and **Where do I get a key?** opens the right page.
- **Let your AI apps use FreeDive.** Under **Settings → AI apps & agents (MCP)**, one click adds FreeDive to Claude Desktop, Cursor or Codex, and copy buttons cover Claude Code, VS Code and any other MCP app. The setup holds no password, and one switch cuts every app off. Then ask your AI chat to use FreeDive, and you still approve each click. [MCP guide](docs/mcp.md)
- **Your Open Skydive setup keeps working.** Old `SKYDIVE_*` settings in `.env` or launchers are still read, and an already downloaded speech pack is reused instead of fetched again.
- **MCP tool names changed** from `skydive_*` to `freedive_*`. Update any agent prompts that name the tools. [MCP guide](docs/mcp.md)
- **New name and icon.** Full list in the [changelog](CHANGELOG.md).

<a id="first-run"></a>

## First task · write a note in Writer

You need the [desktop app](#download), the free [LibreOffice](https://www.libreoffice.org/download/), [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html) with English data for OCR, and English menus. No API key is needed. This works best on Linux with X11; on macOS and Windows desktop control is still experimental.

1. Open FreeDive and choose **Download · 134 MB** to get the offline speech pack.
2. Open the practice canvas and choose **Control my computer**. Choose **Built-in commands (offline)**, enable **Click buttons by name (offline)**, turn off **Guide only** and click **Enable desktop**.
3. Open a new Writer document and click inside the page. Click the microphone in the FreeDive bar.
4. Say the four sentences from the [table above](#workflows), one at a time. Check each step and click **Approve**. On a Mac, “control S” presses Command+S.
5. Look for **Friday rooftop party** in the Title style and `rooftop party.odt` in your Documents folder.

Keystrokes go to the focused window, so keep Writer in front. Move the mouse to pause, or press **Esc** to stop.

**No install?** The [online canvas](https://lusknchars.github.io/free-dive/free-dive.html) runs in any browser with no account, key or speech pack. Choose **♫ Moon Beat → Poster** and enter `Make the poster butter yellow, move the date to August 24, and put the sticker on the record`.

<a id="download"></a>

## Download

Get the file for your computer from the [Releases page](https://github.com/lusknchars/free-dive/releases). Each release also has `SHA256SUMS.txt` so you can check the download is intact.

| Your computer | File | Notes |
| --- | --- | --- |
| Mac · Apple silicon (M1 and newer) | `FreeDive-<version>-mac-arm64.dmg` or `.pkg` | Ad hoc signature, not notarized by Apple. First launch: **right-click → Open**. |
| Mac · Intel | `FreeDive-<version>-mac-x64.dmg` or `.pkg` | Same as above. |
| Windows · x64 | `FreeDive-<version>-windows-x64.exe` | Installs for the current user. Unsigned, so SmartScreen may ask you to confirm. |
| Windows · Arm | `FreeDive-<version>-windows-arm64.exe` | Native build for Snapdragon and other Arm PCs. |
| Linux · x64 | `free-dive_<version>_amd64.deb` or `free-dive-linux-x64.tar.gz` | Debian and Ubuntu package, or portable archive for other distributions. |
| Linux · Arm64 | `free-dive_<version>_arm64.deb` or `free-dive-linux-arm64.tar.gz` | Same, for Raspberry Pi 5 and Arm laptops. |

Desktop control needs X11 on Linux. On Wayland, use the practice canvas or [switch to an X11 session](docs/packaging.md#linux-on-wayland). Shortcuts, OCR language and other options go in an optional [settings file](docs/packaging.md#settings-file). Control on macOS and Windows is still experimental, so start in **Guide only**. [Installation, checksums and what we tested](docs/packaging.md)

<a id="local"></a>

### After installation, control your browser without a key

1. Download the [field guide](docs/field-guide.html?raw=true) and open it in a browser. On the desktop canvas choose **Control my computer → Select area** and drag around the page.
2. Choose **Built-in commands (offline)**, turn off **Guide only** and click **Enable desktop**.
3. Click the page to focus it. Enter `find then type "Sunset Ridge"` in the floating bar, press Enter and approve each step. Look for the departure time **17:40**.

<a id="build"></a>

## Run from source

Use a computer with a graphical desktop, [Node.js](https://nodejs.org) 22.12 or newer and npm.

```sh
git clone https://github.com/lusknchars/free-dive.git
cd free-dive
npm ci
npx install-electron
npm start
```

**To record the Writer demo**, run `tools/demo/voice.sh` and `tools/demo/record-writer.sh` with Docker. The Figma demo runs on a Mac with `tools/demo-figma.mjs`. [Recording guide](tools/demo/README.md)

**To use a vision model**

1. **Choose a model.** On the first screen choose **Cloud AI** and paste a key, or **On this computer** for Ollama or LM Studio. Start with **Single**. By default, **Dual** also shares workspace screenshots and transcripts with Valen to check intent, click targets and results.
2. **Choose what to share.** Close private windows first. **Allow screenshots and desktop control** shares the entire primary display. To share less, configure your connection under **Settings → Connect an AI model** first, then select an area.
3. **Give a command.** Type directly, or download the 134 MB speech pack and click the microphone. Focus the target window. Try `Circle the search box` first.

**Pause or exit.** Review the target before each click. Keystrokes go to the focused window. Move the pointer to pause. Press **Esc** once to interrupt, or twice within a second to exit desktop control.

<a id="privacy"></a>

**Data and costs.** Vision providers receive screenshots, instructions, transcript fragments and recent actions. API usage may incur charges. With early location enabled, opening the mic sends DeepSeek a screenshot of your primary display. [Setup and troubleshooting](docs/getting-started.md) · [Environment variables](.env.example)

**Build your own installers.** `npm run package:installer -- <target>` builds one installer, for example `darwin-x64` or `win32-arm64`. It downloads and checks everything the target needs. [Build guide](docs/packaging.md#build-from-source)

<a id="mcp"></a>

## Development and integrations

- [Use FreeDive from Claude, Cursor, Codex or VS Code over MCP](docs/mcp.md), in one click from **Settings → AI apps & agents** · [Testing](docs/testing.md) · [Performance](docs/performance.md) · [Build installers](docs/packaging.md#build-from-source) · [Changelog](CHANGELOG.md)
- By default, Dual mode sends its checks to the hosted [Valen-Decision](https://github.com/Valen-Team/Valen) service. To use another server, see [Environment variables](.env.example).

## Credits

FreeDive is maintained by [lusknchars](https://github.com/lusknchars). It is a modified version of Open Skydive, used under the Apache 2.0 license, and is not affiliated with OpenAI. Details are in [NOTICE](NOTICE).

**Built with** [Electron](https://www.electronjs.org/) · [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) for offline speech · [Tesseract](https://github.com/tesseract-ocr/tesseract) for OCR · [Koffi](https://koffi.dev/) for native input.

**Writer demo** recorded with [LibreOffice](https://www.libreoffice.org/) and a voice from [Piper](https://github.com/rhasspy/piper) (`en_US-ljspeech-high`), trained on the public-domain [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/).

**Figma demo** recorded in the [Figma](https://www.figma.com/) desktop app with the same voice. Figma is a trademark of Figma, Inc. FreeDive is not affiliated with Figma.

[Technical observations](docs/observations.md) · [Apache 2.0 license](LICENSE) · [Notice](NOTICE)
