<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="300" alt="FreeDive">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/lusknchars/free-dive/releases"><img src="https://img.shields.io/github/v/release/lusknchars/free-dive?include_prereleases&amp;style=flat&amp;color=ff6b4a&amp;labelColor=1E232C" alt="Latest release"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-c2407a?style=flat&amp;labelColor=1E232C" alt="macOS, Windows and Linux"></a>
  <a href="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml"><img src="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="Apache 2.0"></a>
</p>

<p align="center"><b>Control your desktop as you speak.</b><br>Speak in English or Mandarin, or type a request. Speech recognition runs on your computer and you approve each click.</p>

<p align="center"><b>English</b> · <a href="README.zh-CN.md">简体中文</a>　<a href="#first-run">Start here</a> · <a href="#download">Download</a> · <a href="#build">Run from source</a> · <a href="docs/getting-started.md">Setup guide</a> · <a href="#mcp">MCP</a></p>

> **FreeDive is a community fork of [Open Skydive](https://github.com/Valen-Team/open-skydive)** by Valen Team. It keeps everything Open Skydive does and ships installers for every common desktop: Intel and Apple silicon Macs, Windows on x64 and Arm, and Linux on x64 and Arm64. [See what changed](#whats-different).

<a id="workflows"></a>
<p align="center">
  <a href="docs/media/freedive-writer.mp4?raw=true"><img src="docs/media/freedive-writer.gif" width="720" alt="FreeDive writes a party invite in LibreOffice Writer by voice, styles the title and saves the file"></a>
  <br><strong>Write, style and save a document in LibreOffice Writer, by voice</strong>
  <br><a href="docs/media/freedive-writer.mp4?raw=true"><b>▶ Watch with sound · 55 s</b></a>
  <br><sub>One continuous run on Linux X11 at original speed · Synthetic open voice · A script clicks Approve</sub>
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

<details>
<summary><b>More demos from Open Skydive</b>: music and a poster, slides in Impress, charts in JupyterLab</summary>
<br>
<p align="center">
  <a href="docs/moon-beat/moon-beat.mp4?raw=true"><img src="docs/moon-beat/preview.gif" width="672" alt="Add drums and bass, edit a concert poster in Excalidraw and find three seats together"></a>
  <br><strong>MOON BEAT · Build a beat, edit the poster and make room for one more friend</strong>
  <br><a href="docs/moon-beat/moon-beat.mp4?raw=true"><b>▶ Watch with sound · 35 s</b></a> &nbsp;·&nbsp; <a href="docs/moon-beat/README.md">Full-length clips and samples</a>
  <br><sub>Edited desktop footage recorded by the Open Skydive team · Synthetic Mandarin commands for music and seating · Scripted poster edit</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/impress-voice.mp4?raw=true"><img src="docs/media/impress-voice.gif" width="440" alt="Edit slide titles, reorder photos and present the deck in LibreOffice Impress"></a>
      <br><a href="docs/media/impress-voice.mp4?raw=true"><strong>▶ Edit slides · 94 s</strong></a>
      <br><sub>17 commands · 37 actions</sub>
      <p>In Impress, dictate four titles, reorder the photos, save the deck and present all five slides.</p>
      <a href="docs/examples/Studio.pptx?raw=true">Original PPTX</a> · <a href="docs/examples/Chasing-light.pptx?raw=true">Edited deck</a>
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/jupyter-voice.mp4?raw=true"><img src="docs/media/jupyter-voice.gif" width="440" alt="Run individual cells in JupyterLab and export two charts comparing Apple and Microsoft stock prices"></a>
      <br><a href="docs/media/jupyter-voice.mp4?raw=true"><strong>▶ Chart prices · 67 s</strong></a>
      <br><sub>7 commands · 21 actions</sub>
      <p>Run cells in JupyterLab and export two charts comparing 22 years of Apple and Microsoft stock prices.</p>
      <a href="docs/examples/Study.ipynb?raw=true">Notebook</a> · <a href="docs/examples/Report.html?raw=true">HTML report</a>
    </td>
  </tr>
</table>

These were recorded by the Open Skydive team on Linux X11 at original speed, with synthetic English speech, local OCR and a script for approvals. [All 24 commands with timestamps](docs/examples/voice-commands.md) · [Reproduce them](docs/getting-started.md#demos)

</details>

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
- **Your Open Skydive setup keeps working.** Old `SKYDIVE_*` settings in `.env` or launchers are still read, and an already downloaded speech pack is reused instead of fetched again.
- **MCP tool names changed** from `skydive_*` to `freedive_*`. Update any agent prompts that name the tools. [MCP guide](docs/mcp.md)
- **New name and icon.** Full list in the [changelog](CHANGELOG.md).

<a id="first-run"></a>

## First task · write a note in Writer

You need the [desktop app](#download), the free [LibreOffice](https://www.libreoffice.org/download/), [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html) with English data for OCR, and English menus. No API key is needed. This works best on Linux with X11; on macOS and Windows desktop control is still experimental.

1. Open FreeDive and choose **Download · 134 MB** to get the offline speech pack.
2. Open the practice canvas and choose **Control desktop**. Choose **Local commands**, enable **Find labels with local OCR**, turn off **Guide only** and click **Enable desktop**.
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

1. Download the [field guide](docs/field-guide.html?raw=true) and open it in a browser. On the desktop canvas choose **Control desktop → Select area** and drag around the page.
2. Choose **Local commands**, turn off **Guide only** and click **Enable desktop**.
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

**To record the Writer demo**, run `tools/demo/voice.sh` and `tools/demo/record-writer.sh` with Docker. [Recording guide](tools/demo/README.md)

**To reproduce the Impress and JupyterLab demos**, open the practice canvas and choose **Control desktop → Local commands**. Enable **Find labels with local OCR**. Use the speech pack, English menus and Tesseract with English data. No API key is needed. [Follow the steps](docs/getting-started.md#demos)

**To use a vision model**

1. **Choose a mode.** Start with **Single** and enter your DeepSeek API key. By default, **Dual** also shares workspace screenshots and transcripts with Valen to check intent, click targets and results.
2. **Choose what to share.** Close private windows first. **Allow screenshots and desktop control** shares the entire primary display. To share less, configure your connection under **More settings** first, then select an area.
3. **Give a command.** Type directly, or download the 134 MB speech pack and click the microphone. Focus the target window. Try `Circle the search box` first.

**Pause or exit.** Review the target before each click. Keystrokes go to the focused window. Move the pointer to pause. Press **Esc** once to interrupt, or twice within a second to exit desktop control.

<a id="privacy"></a>

**Data and costs.** Vision providers receive screenshots, instructions, transcript fragments and recent actions. API usage may incur charges. With early location enabled, opening the mic sends DeepSeek a screenshot of your primary display. [Setup and troubleshooting](docs/getting-started.md) · [Environment variables](.env.example)

**Build your own installers.** `npm run package:installer -- <target>` builds one installer, for example `darwin-x64` or `win32-arm64`. It downloads and checks everything the target needs. [Build guide](docs/packaging.md#build-from-source)

<a id="mcp"></a>

## Development and integrations

- [Connect Claude Code, Codex or Cursor over MCP](docs/mcp.md) · [Testing](docs/testing.md) · [Performance](docs/performance.md) · [Build installers](docs/packaging.md#build-from-source) · [Changelog](CHANGELOG.md)
- Dual mode uses [Valen-Decision](https://github.com/Valen-Team/Valen) by Valen Team. See also [Roller](https://github.com/Valen-Team/Roller).

## Credits

FreeDive is maintained by [lusknchars](https://github.com/lusknchars).

It is built on [Open Skydive](https://github.com/Valen-Team/open-skydive), an independent open-source alternative to [OpenAI Skydive](https://openai.com/index/meet-skydive/) created by [Valen Team](https://github.com/Valen-Team). FreeDive is not affiliated with Valen Team or OpenAI. Thanks to the Open Skydive contributors whose work this fork carries forward:

<table>
  <tr>
    <td align="center"><a href="https://github.com/Liuziyu77"><img src="https://github.com/Liuziyu77.png?size=128" width="64" height="64" alt="Liuziyu77"><br><sub><b>Liuziyu77</b></sub></a></td>
    <td align="center"><a href="https://github.com/SYuan03"><img src="https://github.com/SYuan03.png?size=128" width="64" height="64" alt="SYuan03"><br><sub><b>SYuan03</b></sub></a></td>
    <td align="center"><a href="https://github.com/yuhangzang"><img src="https://github.com/yuhangzang.png?size=128" width="64" height="64" alt="yuhangzang"><br><sub><b>yuhangzang</b></sub></a></td>
    <td align="center"><a href="https://github.com/caseclose"><img src="https://github.com/caseclose.png?size=128" width="64" height="64" alt="caseclose"><br><sub><b>caseclose</b></sub></a></td>
    <td align="center"><a href="https://github.com/qiaowoo"><img src="https://github.com/qiaowoo.png?size=128" width="64" height="64" alt="qiaowoo"><br><sub><b>qiaowoo</b></sub></a></td>
    <td align="center"><a href="https://github.com/cbbtoagi"><img src="https://github.com/cbbtoagi.png?size=128" width="64" height="64" alt="cbbtoagi"><br><sub><b>cbbtoagi</b></sub></a></td>
  </tr>
</table>

**Built with** [Electron](https://www.electronjs.org/) · [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) for offline speech · [Tesseract](https://github.com/tesseract-ocr/tesseract) for OCR · [Koffi](https://koffi.dev/) for native input · [Valen](https://github.com/Valen-Team/Valen) for Dual mode checks.

**Writer demo** recorded with [LibreOffice](https://www.libreoffice.org/) and a voice from [Piper](https://github.com/rhasspy/piper) (`en_US-ljspeech-high`), trained on the public-domain [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/).

[Technical observations](docs/observations.md) · [Apache 2.0 license](LICENSE) · [Notice](NOTICE)
