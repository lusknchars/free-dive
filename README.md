<p align="center">
  <img src="docs/media/banner-animated.svg" width="820" alt="FreeDive">
</p>

<p align="center">
  <a href="https://github.com/lusknchars/free-dive/releases"><img src="https://img.shields.io/github/v/release/lusknchars/free-dive?include_prereleases&amp;style=flat&amp;color=343434&amp;labelColor=1C1C1C" alt="Latest release"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-343434?style=flat&amp;labelColor=1C1C1C" alt="macOS, Windows and Linux"></a>
  <a href="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml"><img src="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-343434?style=flat&amp;labelColor=1C1C1C" alt="Apache 2.0"></a>
</p>

<p align="center"><b>A small floating pill that uses your computer as you speak.</b><br>Click it and say what to do in English, or just type. Your voice stays on your computer, and FreeDive asks before every click until you tell it not to.</p>

<p align="center"><a href="#download">Download</a> · <a href="#agents">Plug into an AI agent</a> · <a href="#first-run">First task</a> · <a href="#build">Run from source</a> · <a href="docs/getting-started.md">Setup guide</a></p>

<p align="center">
  <img src="docs/media/pill.gif" width="720" alt="The FreeDive pill opens, listens to a request, shows each step, asks before it sends something and shrinks again">
  <br><sub>The real pill on a plain background. The request is an example, made up to show each step.</sub>
</p>

> **New in 0.8.0: total hands-free.** Say “FreeDive, scroll down” and it does it. Yes, no and stop work by voice too, so after one switch there is nothing left to touch. [How it works](docs/getting-started.md#hands-free) With a second switch, FreeDive clicks and types by itself and asks [only before risky steps](docs/getting-started.md#alone). Both are off until you turn them on. So far we have tested hands-free with computer voices only, not with people talking into a real microphone.
>
> **Also new:** a calm grey look with a wave of small coloured squares, which shows what FreeDive is doing. On Windows, Linux and Intel Macs, FreeDive finds many more buttons by their name. On a Mac, a click right after your yes now also works on red buttons and in texts. For long requests, FreeDive can download a [free AI](docs/getting-started.md#own-ai) that runs on your own computer. [What changed](CHANGELOG.md) · [Updating](docs/packaging.md#update)
>
> **Since 0.7.0**, one yes can cover [a whole list of steps](docs/getting-started.md#lists), if you turn that on. 0.6.1 made clicks by name up to twice as fast, and 0.6.0 brought the pill, [one line for any AI agent](#agents) and the dark look.
>
> **Installers for every common desktop:** Intel and Apple silicon Macs, Windows on x64 and Arm, and Linux on x64 and Arm64.

<a id="look"></a>

## The wave shows what FreeDive does

| You see | It means |
| --- | --- |
| <img src="docs/media/pill-listens.png" width="360" alt="The pill with the words Open the budget sheet and add a total, above a tall wave in many colors"> | **It listens.** The wave follows your voice, and your words appear as you say them. |
| <img src="docs/media/pill-thinks.png" width="360" alt="The pill says: Observing, Open the budget sheet. A patch of light lies on a low wave"> | **It thinks.** A patch of light runs from side to side. |
| <img src="docs/media/pill-works.png" width="360" alt="The pill says: Acting, Click Budget 2027. A low wave in many colors runs below"> | **It works.** A low wave runs one way, and the pill names each step. |
| <img src="docs/media/pill-asks.png" width="360" alt="The pill asks: Review, Click Send. This can send something. The buttons are Cancel and Approve, and the wave is orange"> | **It needs your yes.** The wave turns orange. Nothing happens until you answer. |
| <img src="docs/media/pill-paused.png" width="360" alt="The pill says: You took over. The wave is gray, and there is a button to go on"> | **You took over.** You moved the mouse, so it stops and waits. The play button goes on. |
| <img src="docs/media/pill-done.png" width="360" alt="The pill shows a check mark and says: Added a total of 4,280 in cell D14. The wave is teal"> | **It is done.** The wave runs once in teal. |

The words and icons always say the same as the colors. When FreeDive has nothing to do, there is no wave. If your computer is set to reduce motion, the wave stands still.

<a id="agents"></a>
<a id="mcp"></a>

## Plug into any AI agent

FreeDive is also an MCP server. MCP is the common way to give an AI app new tools, so one line gives your agent eyes and hands on your desktop. For Claude Code, paste it into a terminal:

```sh
claude mcp add --scope user free-dive -- npx -y --allow-remote=all https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz
```

Any other app that takes MCP servers needs this in its settings:

```json
{
  "mcpServers": {
    "free-dive": {
      "command": "npx",
      "args": ["-y", "--allow-remote=all", "https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz"]
    }
  }
}
```

**[One-click buttons and ready lines](https://lusknchars.github.io/free-dive/connect.html)** for Claude Desktop, Cursor, VS Code, LM Studio, ChatGPT & Codex, Gemini CLI and OpenCode.

Then restart the app and ask: “Use FreeDive to open my Downloads folder.”

<p align="center"><img src="docs/media/ask-en.png" width="448" alt="The pill asks: Claude Code wants to use FreeDive. It can see your main screen and suggest steps. You approve every click. Not now, or Allow."></p>

- **It asks first.** The pill shows which app wants in. Nothing is shared before you click **Allow**. After that, pictures of your main screen go to that app and its AI service.
- **You approve every click** and everything it types. For longer jobs, let it ask [only before risky steps](docs/getting-started.md#alone), or let [one yes cover a whole list](docs/getting-started.md#lists). Both are off until you turn them on. Move the mouse to pause, press **Esc** to stop.
- **No FreeDive on the computer yet?** Your agent offers to install it and waits for your yes.
- **No Node.js?** The line needs version 20.3 or newer. Without it, click the logo in the pill and choose your app there.

[Everything about AI apps and MCP](docs/mcp.md)

<a id="workflows"></a>

## Use the apps you already have

FreeDive works in ordinary desktop apps. It does not need a special canvas or plugin. For example, it writes a party invite in LibreOffice Writer, the free Word-compatible word processor:

| You say | FreeDive does |
| --- | --- |
| “Type Friday rooftop party, then click styles, then click title.” | Types the heading, opens the **Styles** menu and picks **Title**. |
| “Press enter, then type June twentieth at seven, on the roof deck.” | Starts a new line and types the date. |
| “Press enter, then type bring a snack and a friend.” | Adds the last line. |
| “Press control S, then type rooftop party, then press enter.” | Opens **Save**, types the name over the suggested one and saves the file. |

**In Figma on a Mac** it builds a phone screen in the Figma desktop app. FreeDive points at the screen in thousandths, so “click five hundred, seven hundred” means halfway across and 70% of the way down.

| You say | FreeDive does |
| --- | --- |
| “Press F, then click Android compact, then click vertical.” | Picks the Frame tool, adds a 412 × 917 Android Compact frame and turns on vertical auto layout. |
| “Press T, then click five hundred five hundred, then type weekend hikes, then press escape.” | Picks the Text tool, clicks inside the frame and types the title. Auto layout puts it at the top. |
| “Click font style, then click bold, then click font size, then type forty, then press enter, then press escape.” | Sets the title to Bold, 40 px. |
| “Press T, then click five hundred, seven hundred, then type three trails near you, then press escape.” | Adds the subtitle under the title. |
| “Click font style, then click regular, then click font size, then type twenty, then press enter, then press escape.” | Sets the subtitle to Regular, 20 px. |

We ran the first list with version 0.6.0 and the second one with 0.5.0. The voice was synthetic, and a script clicked **Approve**. Speech recognition and reading the screen stayed on the computer, with no API key. [Run them yourself](tools/demo/README.md)

<a id="openai-skydive"></a>

## FreeDive vs OpenAI Skydive

Skydive is OpenAI's tool for using a computer by voice, inside the ChatGPT app. It comes with its own AI and works through long tasks with few questions. FreeDive is free, also runs on Linux and older Macs, and asks before each click until you turn that off. (Open Skydive, in the next table, is a different project.)

| | OpenAI Skydive | FreeDive 0.8.0 |
| --- | --- | --- |
| Uses the apps you already have when you speak or type | ✓ | ✓ |
| Shows you on the screen where to click ¹ | ✓ | ✓ |
| Starts on the first step while you are still talking ² | ✓ | ✓ |
| Move the mouse to take over, stop with the Esc key ³ | ✓ | ✓ |
| Clicks and types without asking first, except before risky steps ⁴ | ✓ | ✓ |
| Comes with its own AI for long requests ⁵ | ✓ | ✓ |
| Sees your screen as live video | ✓ | — |
| Full support on Mac and Windows ⁶ | ✓ | ✓ |
| Free, with no subscription and no account | — | ✓ |
| No weekly limit | — | ✓ |
| Runs on Linux | — | ✓ |
| Runs on macOS 15, not only on macOS 26 | — | ✓ |
| Personal use in the EU, the UK and Switzerland | — | ✓ |
| Turns your voice into words on your own computer | — | ✓ |
| Short commands work without internet | — | ✓ |
| Starts when you say its name ⁴ | — | ✓ |
| You approve every click and everything it types ⁷ | — | ✓ |
| You pick the AI model, or use none | — | ✓ |
| Other AI apps can use it too, such as Claude and Cursor | — | ✓ |
| Open source | — | ✓ |

¹ In FreeDive, short commands such as “circle Save” do this without an AI model. Open questions need one: its own ⁵ or one that you add.<br>
² In FreeDive this needs an AI model that you add. A click still waits for your yes, or, with “Ask only before risky steps”, for the end of your sentence.<br>
³ Once in FreeDive, twice in Skydive.<br>
⁴ In FreeDive this is off until you turn it on.<br>
⁵ In FreeDive this is [a small AI that runs on your computer](docs/getting-started.md#own-ai), after one download of 3.7 GB. It needs 12 GB of memory, better 16, and does not run on Macs with an Intel chip. Without a strong graphics chip, each look at the screen takes a minute or longer. It suits requests with a few steps.<br>
⁶ We installed and tried FreeDive on fresh computers with macOS 26, macOS 15 and Windows. The installers have no signature from Apple or Microsoft, so [the first start needs one more click](#download).<br>
⁷ This is how FreeDive comes. For fewer questions, turn on [hands-free](docs/getting-started.md#hands-free), [Ask only before risky steps](docs/getting-started.md#alone) or [one yes for a whole list](docs/getting-started.md#lists).

- **Pick Skydive if** you already pay for ChatGPT Pro and want long tasks done with few questions.
- **Pick FreeDive if** you want it free, use Linux or an older Mac, live in the EU, the UK or Switzerland, or like to approve every click.

**Price.** Skydive comes with [ChatGPT Pro](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers), from $100 a month, and with ChatGPT Business Premium seats. OpenAI says the smallest Pro plan covers about [5 hours of Skydive a week](https://openai.com/index/meet-skydive/) if you use it for nothing else. Until January 2, 2027, ChatGPT Plus and Business Standard can [try it for up to an hour a week](https://help.openai.com/en/articles/20001753-skydive-holiday-promo).

**Europe.** In the EU, the UK and Switzerland, Skydive comes [only with ChatGPT Business](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows), not with Plus or Pro.

**Your screen and voice.** Skydive sends live video of your screen and your voice to OpenAI. OpenAI says it [stores neither](https://openai.com/index/meet-skydive/) and [does not train on them](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows). It may keep a text record if its safety checks raise a concern. FreeDive understands your voice on your own computer. If you connect an online AI model or an AI app, pictures of your main screen and your words go to that service, which may charge you.

**What to know about FreeDive.** Long requests need an AI model: the [free one](docs/getting-started.md#own-ai) that runs on your own computer, or [one that you add](docs/getting-started.md#model). The free one is small, slow without a strong graphics chip, and makes mistakes. Speech needs one download of 134 MB and works in English and Mandarin. FreeDive goes by what it reads on the screen, so it can click the wrong thing. Check each step, and use the new switches for work that you can undo. Linux needs X11.

**Not checked.** We did not try the two side by side, so this page does not say which one is faster or makes fewer mistakes. OpenAI's pages do not say which languages Skydive understands. We tested hands-free with computer voices, not yet with people talking into a real microphone.

Checked on December 24, 2026, on OpenAI's public pages. A dash means no, or not described there. FreeDive is not affiliated with OpenAI.

<a id="whats-different"></a>

## What's different from Open Skydive

| | Open Skydive 0.4.0 | FreeDive 0.8.0 |
| --- | --- | --- |
| Starts as a small floating pill, without a setup window | — | ✓ |
| Plugs into AI agents with one line, without a source checkout | — | ✓ |
| Dark look | — | ✓ |
| Reads the screen on a Mac and on Windows without an extra program | — | ✓ |
| One yes for a whole list of steps, while sending, deleting, paying and passwords still ask | — | ✓ |
| Hands-free: say its name and a command, and answer yes or no by voice | — | ✓ |
| Mac · Apple silicon installer | ✓ | ✓ |
| Mac · Intel installer | — | ✓ |
| Windows · x64 installer | ✓ | ✓ |
| Windows · Arm installer | — | ✓ |
| Linux · x64 (Debian package and portable) | ✓ | ✓ |
| Linux · Arm64 (Debian package and portable) | — | ✓ |
| Build any installer with one command | — | ✓ |
| Automatic release builds for all six targets | — | ✓ |
| Tests run on Linux x64, Linux Arm64, macOS and Windows | — | ✓ |
| Installers tried on real Windows, Mac and Linux machines before a release | — | ✓ |

FreeDive started from version 0.4.0. Open Skydive has published newer versions since then.

- **A pill instead of windows.** FreeDive sits at the bottom of the screen and grows only while you use it. It shows your voice, each step and the question before a click. The first start needs no choices.
- **One calm, dark look.** The pill and its cards are dark gray and very round, whatever your computer is set to. They stand out on any wallpaper, and [a wave](#look) shows what FreeDive is doing.
- **Smoother voice control of everyday apps.** Found while working in LibreOffice Writer:
  - **Menu items under the pointer.** Hovering a menu item changes its colors, and the OCR check before the click could no longer read it. FreeDive now re-reads that one spot, enlarged and in grayscale.
  - **Shortcuts that open a window.** In “press control S, then type rooftop party”, the typing was refused because the Save dialog took focus. FreeDive now waits for focus to settle after a shortcut and types into the new dialog.
  - **A pause in the middle of a shortcut.** Speech recognition can cut “press control … S” into two sentences, which ran “press control” alone. FreeDive now joins them, also in local mode without an API key.
- **Design apps on a Mac.** Found while working in Figma, with the macOS accessibility reader turned on (`FREEDIVE_ACCESSIBILITY=1`):
  - **Figma's controls by name.** Figma, like other Electron apps, shares only its window frame with the accessibility API until a screen reader asks for more. FreeDive now asks, and “click font size” also finds a field that Figma names “Font size: 12 px”.
  - **Tool keys and spoken numbers.** “Press F” and “press T” pick tools. Speech recognition writes numbers as words, so “click five hundred, seven hundred” and “type forty” now become digits.
  - **An open list beats the field above it.** With the font style list open, “click bold” picks the list entry, not the current value shown in the field.
  - **Control keeps running when the Dock or Stage Manager moves.** Only a change to the screen's size, scale or rotation ends it now, or locking the screen.
- **Use any AI model, or none.** The pill works without AI: built-in commands such as “click Save”, “scroll down” or “new tab”. For longer requests, download the [free AI](docs/getting-started.md#own-ai) that runs on your own computer, with no key and no account. Or click the logo, then **Add**, and paste one key for OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter or another compatible service. Ollama and LM Studio run a model on your own computer, free and private.
- **Plug into your AI apps.** Use [one line](#agents) anywhere, or one click in the pill for Claude Code, Claude Desktop, Cursor, ChatGPT & Codex, VS Code and Gemini CLI. The setup holds no password, and one switch cuts every app off.
- **Your Open Skydive setup keeps working.** Old `SKYDIVE_*` settings in `.env` or launchers are still read, and an already downloaded speech pack is reused instead of fetched again.
- **MCP tool names changed** from `skydive_*` to `freedive_*`. Update any agent prompts that name the tools. [MCP guide](docs/mcp.md)
- **New name and icon.** Full list in the [changelog](CHANGELOG.md).

<a id="first-run"></a>

## First task · write a note in Writer

You need the [desktop app](#download), the free [LibreOffice](https://www.libreoffice.org/download/) and English menus. Linux also needs [Tesseract](docs/packaging.md#tesseract) with English data to read the screen, which normally comes with the Debian package. Macs and Windows do that by themselves. No API key is needed. We tried these four sentences in Writer on Linux with X11. On Macs and Windows we try each release with the text editor of the system.

1. Open FreeDive. The pill appears at the bottom of the screen with a small card above it. Under **Voice**, click **Download · 134 MB** to get the offline speech pack.
2. Open a new Writer document and click inside the page.
3. Press **Alt+Space** (Option+Space on a Mac) or click the pill, and say the four sentences from the [table above](#workflows), one at a time. Check each step and click **Approve**. On a Mac, “control S” presses Command+S.
4. Look for **Friday rooftop party** in the Title style and `rooftop party.odt` in your Documents folder.

On a Mac, FreeDive needs Accessibility and Screen Recording. If one is missing, the pill says so and has a button that opens the right settings page.

Keystrokes go to the focused window, so keep Writer in front. Move the mouse to pause, or press **Esc** to stop.

**No install?** The [online canvas](https://lusknchars.github.io/free-dive/free-dive.html) runs in any browser with no account, key or speech pack. Choose **♫ Moon Beat → Poster** and enter `Make the poster butter yellow, move the date to August 24, and put the sticker on the record`.

<a id="download"></a>

## Download

Get the file for your computer from the [Releases page](https://github.com/lusknchars/free-dive/releases). Each release also has `SHA256SUMS.txt` so you can check the download is intact.

| Your computer | File | Notes |
| --- | --- | --- |
| Mac · Apple silicon (M1 and newer) | `FreeDive-<version>-mac-arm64.dmg` or `.pkg` | Not notarized by Apple. After the first try to open it, click **Open Anyway** in **System Settings → Privacy & Security**. [Steps](docs/packaging.md#mac-first-launch) |
| Mac · Intel | `FreeDive-<version>-mac-x64.dmg` or `.pkg` | Same as above. |
| Windows · x64 | `FreeDive-<version>-windows-x64.exe` | Installs for the current user. Unsigned, so SmartScreen may ask you to confirm. |
| Windows · Arm | `FreeDive-<version>-windows-arm64.exe` | Native build for Snapdragon and other Arm PCs. |
| Linux · x64 | `free-dive_<version>_amd64.deb` or `free-dive-linux-x64.tar.gz` | Debian and Ubuntu package, or portable archive for other distributions. |
| Linux · Arm64 | `free-dive_<version>_arm64.deb` or `free-dive-linux-arm64.tar.gz` | Same, for Raspberry Pi 5 and Arm laptops. |

Desktop control needs X11 on Linux. On Wayland, [switch to an X11 session](docs/packaging.md#linux-on-wayland). Shortcuts, OCR language and other options go in an optional [settings file](docs/packaging.md#settings-file). Check each step before you approve it. **Guide only** in the settings draws on the screen and never clicks. [Installation, updates, checksums and what we tested](docs/packaging.md)

<a id="local"></a>

### After installation, control your browser without a key

1. Download the [field guide](docs/field-guide.html?raw=true) and open it in a browser on your main screen.
2. Click the page, then press **Control+Space** to put the cursor into the pill.
3. Enter `find then type "Sunset Ridge"`, press Enter and approve each step. Look for the departure time **17:40**.

To keep FreeDive inside one part of the screen, click the logo, then **All settings → Select area**.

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

1. **Add a model.** Click the logo in the pill, then **Add**, and paste a key. For a model on your own computer, choose **Ollama, LM Studio or another service**.
2. **Choose what to share.** Close private windows first. With a model, FreeDive sends it pictures of your entire main screen while it works. To share less, choose **All settings → Select area**.
3. **Give a command.** Click the pill and talk, or type. Try `Circle the search box` first.

FreeDive starts in **Single** mode, where one model plans each step. By default, **Dual** also shares workspace screenshots and transcripts with Valen to check intent, click targets and results.

**Pause or exit.** Review the target before each click. Keystrokes go to the focused window. Move the pointer to pause. Press **Esc** once to interrupt, or twice within a second to put FreeDive away.

<a id="privacy"></a>

**Data and costs.** Vision providers receive screenshots, instructions, transcript fragments and recent actions. API usage may incur charges. With early location enabled, opening the mic sends DeepSeek a screenshot of your primary display. [Setup and troubleshooting](docs/getting-started.md) · [Environment variables](.env.example)

**Build your own installers.** `npm run package:installer -- <target>` builds one installer, for example `darwin-x64` or `win32-arm64`. It downloads and checks everything the target needs. [Build guide](docs/packaging.md#build-from-source)

## Development

- [AI apps and MCP](docs/mcp.md) · [Testing](docs/testing.md) · [Performance](docs/performance.md) · [Build installers](docs/packaging.md#build-from-source) · [Changelog](CHANGELOG.md)
- By default, Dual mode sends its checks to the hosted [Valen-Decision](https://github.com/Valen-Team/Valen) service. To use another server, see [Environment variables](.env.example).

## Credits

FreeDive is maintained by [lusknchars](https://github.com/lusknchars). It is a modified version of Open Skydive, used under the Apache 2.0 license, and is not affiliated with OpenAI. Details are in [NOTICE](NOTICE).

**Built with** [Electron](https://www.electronjs.org/) · [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) for offline speech · [Tesseract](https://github.com/tesseract-ocr/tesseract) for OCR on Linux · [Koffi](https://koffi.dev/) for native input.

**The Writer demo** uses [LibreOffice](https://www.libreoffice.org/) and a voice from [Piper](https://github.com/rhasspy/piper) (`en_US-ljspeech-high`), trained on the public-domain [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/).

**The Figma demo** uses the [Figma](https://www.figma.com/) desktop app and the same voice. Figma is a trademark of Figma, Inc. FreeDive is not affiliated with Figma.

[Technical observations](docs/observations.md) · [Apache 2.0 license](LICENSE) · [Notice](NOTICE)
