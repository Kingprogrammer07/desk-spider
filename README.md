<div align="center">

# Desk Spider Pet

**Interactive 3D Desktop Spider Companion & Virtual Pet for Windows 10 / 11**  
Built with **Tauri v2**, **Rust (Win32 API)**, and **Three.js (WebGL2)** — offline-first, click-through, and privacy-respecting.

> **Language / Til:** **English** | [O‘zbekcha (README.uz.md)](./README.uz.md)

[![Windows 10/11](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D6?logo=windows&logoColor=white)](https://github.com/Kingprogrammer07/desk-spider/releases)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![Three.js WebGL2](https://img.shields.io/badge/Three.js-WebGL2-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Creator Telegram](https://img.shields.io/badge/Creator-%40java__strong-26A5E4?logo=telegram&logoColor=white)](https://t.me/java_strong)

<br/>

![Desk Spider Pet — Live 3D Desktop Companion, PlayZone Boundary & Corner Webs](./docs/demo.gif)

</div>

---

## Why Desk Spider Pet?

Unlike flat 2D sprite overlays, **Desk Spider Pet** runs real rigged 3D spider models with 8-leg procedural inverse kinematics (`coxa`, `femur`, `tibia`, `tarsus`), elastic Verlet silk physics, Win32 window awareness, and Tamagotchi care progression right on top of your Windows desktop.

- **Click-Through & Non-Intrusive:** Mouse clicks pass straight through the overlay into your apps, and spiders move away from where you are typing.
- **Play Boundary (`PlayZone`):** Draw a custom rectangle anywhere on your monitor to fence spiders, insects, webs, and corner retreats out of your editor or browser.
- **Offline & Private:** No account, no telemetry, no keystroke logging, and no screenshots captured.

---

## How to Install (Windows 10 / 11)

### Option 1: One-Click Installer (Recommended)

1. Go to [GitHub Releases](https://github.com/Kingprogrammer07/desk-spider/releases) and download the latest `Desk Spider Pet_<version>_x64-setup.exe`.
2. Double-click the `.exe` installer and finish setup.
   - *Note:* Because open-source builds are currently unsigned, Windows SmartScreen may show a warning—click **More info -> Run anyway**.
3. Desk Spider Pet starts minimized to the **Windows System Tray** (spider icon near your clock). Press **`Ctrl+Alt+O`** or right-click the tray icon to open **Terrarium**.

### Option 2: Upgrade Safely Without Losing Progress

To upgrade to a newer version, simply close the running app from the Tray (**Quit**) and run the new `.exe` installer (or pull and rebuild from source). All saved progress is preserved automatically inside `%APPDATA%\DeskSpiderPet\`:

| File / Folder | Saved Data |
| --- | --- |
| `config.json` | Spiders, levels, XP, trust tiers, personality traits, diary entries, lineage, egg sacs, and `PlayZone` bounds |
| `assistant.json` | Pomodoro work/break durations and reminders |
| `album/` | Portrait PNG snapshots captured inside Terrarium's 3D studio (up to 500) |
| `ai/` | Windows DPAPI-encrypted API keys and optional per-spider chat history |

New fields automatically populate backwards-compatible defaults, and malformed manual edits are safely backed up to `config.json.corrupt` instead of resetting your colony.

---

## How to Use (Step-by-Step Guide)

### 1. Open the Terrarium Control Panel
Press **`Ctrl+Alt+O`** (or click the Tray icon) to manage your spiders, switch between **Dark** (default) and **Silk Morning** themes, choose **Uzbek / English / Russian**, or spawn up to **5 spiders**.

![Desk Spider Pet — Terrarium Control Panel](./docs/terrarium.png)

### 2. Feed, Pet & Play
- **Petting (`Ctrl+Alt+P`):** Turn on petting mode and gently stroke your spider to raise trust and affection (or click an egg sac to warm it!). Press **`Esc`** or right-click anytime to return to normal click-through desktop use.
- **Drop Bugs (`Ctrl+Alt+F`):** Spawn a fruit fly, mosquito, moth, or glowing firefly—or use **Hand feeding** to place treats directly near a spider or web.
- **Laser Toy (`Ctrl+Alt+L`):** Lead curious spiders across your desktop or inside their playpen.
- **Call Spiders (`Ctrl+Alt+C`):** Once a spider's trust reaches **Curious** (`40+`), calling brings it over to your cursor. At **Close friend** (`80+`), bonded spiders climb onto your stationary mouse cursor for a ride.

### 3. Keep Spiders Inside a Custom Boundary (`PlayZone`)
1. Open **Terrarium** and click **Set boundary** (or select **Set play boundary** in the Tray menu).
2. Drag any rectangle (`>= 140 × 120 px`) on your screen.
3. All spiders, autonomous bugs, corner webs, and retreats stay strictly inside that enclosure. Click **Clear boundary** whenever you want full-screen freedom again.

### 4. Watch Corner Webs & Species Retreats
- **Black Widow (*Latrodectus mactans*):** Weaves multi-strand corner sheet/tangle webs with elastic `Verlet` silk across unobstructed screen corners, window gaps, or `PlayZone` corners, and wraps trapped prey.
- **Jumping Spider (*Habronattus coecatus*):** Active daytime hunter that stalks and pounces insects and rests in a corner silken hammock tent.
- **Wolf Spider (*Rabidosa rabida*):** Fast nocturnal runner that rests in a corner burrow nook and carries egg behavior true to species.
- **Satiety & Low Resource Use:** After 1–2 meals spiders get full, autonomous insect spawning pauses (`liveCap = 0`), and rendering scales down to `30` / `10` / `4` FPS.

### 5. Egg Sacs, Family Tree & 3D Photo Studio
- Raise a spider to **Adult** (Level 6+, `70%+` affection) and click **Lay egg sac** (or let mothers choose a sheltered corner spot).
- Eggs incubate at `25%` + `28%/day`, boosted up to `2x/day` by warming them in **Petting mode**. Hatching creates a new-generation spiderling inheriting blended traits and following its mother!
- Open **Take photo** in Terrarium to snap PNG portraits cleanly from the 3D preview podium (`%APPDATA%\DeskSpiderPet\album\`).

### 6. Optional AI Chat & Focus Timer
- **AI Chat:** Enable optional conversation inside Terrarium with **Google Gemini** (`gemini-3.8-flash`), **OpenAI** (`gpt-6.2-astra`), **Anthropic** (`claude-opus-5`), or **Local Ollama** (`llama3.2` on `http://127.0.0.1:11434`, offline without API key). Keys stay DPAPI-encrypted on disk, and only typed chat text + spider persona are sent.
- **Pomodoro Helper:** Configure focus/break intervals (`25/5`, etc.) and personal reminders directly inside Terrarium.

---

## Keyboard Shortcuts Reference

| Shortcut | Action |
| --- | --- |
| `Ctrl+Alt+O` | Open Terrarium control panel |
| `Ctrl+Alt+S` | Show / hide desktop spider overlay |
| `Ctrl+Alt+L` | Toggle Laser toy mode |
| `Ctrl+Alt+P` | Toggle Petting mode |
| `Ctrl+Alt+F` | Drop a random insect |
| `Ctrl+Alt+C` | Call trusting spiders (`40+` trust) |
| `Esc` / Right-click | Exit active interactive mode back to click-through |

---

## Build from Source & Contribute

### Windows Prerequisites
- **Windows 10 / 11** (WebView2 Runtime)
- **Node.js 22+** (`npm`)
- **Rust toolchain** (`rustup` / `cargo`) + **Microsoft C++ Build Tools** (MSVC)

```powershell
# Install dependencies & run checks
npm ci
npm run typecheck
npx vitest run
cargo test --manifest-path src-tauri/Cargo.toml

# Run in development mode
npm run tauri dev

# Build standalone Windows .exe and NSIS installer (close running instance first)
Get-Process -Name "desk-spider-pet" -ErrorAction SilentlyContinue | Stop-Process -Force
npx tauri build
```

Output installers are placed in `src-tauri/target/release/bundle/nsis/Desk Spider Pet_<version>_x64-setup.exe`.

---

## Architecture Overview

```mermaid
flowchart TB
    Win32["src-tauri/src/win32_tracker.rs<br/>Cursor, Window rects, Caret rect, Fullscreen"] -->|60/20 Hz snapshot| Overlay["src/overlay/main.ts<br/>WebGL2 Orthographic Scene"]
    Overlay --> AI["src/engine/spiderAI.ts + playZone.ts"]
    AI --> Webs["src/engine/webPhysics.ts + webSites.ts"]
    AI --> Homes["src/engine/homeRetreat3d.ts"]
    Overlay --> Insects["src/engine/insects.ts"]
    Settings["src-tauri/src/settings.rs<br/>Authoritative merge + config.json"] <-->|"Tauri IPC"| Control["src/control/main.ts<br/>Dark/Light Terrarium + Studio Preview"]
    Control <-->|"DPAPI + TLS / 127.0.0.1"| AIChat["src-tauri/src/ai/"]
```

Read [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md) before opening a pull request.

---

## Creator, Credits & License

- **Creator:** [https://t.me/java_strong](https://t.me/java_strong)
- **Repository:** [https://github.com/Kingprogrammer07/desk-spider](https://github.com/Kingprogrammer07/desk-spider)
- **Source Code License:** [MIT License](./LICENSE)
- **3D Assets:** Shipped `.glb` and `.blend` assets keep their individual open licenses (`CC0`, `CC BY 4.0`, `CC BY-SA 4.0`, and `CC BY-NC` for `jumping.glb`). See [CREDITS.md](./CREDITS.md), [BLENDSWAP_LICENSE.txt](./BLENDSWAP_LICENSE.txt), and [docs/RELEASE.md](./docs/RELEASE.md) before commercial distribution.
