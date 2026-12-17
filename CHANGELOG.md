# Changelog

FreeDive is a fork of [Open Skydive](https://github.com/Valen-Team/open-skydive) 0.4.0 (commit `cc2df15`). This file lists what FreeDive changes. For earlier history, see the Open Skydive repository.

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

### Name and identity

- Renamed to FreeDive with a new icon. Bundle id `io.github.lusknchars.free-dive`, Debian package `free-dive`, MCP command `free-dive-mcp`.
- Settings use the `FREEDIVE_` prefix. Old `SKYDIVE_*` names in `.env` files and launchers are still read; a `FREEDIVE_*` value wins when both are set.
- An Open Skydive speech pack in `~/.cache/open-skydive` is reused instead of downloaded again.
- MCP tools are renamed from `skydive_*` to `freedive_*` (`freedive_observe`, `freedive_locate`, `freedive_decide`, `freedive_act`, `freedive_annotate`, `freedive_stop`).
- Added `NOTICE` with attribution to Open Skydive. Every package includes it.
