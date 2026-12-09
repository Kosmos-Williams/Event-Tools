# Event Tools

[Русская версия](README.md) | **English**

Open-source Electron desktop installer (`EventToolsInstaller.exe`) and Lua client scripts for **Event Tools** — an administration & event-management helper for GTA San Andreas / SA-MP (MoonLoader on Windows, MonetLoader / NeoMLoader on Android).

- **Download & Project Page:** <https://arzcode.cc/eventtools>
- **PC Script Version:** `1.0.6.1` (`scripts/pc/eventtools.lua`)
- **Mobile Script Version:** `1.0.5.2` (`scripts/mobile/eventtools_mobile.lua`)

---

## Repository Contents

- `src/`, `build/`, `test/` — Open-source Electron installer for Windows (`EventToolsInstaller.exe`), with ECDSA P-256 manifest verification, origin pinning, and SHA-256 verification.
- `scripts/pc/eventtools.lua` — Clean Lua source of **Event Tools (PC)** for MoonLoader 0.26+ (`1.0.6.1`).
- `scripts/mobile/eventtools_mobile.lua` — Clean Lua source of **Event Tools Mobile** for MonetLoader / NeoMLoader (`1.0.5.2`).
- `scripts/EventTools/` — Default event presets (`events/*.json`), locations (`teleports.json`), skin database (`skins.json`), and default configuration templates.

---

## Features

- **Installer (`EventToolsInstaller.exe`):**
  - Automatically detects Arizona / SA-MP game directories via launcher config or bounded disk scan.
  - Verifies target path ASCII compatibility (required by MoonLoader / LuaJIT) and write permissions.
  - Verifies remote release manifests with **ECDSA P-256 (SHA-256, IEEE P1363)** against the pinned public key in `build/app.config.js`, enforces anti-rollback (`minVersion`, `minSeq`), and validates `SHA-256` + exact byte sizes.
  - Preserves existing user configs and backs up prior `eventtools.*` / `eventhelper.*` scripts to `moonloader/EventTools/backups/`.
- **In-Game Scripts (`eventtools.lua` / `eventtools_mobile.lua`):**
  - GUI configuration editor for `/eventmenu`, presets, `/smp` binder, and quick launch chains (`/aoapply`, `/aoquick`).
  - Built-in event protections (`antiGun`, `antiHp`, `antiArmour`, `antiDm`, `antiTk`, `antiUnfreeze`, `antiJetpack`, `Hot Potato`, `5v5 Teams`).
  - Event statistics, participant counting within the active arena radius, and opt-in event log export.

---

## Build & Installation

### Build Installer (`EventToolsInstaller.exe`)

Requirements: **Node.js 20+** (tested on Node 22) on Windows x64.

```bash
npm ci
npm test
npm run build
```

The unsigned portable Windows executable is created at `dist/EventToolsInstaller.exe`.

### Manual Script Installation (without `.exe`)

- **Windows (MoonLoader):** copy `scripts/pc/eventtools.lua` and `scripts/EventTools/` into `<game_dir>\moonloader\`.
- **Android (MonetLoader / NeoMLoader):** copy `scripts/mobile/eventtools_mobile.lua` and `scripts/EventTools/` into your game's `monetloader/` directory.

---

## Uninstallation

- **Installer:** delete the portable executable `EventToolsInstaller.exe` and (if present) its cached settings folder `%APPDATA%\event-tools-installer\`. No registry keys, Windows services, startup entries, or system files are created.
- **PC Script:** remove `<game_dir>\moonloader\eventtools.luac` (and/or `eventtools.lua`) and the folder `<game_dir>\moonloader\EventTools\`.
- **Mobile Script:** remove `<monetloader_dir>/eventtools_mobile.luac` (and/or `eventtools_mobile.lua`) and `<monetloader_dir>/EventTools/`.

---

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

- Event Tools **does not collect, store, or transmit any personal user data, analytics, or telemetry**.
- All network requests are strictly user-initiated to fetch public release files, configs, or skin metadata (`files.arzcode.cc`, `api.arztools.tech`), read public Google Sheets, or optionally send an in-game event report to `arizona-event.bothost.tech` (disabled by default, requires a user-supplied API key). Full details are in [PRIVACY.md](PRIVACY.md).

---

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **Committers and reviewers:** [Kosmos_Williams](https://github.com/Kosmos-Williams)
- **Approvers:** [Kosmos_Williams](https://github.com/Kosmos-Williams)
- **Privacy policy:** [PRIVACY.md](PRIVACY.md)
- **Security policy:** [SECURITY.md](SECURITY.md)

All official signed Windows binaries are built exclusively via GitHub Actions from this public repository (no local unsigned developer builds are submitted for signing).

---

## License

[GNU GPL v3.0](LICENSE) (`GPL-3.0-only`) — derivative works and redistributed builds must preserve attribution and remain open-source under the same license.
