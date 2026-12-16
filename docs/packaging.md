# Desktop packages

## Install Open Skydive 0.4.0

Choose a file and its matching checksum under **Assets** on [GitHub Releases](https://github.com/Valen-Team/open-skydive/releases). Check that the release is **v0.4.0**, especially for the portable Linux archive, which has no version in its name. The desktop packages include Electron, the native input driver and the speech recognition runtime. The practice canvas works offline with typed instructions. You can try it without an account, microphone, speech model or separate Node.js installation.

| System | Download | Install and launch |
| --- | --- | --- |
| Apple silicon Mac | `Open-Skydive-0.4.0-mac-arm64.dmg` or `Open-Skydive-0.4.0-mac-arm64.pkg` | Drag **Open Skydive** from the mounted disk image into **Applications**, or run the package installer. Use one method. |
| Windows x64 | `Open-Skydive-0.4.0-windows-x64.exe` | Run under your own account. Launch from **Start → Open Skydive**. The installer writes to `%LOCALAPPDATA%\Programs\Open Skydive`. Use **Installed apps** or the Start menu shortcut to uninstall. |
| Debian or Ubuntu x64 | `open-skydive_0.4.0_amd64.deb` | Open with your package manager. Launch from the applications menu or run `open-skydive`. |
| Linux x64, portable | `open-skydive-linux-x64.tar.gz` | [Extract and launch](#portable-linux) as your regular desktop user. |

**Before opening a download**, get the matching `.sha256` file from the same release. Run the appropriate check in the download directory. Stop if the digest differs. A match detects corruption and mismatched files. It cannot establish the publisher's identity.

- On macOS, run `shasum -a 256 -c Open-Skydive-0.4.0-mac-arm64.pkg.sha256`. For the disk image, substitute `.dmg.sha256` for `.pkg.sha256`.
- In Windows PowerShell, compare the hash from `Get-FileHash .\Open-Skydive-0.4.0-windows-x64.exe -Algorithm SHA256` with the first field from `Get-Content .\Open-Skydive-0.4.0-windows-x64.exe.sha256`.
- On Linux, run `sha256sum -c open-skydive_0.4.0_amd64.deb.sha256` or use the portable command below.

The Mac app has an ad hoc signature. It has no Developer ID signature or notarization. The installers and Linux archive are unsigned. Keep OS security protections enabled if a download is blocked. The standalone `open-skydive.html` offers a local practice canvas in a browser.

After launch, follow [your first session](getting-started.md) or the [Chinese guide](getting-started.zh-CN.md) for offline speech, model connections and your first desktop action.

### What we checked for 0.4.0

We verified the Mac disk image and ran the app extracted from the PKG using a test profile. Both Linux packages ran on an isolated X11 display. Those tests covered the setup flow, practice canvas, annotations and Moon Beat. We checked the Windows archive and x64 binaries without running the installer on Windows. These checks did not install anything system-wide or verify native control on a Mac or Windows desktop.

## Portable Linux

Use a glibc-based x64 desktop with the Electron system libraries and working Chromium sandbox support. In a fresh directory containing both downloads, run the following commands in order.

```sh
sha256sum -c open-skydive-linux-x64.tar.gz.sha256
tar -xzf open-skydive-linux-x64.tar.gz
cd open-skydive-linux-x64
./open-skydive
```

Keep the extracted files together. If your distribution blocks sandbox creation, check its user namespace and sandbox policy. The portable archive does not install libraries or alter system permissions.

## Desktop features

- **Linux input** requires X11, libX11 and libXtst. Use the canvas on Wayland. Linux input has been exercised on an isolated X11 display.
- **Mac input** requires Accessibility permission. Screen capture needs Screen Recording access. Only grant microphone access if using speech.
- **Windows input** has automated tests with simulated events. Live Windows installation and input are unverified. Treat Mac and Windows control as experimental. Start in **Guide only** with a test document.
- **Optional local OCR** requires Tesseract on the application's PATH and the corresponding language data. For English and Simplified Chinese, install both language packs and set `SKYDIVE_OCR_LANG=eng+chi_sim` before launch.
- **Remote models** are optional. The current source opens with a DeepSeek Vision key field and a choice of Single or Dual. For other providers, use **More settings → Model connection**. From the practice canvas, choose **Settings → Model connection**. When available, system encryption can remember the key. For launch-time variables see [the configuration example](../.env.example). Remove any saved connection in the app before uninstalling if you want to clear it. The Windows uninstaller leaves user data and downloaded speech files in place.

## Optional speech pack

Leave desktop control, then choose **Settings → Download speech pack**. The installer uses the bundled Electron runtime, `curl` and `tar` with bzip2 support. It fetches the English and Mandarin model (about 134 MB) and verifies its pinned SHA-256 before extraction. On Linux, install `curl`, `tar` and `bzip2` if missing. On Windows, check that `curl.exe` and `tar.exe` are on PATH.

You can also use a launcher under the same account that runs Open Skydive. Restart the app after installing from a launcher.

| System | Command or shortcut |
| --- | --- |
| macOS | In Terminal, run `"/Applications/Open Skydive.app/Contents/Resources/install-voice.command"` |
| Windows | **Start → Open Skydive → Install offline speech** or run `"%LOCALAPPDATA%\Programs\Open Skydive\install-voice.cmd"` in Command Prompt |
| Debian package | `/opt/open-skydive/install-voice` |
| Portable Linux | `./install-voice` inside the extracted directory |

To transfer a model offline, pass the path of the original `.tar.bz2` archive as the first argument to the launcher. The [model name and checksum](../desktop/speech.mjs) must match the bundled version. The default model directory is inside `.cache/open-skydive` in your home folder. To use an existing extracted model, set `SKYDIVE_ASR_DIR` to its directory before launch. Unset this override to use the in-app downloader.

## Build from source

Use a clean checkout, Node.js 22.12 or newer, npm with optional dependencies enabled, and a temporary filesystem that permits execution. From the project root, run `npm ci` and `npm test`. For each installer, place the matching [official Electron 45.7.0 ZIP](https://github.com/electron/electron/releases/tag/v45.7.0) in the checkout or pass an absolute path. Leave the ZIP compressed.

The public package excludes `tools/internal-decisions.mjs`, test profiles and project `.env` files. To use Jev with the current source build of the app, start it with `SKYDIVE_DUAL_DECIDER=jev` and a personal `TYPESAFE_API_KEY` or `JEV_API_KEY`. Use `SKYDIVE_GOAL_DECIDER=jev` separately for OCR verification. Both use [TypeSafe System One](https://docs.typesafe.ai/introduction/quickstart) directly. The installed app never uses the planner's proxy token for Jev. Do not embed a key in a package.

The [installer script](../tools/build-installers.mjs) checks host tools, application files, native dependency versions and the ZIP digest pinned by the installed Electron package. Append `--check` after the ZIP to run these checks alone. Completed packages and matching SHA-256 files appear under `out/`.

### Apple silicon Mac

Use macOS with `ditto`, `plutil`, `codesign` and `pkgbuild`. The builder verifies the app's ad hoc signature and writes the PKG first. It then tries to create and verify a DMG with `hdiutil`. If that step fails, the PKG remains available. Set `SKYDIVE_SKIP_DMG=1` to skip the disk image.

```sh
npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip --check
npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip
```

### Windows x64 from Linux

Use Linux with `unzip` and NSIS (`makensis`). Keep the host's dependencies intact. Install the Windows packages into a separate directory using an npm version that supports `--os` and `--cpu`. The override points at the directory containing `@koromix/koffi-win32-x64` and `sherpa-onnx-win-x64`.

```sh
win_build=$(mktemp -d)
cp package.json package-lock.json "$win_build/"
npm ci --prefix "$win_build" --ignore-scripts --include=optional --os=win32 --cpu=x64
SKYDIVE_NATIVE_MODULES="$win_build/node_modules" npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip --check
SKYDIVE_NATIVE_MODULES="$win_build/node_modules" npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip
```

The cross-build checks files and produces an NSIS installer. Test installation, launch, input, speech and uninstall on Windows before relying on this build.

### Linux x64

Use a glibc host with `unzip` and `dpkg-deb` for the Debian package. For the portable archive, use GNU tar, gzip and the installed Linux Electron distribution.

```sh
npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip --check
npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip
npx install-electron
npm run package:linux
(cd out && sha256sum -c open-skydive-linux-x64.tar.gz.sha256)
```

The portable builder checks the installed Electron version against the manifest and lockfile. It normalizes archive ordering, timestamps and ownership. It also exercises the speech launcher against a temporary model directory without downloading a model.

### What goes into a package

All four builds use the [same file list](../tools/stage-app.mjs). Update it when adding runtime files. Dependencies include Koffi, Sherpa ONNX and the target's native bindings. Third-party license texts include the [Apache license](../tools/licenses/Apache-2.0.txt) and [ONNX Runtime notice](licenses/onnxruntime.txt). Build from trusted, clean dependencies. Version checks alone cannot detect modified installed binaries.

The list excludes project environment files, profiles, recordings, tests and speech models. Keep credentials outside the checkout and distribute only the intended artifacts and checksum files. Mac and Linux builders load the native dependencies using the staged Electron executable. Test the extracted or installed app away from the checkout. Follow the [isolated display checks](testing.md) for tests that move the pointer or send keystrokes.
