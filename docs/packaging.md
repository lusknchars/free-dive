# Desktop packages

## Install FreeDive 0.5.0

Choose a file and its matching checksum under **Assets** on [GitHub Releases](https://github.com/lusknchars/free-dive/releases). The desktop packages include Electron, the native input driver and the speech recognition runtime. The practice canvas works offline with typed instructions. You can try it without an account, microphone, speech model or separate Node.js installation.

| System | Download | Install and launch |
| --- | --- | --- |
| Mac · Apple silicon (M1 and newer) | `FreeDive-0.5.0-mac-arm64.dmg` or `.pkg` | Drag **FreeDive** from the disk image into **Applications**, or run the package installer. Use one method. |
| Mac · Intel | `FreeDive-0.5.0-mac-x64.dmg` or `.pkg` | Same as above. |
| Windows · x64 | `FreeDive-0.5.0-windows-x64.exe` | Run under your own account. Launch from **Start → FreeDive**. Installs to `%LOCALAPPDATA%\Programs\FreeDive`. Uninstall from **Installed apps**. Also runs on Windows 11 on Arm through emulation. |
| Windows · Arm (Snapdragon and other Arm PCs) | `FreeDive-0.5.0-windows-arm64.exe` | Same as above, but native and faster on Arm. The installer refuses to run on x64 PCs. |
| Debian or Ubuntu · x64 | `free-dive_0.5.0_amd64.deb` | Open with your package manager. Launch from the applications menu or run `free-dive`. |
| Debian or Ubuntu · Arm64 (Raspberry Pi 5, Arm laptops) | `free-dive_0.5.0_arm64.deb` | Same as above. |
| Other Linux · x64 or Arm64, portable | `free-dive-linux-x64.tar.gz` or `free-dive-linux-arm64.tar.gz` | [Extract and launch](#portable-linux) as your regular desktop user. |

Not sure which Mac you have? Open **Apple menu → About This Mac**. "Chip: Apple M…" means Apple silicon, "Processor: Intel" means Intel. On Windows, open **Settings → System → About** and look at **System type**.

**Before opening a download**, get the matching checksum from `SHA256SUMS.txt` in the same release. Stop if the digest differs. A match detects corruption and mismatched files. It cannot establish the publisher's identity.

- On macOS, run `shasum -a 256 FreeDive-0.5.0-mac-arm64.pkg` and compare with the line in `SHA256SUMS.txt`.
- In Windows PowerShell, run `Get-FileHash .\FreeDive-0.5.0-windows-x64.exe -Algorithm SHA256`.
- On Linux, run `sha256sum -c --ignore-missing SHA256SUMS.txt`.

The Mac app has an ad hoc signature. It has no Developer ID signature or notarization, so the first launch needs **right-click → Open**. The Windows installers and Linux packages are unsigned, so Windows SmartScreen may ask you to confirm with **More info → Run anyway**. Keep OS security protections enabled. The standalone `free-dive.html` offers a local practice canvas in a browser.

After launch, follow [your first session](getting-started.md) or the [Chinese guide](getting-started.zh-CN.md) for offline speech, model connections and your first desktop action.

### What we checked for 0.5.0

We built the Apple silicon and Intel Mac packages on an Apple silicon Mac, verified their ad hoc signatures and disk images, and ran the bundled native runtime of the Apple silicon build. Windows and Linux Arm builds stage the matching native modules, which are checked against `package-lock.json` before packaging. The release workflow builds every target on GitHub Actions and runs the bundled runtime wherever the runner has the same CPU. Live desktop control on Windows has still not been verified on real hardware. Treat Windows control as experimental.

## Portable Linux

Use a glibc-based x64 or Arm64 desktop with the Electron system libraries and working Chromium sandbox support. In a fresh directory containing both downloads, run the following commands in order.

```sh
arch=$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/')
sha256sum -c --ignore-missing SHA256SUMS.txt
tar -xzf free-dive-linux-$arch.tar.gz
cd free-dive-linux-$arch
./free-dive
```

Keep the extracted files together. If your distribution blocks sandbox creation, check its user namespace and sandbox policy. The portable archive does not install libraries or alter system permissions.

## Desktop features

- **Linux input** requires an X11 session, libX11 and libXtst. On Wayland, see [Linux on Wayland](#linux-on-wayland). Linux input has been exercised on an isolated X11 display.
- **Mac input** requires Accessibility permission. Screen capture needs Screen Recording access. Only grant microphone access if using speech.
- **Windows input** has automated tests with simulated events. Live Windows installation and input are unverified. Treat Mac and Windows control as experimental. Start in **Guide only** with a test document.
- **Optional local OCR** requires Tesseract and the corresponding language data. FreeDive looks on PATH and in the usual install folders (Homebrew and MacPorts on macOS, `Program Files\Tesseract-OCR` on Windows). Set `FREEDIVE_TESSERACT` to the full path if it lives elsewhere. For English and Simplified Chinese, install both language packs and set `FREEDIVE_OCR_LANG=eng+chi_sim` in [your settings file](#settings-file).
- **Remote models** are optional. The current source opens with three choices: **Cloud AI** (paste one key for DeepSeek, OpenAI, Anthropic, Gemini, OpenRouter or another compatible service), **On this computer** (Ollama or LM Studio) or **No AI** (built-in offline commands). To change it later, use **Settings → Connect an AI model**. When available, system encryption can remember the key. For launch-time variables see [the configuration example](../.env.example). Remove any saved connection in the app before uninstalling if you want to clear it. The Windows uninstaller leaves user data and downloaded speech files in place.

## Settings file

Installed copies of FreeDive read optional settings from `settings.env` in the app's user folder. The file doesn't exist until you create it. The **System & permission check** in the app's settings shows the exact path.

| System | Location |
| --- | --- |
| macOS | `~/Library/Application Support/FreeDive/settings.env` |
| Windows | `%APPDATA%\FreeDive\settings.env` |
| Linux | `~/.config/FreeDive/settings.env` |

Write one setting per line and restart FreeDive afterwards. Only `FREEDIVE_` settings are read from this file. Put model keys in **Settings → Connect an AI model** instead, where system encryption can protect them. A variable set when the app is launched takes priority over the file.

```sh
# Use Ctrl+Shift+K (Command+Shift+K on a Mac) to show or hide the panel.
FREEDIVE_SHORTCUT=CommandOrControl+Shift+K
# Turn off the voice shortcut.
FREEDIVE_VOICE_SHORTCUT=off
FREEDIVE_OCR_LANG=eng+chi_sim
FREEDIVE_TESSERACT=/opt/homebrew/bin/tesseract
```

### Shortcuts

By default **Control+Space** shows or hides the panel and **Alt+Space** (Option+Space on a Mac) starts speaking. If a key is taken, FreeDive tries the same key with Shift. These keys clash with some input methods and with the Windows window menu, so you can change them:

- `FREEDIVE_SHORTCUT` sets the panel shortcut and `FREEDIVE_VOICE_SHORTCUT` sets the voice shortcut.
- Use [Electron accelerator](https://www.electronjs.org/docs/latest/api/accelerator) names joined with `+`, such as `Alt+F1`, `F9` or `CommandOrControl+Shift+K`.
- List several, separated by commas, and FreeDive uses the first free one.
- Use `off` to turn a shortcut off.

The **System & permission check** shows which shortcuts are active, or says when none of yours could be used.

## Linux on Wayland

FreeDive controls Linux desktops through X11. Wayland, the default on most new distributions, does not let one app move the pointer or press keys in other apps' windows. FreeDive therefore refuses to control a Wayland desktop instead of sending input that would only reach some windows. The practice canvas and offline speech still work.

To check your session, run `echo $XDG_SESSION_TYPE` in a terminal. It prints `x11` or `wayland`.

To control the desktop, sign out and pick an X11 session on the login screen if one is offered. It is usually listed as **Xorg** or **X11**, for example **Plasma (X11)**. Recent GNOME releases no longer include an X11 session. On those systems, use the practice canvas, or a desktop that runs on X11, such as Xfce, MATE or Cinnamon.

## Optional speech pack

Leave desktop control, then choose **Settings → Download speech pack**. The installer uses the bundled Electron runtime, `curl` and `tar` with bzip2 support. It fetches the English and Mandarin model (about 134 MB) and verifies its pinned SHA-256 before extraction. On Linux, install `curl`, `tar` and `bzip2` if missing. On Windows, check that `curl.exe` and `tar.exe` are on PATH.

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

The builder runs the packaged runtime as a smoke test only when the build machine has the target's OS and CPU. Cross builds print a notice and skip that step. On macOS the PKG is written first. If the DMG step fails, the PKG remains available. Set `FREEDIVE_SKIP_DMG=1` to skip the disk image.

The portable Linux archive uses the Electron installed in `node_modules`, so build it on the Linux CPU you are targeting:

```sh
npx install-electron
npm run package:linux
(cd out && sha256sum -c free-dive-linux-*.tar.gz.sha256)
```

The portable builder checks the installed Electron version against the manifest and lockfile. It normalizes archive ordering, timestamps and ownership. It also exercises the speech launcher against a temporary model directory without downloading a model.

**Releases.** Pushing a tag such as `v0.5.0` runs the [release workflow](../.github/workflows/release.yml). It builds all six targets on GitHub Actions, writes `SHA256SUMS.txt` and opens a draft release for review. Nothing is published until you publish the draft.

The public package excludes `tools/internal-decisions.mjs`, test profiles and project `.env` files. To use Jev with the current source build of the app, start it with `FREEDIVE_DUAL_DECIDER=jev` and a personal `TYPESAFE_API_KEY` or `JEV_API_KEY`. Use `FREEDIVE_GOAL_DECIDER=jev` separately for OCR verification. Both use [TypeSafe System One](https://docs.typesafe.ai/introduction/quickstart) directly. The installed app never uses the planner's proxy token for Jev. Do not embed a key in a package.

### What goes into a package

All builds use the [same file list](../tools/stage-app.mjs). Update it when adding runtime files. Dependencies include Koffi, Sherpa ONNX and the target's native bindings. Every package includes FreeDive's `LICENSE` and `NOTICE`. Third-party license texts include the [Apache license](../tools/licenses/Apache-2.0.txt) and [ONNX Runtime notice](licenses/onnxruntime.txt). Build from trusted, clean dependencies. Version checks alone cannot detect modified installed binaries.

The list excludes project environment files, profiles, recordings, tests and speech models. Keep credentials outside the checkout and distribute only the intended artifacts and checksum files. Mac and Linux builders load the native dependencies using the staged Electron executable. Test the extracted or installed app away from the checkout. Follow the [isolated display checks](testing.md) for tests that move the pointer or send keystrokes.
