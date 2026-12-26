# Desktop packages

## Install FreeDive 0.8.0

Choose a file and its matching checksum under **Assets** on [GitHub Releases](https://github.com/lusknchars/free-dive/releases). The desktop packages include Electron, the native input driver and the speech recognition runtime. You need no account and no separate Node.js installation. The pill works offline with typed commands, and the [speech pack](#optional-speech-pack) adds your voice.

| System | Download | Install and launch |
| --- | --- | --- |
| Mac · Apple silicon (M1 and newer) | `FreeDive-0.8.0-mac-arm64.dmg` or `.pkg` | Drag **FreeDive** from the disk image into **Applications**, or run the package installer. Use one method. |
| Mac · Intel | `FreeDive-0.8.0-mac-x64.dmg` or `.pkg` | Same as above. |
| Windows · x64 | `FreeDive-0.8.0-windows-x64.exe` | Run under your own account. Launch from **Start → FreeDive**. Installs to `%LOCALAPPDATA%\Programs\FreeDive`. Uninstall from **Installed apps**. Also runs on Windows 11 on Arm through emulation. |
| Windows · Arm (Snapdragon and other Arm PCs) | `FreeDive-0.8.0-windows-arm64.exe` | Same as above, but native and faster on Arm. The installer refuses to run on x64 PCs. |
| Debian or Ubuntu · x64 | `free-dive_0.8.0_amd64.deb` | Open with your package manager. Launch from the applications menu or run `free-dive`. |
| Debian or Ubuntu · Arm64 (Raspberry Pi 5, Arm laptops) | `free-dive_0.8.0_arm64.deb` | Same as above. |
| Other Linux · x64 or Arm64, portable | `free-dive-linux-x64.tar.gz` or `free-dive-linux-arm64.tar.gz` | [Extract and launch](#portable-linux) as your regular desktop user. |

Not sure which Mac you have? Open **Apple menu → About This Mac**. "Chip: Apple M…" means Apple silicon, "Processor: Intel" means Intel. On Windows, open **Settings → System → About** and look at **System type**.

**Before opening a download**, get the matching checksum from `SHA256SUMS.txt` in the same release. Stop if the digest differs. A match detects corruption and mismatched files. It cannot establish the publisher's identity.

- On macOS, run `shasum -a 256 FreeDive-0.8.0-mac-arm64.pkg` and compare with the line in `SHA256SUMS.txt`.
- In Windows PowerShell, run `Get-FileHash .\FreeDive-0.8.0-windows-x64.exe -Algorithm SHA256`.
- On Linux, run `sha256sum -c --ignore-missing SHA256SUMS.txt`.

Keep the security protections of your system on. The Windows installers and Linux packages are unsigned, so Windows SmartScreen may ask you to confirm with **More info → Run anyway**. The standalone `free-dive.html` offers a local practice canvas in a browser.

After launch, follow [your first session](getting-started.md) for offline speech, model connections and your first desktop action. To plug FreeDive into an AI app, see the [MCP guide](mcp.md).

<a id="mac-first-launch"></a>

### First launch on a Mac

FreeDive is not notarized by Apple: it has an ad hoc signature, without a Developer ID. So macOS stops the first launch, and you confirm it once.

1. Open FreeDive, or the `.pkg` installer. macOS says that it cannot check it. Close that message.
2. Open **System Settings → Privacy & Security** and scroll down.
3. Click **Open Anyway** next to the note about FreeDive, then **Open**.

On macOS 14 and older, right-click the file and choose **Open** works too. [Apple's page about this](https://support.apple.com/en-us/102445)

macOS then asks for two permissions, each when FreeDive needs it for the first time: **Accessibility** to click and type, and **Screen Recording** to see the screen. If one is missing, the pill says so and has a button that opens the right settings page.

<a id="update"></a>

## Updating

Install the new version over the old one. Your model connection, settings file and speech pack stay.

| System | How |
| --- | --- |
| Mac | Quit FreeDive. Drag the new one into **Applications** and choose **Replace**, or run the new `.pkg`. Then confirm the [first launch](#mac-first-launch) again. |
| Windows | Run the new installer. It closes FreeDive if it is open. |
| Debian or Ubuntu | Quit FreeDive and install the new `.deb`. |
| Portable Linux | Quit FreeDive and extract the new archive into a new folder. |

- **The practice canvas has left the app.** Its exercises are on the [practice page](https://lusknchars.github.io/free-dive/free-dive.html), which runs in any browser. A line `FREEDIVE_START=window` in your settings file does nothing any more.
- **Coming from 0.5.0?** FreeDive now starts as the pill, not as a big window.
- **You still approve every click** and everything FreeDive types, until you turn on [one yes for a whole list](getting-started.md#lists), [Ask only before risky steps](getting-started.md#alone) or [hands-free](getting-started.md#hands-free). **Control+Space** now puts the cursor into the pill, and **Esc** twice puts the pill away.
- **On a Mac, permissions may need a new switch.** They belong to one exact copy of the app. If FreeDive asks for Accessibility or Screen Recording although it is already on, turn it off and on again in **System Settings → Privacy & Security**. If that does not help, remove FreeDive from that list with the minus button and let it ask again. macOS may also ask for your login password once, so that the new version can read your saved model key.
- **AI apps need a restart** to get the new tools. A setup with `FREEDIVE_MCP_PORT` and `FREEDIVE_MCP_TOKEN` keeps working, and the names of the old tools are the same. New setups need only [one line](mcp.md#one-line).

### What we checked for 0.8.0

The same builds as [for 0.6.0](#what-we-checked-for-060), and the same tries with the installed app, now on six fresh machines: Windows Server 2025 on x64, Windows 11 on Arm, macOS 26 on an Apple chip, macOS 15 on an Intel chip, and Ubuntu 24.04 on x64 and Arm64. Nothing was added to Windows and to the Intel Mac: FreeDive reads the screen there by itself.

- **A click by name**, such as “click Rename”, finds its word on the screen, on all six.
- **Ask only before risky steps** and **Approve a whole list at once** work on Windows without Tesseract now, on x64 and on Arm, and on Ubuntu and the Mac with an Apple chip. The steps in a text editor need one yes, and “Send” still asks. On the Intel Mac, without Tesseract, both switches say what is missing, and FreeDive asks before each step.
- **A spoken command** with three steps, after a click on the microphone: a click on a button, a text, and Ctrl+S or Command+S. FreeDive did all three, with a yes for each.
- **Hands-free:** the name and a command were enough for the same three steps, without a click and without a question. The saved text had to be right.
- **Everyday work without a question.** An AI app went through a shop, a mail page, forms and settings in a browser, and through a text editor. This was on Windows and Ubuntu on x64, on macOS 26, and on macOS 15 with an Apple chip and with an Intel chip, there with Tesseract. No usual step asked, and each step that sends, deletes or pays did.
- **Its own AI for long requests.** The real model worked in the installed app on Windows and Ubuntu, on x64 and without a graphics chip. 49 of 52 small changes to lists and notes came out right. No text was lost, and each step asked first. On web pages it was 29 of 44. GitHub's Macs are too slow for the model, so a script gave the answers there: 27 of 27 changes came out right. On a Mac with an M4 Pro chip, each look at the screen takes 5 to 7 seconds.

A computer voice spoke into a made-up microphone. On these Macs the script that starts FreeDive has the permissions to click and to see the screen.

**Not checked:** a person's own voice with a real microphone, and a person who turns on the permissions of a Mac in System Settings. Try both with a test document first.

### What we checked for 0.7.0

The same builds and the same tries on five fresh machines as [for 0.6.1](#what-we-checked-for-061), and the new switch in the installed app:

- **Approve a whole list at once** is off in a new profile. A real click turns it on, and it stays on after a restart.
- On Windows x64 and on Ubuntu, with Tesseract, an AI app sends five steps for a text editor: two clicks, a line of text, **Ctrl+S** and a click on “Send”. One real click on **Approve all** covers the first four, and the saved file has to be right. Then FreeDive asks again before “Send”, and **Cancel** ends the list.
- Each ring has to be where its click goes, also on a Windows screen with a taskbar.
- On Windows 11 on Arm, without Tesseract, the switch says what is missing, and FreeDive still asks before each step.

**Added on December 24, 2026:** the same with the installed 0.7.0 on two of GitHub's Macs, macOS 15 with an Intel chip and macOS 26 with an Apple chip. An AI app wrote a note in TextEdit and saved it, with a real click on **Approve** for each step, and every letter was right. Then one yes covered a list of four steps, and FreeDive asked again before “Send”. From now on this is a part of the tries for each release.

On these Macs the script that starts FreeDive has the permissions to click and to see the screen. **Not checked there:** a person who turns them on in System Settings.

### What we checked for 0.6.1

The same builds and the same tries on five fresh machines as [for 0.6.0](#what-we-checked-for-060), with two additions. The installed app reads the text in a picture on the Intel Mac without another program. On Windows and Ubuntu each try ends with one more click, to see that the shorter wait still reaches its place. On Ubuntu we also ran 0.6.0 and 0.6.1 in turn, with clicks by name in the real app. Each click hit its target, and a target that had moved got no click. We timed the faster steps on a Mac with Apple silicon. [Numbers and method](performance.md#faster-clicks)

### What we checked for 0.6.0

The release workflow builds all six targets on GitHub Actions and checks the native modules against `package-lock.json`. Where the build machine has the same system and CPU, it also runs the packaged runtime.

Then it [installs five of them](../tools/check-installed.mjs) on fresh machines and uses them with real mouse clicks. For 0.6.0 these were Windows Server 2025 on x64, Windows 11 on Arm, macOS 15 on an Intel Mac, and Ubuntu 24.04 on x64 and Arm64.

- FreeDive starts as the pill, and the first card closes with a click.
- An AI app is started with the one line from the README. **Not now** keeps it out and **Allow** lets it in.
- On Windows and Ubuntu the AI app then writes a note in a text editor and saves it, with a click on **Approve** for each step. Every letter of the saved note has to be right. On Ubuntu, text that was copied before has to be back on the clipboard.
- An AI app then took steps over and over, 1,164 on the Windows and 834 on the Ubuntu machines. They were approved with slow and quick clicks, with a hand that keeps moving the mouse a little, and with the keyboard, on Windows also on a screen at 150 %. Each of these steps was carried out, and every saved note was right. Moving the mouse while FreeDive moved the pointer still stopped a step, and so did a click in another app.
- On Ubuntu, FreeDive typed after text was copied in Mousepad, Chrome, Firefox, Visual Studio Code and Vim, and the copied text was back afterwards. With a picture or files on the clipboard it stopped and left them there.
- On Windows the new installer replaces a FreeDive that is still open.
- On a Mac without the Screen Recording permission, the pill and the AI app say what is missing.

**Macs with Apple silicon:** GitHub often has no free machine of this kind, so a release does not wait for this try. For 0.6.0 we installed the finished file on a Mac with macOS 26 and went through the first start, the card, **Not now** and **Allow** there, with simulated clicks.

**Known limit:** on a Windows touch screen, use a mouse or a touchpad for **Approve**. FreeDive sometimes takes a tap there for typing, and then stops the step.

**Not checked for 0.6.0:** speech on Windows, and clicking and typing on a Mac. We checked the Mac [for 0.7.0](#what-we-checked-for-070), and speech with a computer voice [for 0.8.0](#what-we-checked-for-080).

## Portable Linux

Use a glibc-based x64 or Arm64 desktop with the Electron system libraries and working Chromium sandbox support. In a fresh directory containing both downloads, run the following commands in order.

```sh
arch=$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/')
sha256sum -c --ignore-missing SHA256SUMS.txt
tar -xzf free-dive-linux-$arch.tar.gz
cd free-dive-linux-$arch
./free-dive
```

Keep the extracted files together. The portable archive does not install libraries or alter system permissions.

Ubuntu 24.04 and newer, and some other distributions, let an app start its sandbox only through a helper that belongs to the system. The `.deb` sets this up by itself. If the portable FreeDive ends at once with a message about `chrome-sandbox`, run this once in its folder:

```sh
sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
```

## Desktop features

- **Linux input** requires an X11 session, libX11 and libXtst. On Wayland, see [Linux on Wayland](#linux-on-wayland). Linux input has been exercised on an isolated X11 display.
- **Mac input** requires Accessibility permission. Screen capture needs Screen Recording access. Only grant microphone access if using speech.
- **Windows input** needs no permission. It cannot reach windows that run as administrator. For a first try on any system, turn on **Guide only** under **All settings** or use a test document.
- **Reading the screen (OCR)** finds buttons and menus by their name, on your computer. Macs and Windows 10 and 11 do it by themselves, with the text recognition that is part of the system. Linux needs [Tesseract](#tesseract). The Mac's own reader is slow on an Intel Mac, so FreeDive uses Tesseract there first if you install it. For languages other than English, name them in [your settings file](#settings-file), such as `FREEDIVE_OCR_LANG=eng+chi_sim` for English and Simplified Chinese. Windows reads the languages that you have added under **Settings → Time & language → Language & region**, one at a time. For two at once, such as English and Chinese, FreeDive uses Tesseract there.
- **AI models** are optional. Without one, the pill understands built-in commands such as “click Save” or “scroll down”, offline. For more, click the logo, then **Add**, and paste one key for DeepSeek, OpenAI, Anthropic, Gemini, OpenRouter or another compatible service. **Ollama, LM Studio or another service** connects a model on your own computer. When available, system encryption can remember the key. For launch-time variables see [the configuration example](../.env.example). Remove any saved connection in the app before uninstalling if you want to clear it. The Windows uninstaller leaves user data and downloaded speech files in place.

<a id="tesseract"></a>

### Install Tesseract

Tesseract is a free program that reads text on the screen, on your computer. On Linux, FreeDive needs it to find a button by its name, as in “click Save”. A Mac with an Intel chip can do that without it, but slowly. Both need it for [fewer questions](mcp.md#fewer-questions). You install it once. Windows and Macs with Apple silicon read by themselves, and there it only adds languages that the system cannot read.

- **Windows, optional:** open [Tesseract's releases](https://github.com/tesseract-ocr/tesseract/releases) and get the newest file that starts with `tesseract-ocr-w64-setup`, under **Assets**. Keep the folder that the installer suggests, and stay online: it gets the English data from the internet. If FreeDive says that it cannot read the language of this computer, run the installer again.
- **Debian and Ubuntu:** it normally comes with the FreeDive package. If it is missing, run `sudo apt install tesseract-ocr` in a terminal.
- **Mac with an Intel chip:** run `brew install tesseract` in a terminal, with [Homebrew](https://brew.sh). Homebrew [no longer makes ready packages for Intel Macs](https://docs.brew.sh/Support-Tiers) and builds it on your computer, which can take long.
- **More languages:** English comes with it. The Windows installer has a list with others, on Debian and Ubuntu each one is a package, such as `tesseract-ocr-chi-sim`, and on a Mac `brew install tesseract-lang` adds them all. FreeDive uses them once you name them in [your settings file](#settings-file).

FreeDive finds Tesseract on PATH and in the usual folders, such as `Program Files\Tesseract-OCR` on Windows. If yours is somewhere else, set `FREEDIVE_TESSERACT` to its full path. On a Mac, this setting switches from the built-in reader to that Tesseract.

## Settings file

Installed copies of FreeDive read optional settings from `settings.env` in the app's user folder. The file doesn't exist until you create it. The **System & permission check** in the app's settings shows the exact path.

| System | Location |
| --- | --- |
| macOS | `~/Library/Application Support/FreeDive/settings.env` |
| Windows | `%APPDATA%\FreeDive\settings.env` |
| Linux | `~/.config/FreeDive/settings.env` |

Write one setting per line and restart FreeDive afterwards. Only `FREEDIVE_` settings are read from this file. Add model keys in the app instead (click the logo, then **Add**), where system encryption can protect them. A variable set when the app is launched takes priority over the file.

```sh
# Use Ctrl+Shift+K (Command+Shift+K on a Mac) to put the cursor into the pill.
FREEDIVE_SHORTCUT=CommandOrControl+Shift+K
# Turn off the voice shortcut.
FREEDIVE_VOICE_SHORTCUT=off
FREEDIVE_OCR_LANG=eng+chi_sim
FREEDIVE_TESSERACT=/opt/homebrew/bin/tesseract
```

### Shortcuts

By default **Control+Space** puts the cursor into the pill, or gives the keyboard back to the app before. **Alt+Space** (Option+Space on a Mac) starts and stops listening. Both also bring back a hidden pill. If a key is taken, FreeDive tries the same key with Shift. These keys clash with some input methods and with the Windows window menu, so you can change them:

- `FREEDIVE_SHORTCUT` sets the pill shortcut and `FREEDIVE_VOICE_SHORTCUT` sets the voice shortcut.
- Use [Electron accelerator](https://www.electronjs.org/docs/latest/api/accelerator) names joined with `+`, such as `Alt+F1`, `F9` or `CommandOrControl+Shift+K`.
- List several, separated by commas, and FreeDive uses the first free one.
- Use `off` to turn a shortcut off.

The **System & permission check** shows which shortcuts are active, or says when none of yours could be used.

## Linux on Wayland

FreeDive controls Linux desktops through X11. Wayland, the default on most new distributions, does not let one app move the pointer or press keys in other apps' windows. FreeDive therefore refuses to control a Wayland desktop instead of sending input that would only reach some windows. A window opens there instead of the pill and says why, and AI apps get the same answer.

To check your session, run `echo $XDG_SESSION_TYPE` in a terminal. It prints `x11` or `wayland`.

To control the desktop, sign out and pick an X11 session on the login screen if one is offered. It is usually listed as **Xorg** or **X11**, for example **Plasma (X11)**. Recent GNOME releases no longer include an X11 session. On those systems, use a desktop that runs on X11, such as Xfce, MATE or Cinnamon.

## Optional speech pack

Click the logo in the pill, then **Download · 134 MB** under **Voice**. FreeDive fetches the English and Mandarin model (about 134 MB), checks its pinned SHA-256 and unpacks it. Nothing else has to be installed: it uses the `curl` and `tar` of your system if they can do the job and its own code if not. If an installation was interrupted, run it again and it repairs itself.

You can also use a launcher under the same account that runs FreeDive. Restart the app after installing from a launcher.

| System | Command or shortcut |
| --- | --- |
| macOS | In Terminal, run `"/Applications/FreeDive.app/Contents/Resources/install-voice.command"` |
| Windows | **Start → FreeDive → Install offline speech** or run `"%LOCALAPPDATA%\Programs\FreeDive\install-voice.cmd"` in Command Prompt |
| Debian package | `/opt/free-dive/install-voice` |
| Portable Linux | `./install-voice` inside the extracted directory |

To transfer a model offline, pass the path of the original `.tar.bz2` archive as the first argument to the launcher. The [model name and checksum](../desktop/speech.mjs) must match the bundled version. The default model directory is inside `.cache/free-dive` in your home folder. To use an existing extracted model, set `FREEDIVE_ASR_DIR` to its directory before launch. Unset this override to use the in-app downloader.

## Build from source

Use a clean checkout, Node.js 22.12 or newer and npm 10 or newer. From the project root, run `npm ci` and `npm test`.

One command builds one installer. The [installer script](../tools/build-installers.mjs) downloads the pinned official Electron 45.7.0 build and checks it against Electron's published checksums. For a different OS or CPU than the build machine, [fetch-native.mjs](../tools/fetch-native.mjs) downloads that target's Koffi and Sherpa ONNX binaries and checks each one against the integrity hash in `package-lock.json`. Append `--check` to run only the checks. To use an Electron ZIP you already have, pass its path after the target. Completed packages and matching SHA-256 files appear under `out/`.

| Target | Build on | Host tools | Command |
| --- | --- | --- | --- |
| `darwin-arm64`, `darwin-x64` | macOS | `ditto`, `plutil`, `codesign`, `pkgbuild`, `hdiutil` (all built in) | `npm run package:installer -- darwin-arm64` |
| `win32-x64`, `win32-arm64` | Linux or macOS | `unzip` and NSIS (`apt install nsis` or `brew install makensis`) | `npm run package:installer -- win32-x64` |
| `linux-x64`, `linux-arm64` | Linux | `unzip` and `dpkg-deb` | `npm run package:installer -- linux-arm64` |

The builder runs the packaged runtime as a smoke test only when the build machine has the target's OS and CPU. Cross builds print a notice and skip that step. On macOS the PKG is written first. The builder tries the disk image several times, because macOS can be busy with the new files. If it still fails, the PKG remains available. On a build server, where `CI` is set, that counts as an error. Set `FREEDIVE_SKIP_DMG=1` to skip the disk image.

The portable Linux archive uses the Electron installed in `node_modules`, so build it on the Linux CPU you are targeting:

```sh
npx install-electron
npm run package:linux
(cd out && sha256sum -c free-dive-linux-*.tar.gz.sha256)
```

The portable builder checks the installed Electron version against the manifest and lockfile. It normalizes archive ordering, timestamps and ownership. It also exercises the speech launcher against a temporary model directory without downloading a model.

The MCP server has two small packages of its own, `free-dive-mcp.tgz` for `npx` and `free-dive.mcpb` for Claude Desktop. `node tools/build-mcp.mjs` writes both to `out/` in under a second.

**Releases.** Pushing a tag such as `v0.8.0` runs the [release workflow](../.github/workflows/release.yml). It runs the unit tests on a Mac, builds all six targets on GitHub Actions, [tries five of them](#what-we-checked-for-060) on fresh machines, writes `SHA256SUMS.txt` and opens a draft release for review. Nothing is published until you publish the draft. To build and check without a release, start the workflow by hand. Only then it also tries Apple silicon, because GitHub often has no such machine for hours, and a run that gets none counts as failed. You can also try that installer on a Mac of your own. The **pictures** files show what the machines had on their screens.

The public package excludes `tools/internal-decisions.mjs`, test profiles and project `.env` files. To use Jev with the current source build of the app, start it with `FREEDIVE_DUAL_DECIDER=jev` and a personal `TYPESAFE_API_KEY` or `JEV_API_KEY`. Use `FREEDIVE_GOAL_DECIDER=jev` separately for OCR verification. Both use [TypeSafe System One](https://docs.typesafe.ai/introduction/quickstart) directly. The installed app never uses the planner's proxy token for Jev. Do not embed a key in a package.

### What goes into a package

All builds use the [same file list](../tools/stage-app.mjs). Update it when adding runtime files. Dependencies include Koffi, Sherpa ONNX and the target's native bindings. Every package includes FreeDive's `LICENSE` and `NOTICE`. Third-party license texts include the [Apache license](../tools/licenses/Apache-2.0.txt) and [ONNX Runtime notice](licenses/onnxruntime.txt). Build from trusted, clean dependencies. Version checks alone cannot detect modified installed binaries.

The list excludes project environment files, profiles, recordings, tests and speech models. Keep credentials outside the checkout and distribute only the intended artifacts and checksum files. Mac and Linux builders load the native dependencies using the staged Electron executable. Test the extracted or installed app away from the checkout. Follow the [isolated display checks](testing.md) for tests that move the pointer or send keystrokes.
