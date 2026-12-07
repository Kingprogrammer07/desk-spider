# Strict Engineering Rules — Desk Spider Pet

All coding agents operating in this repository MUST follow these invariants strictly to prevent regressions across the Rust Win32 host, Three.js WebGL2 engine, Blender 3D asset pipeline, and Tamagotchi lifecycle state.

## 1. Build, Toolchain & Runtime Discipline

- **Never test release builds via raw `cargo build --release`.** It skips Tauri's `custom-protocol` asset embedding and leaves WebView2 loading a missing dev URL. Always run `npx tauri build` (or `npx tauri build --no-bundle` when verifying binaries only).
- **Kill running instances before building.** Before `npx tauri build`, terminate any active `desk-spider-pet` process (`Get-Process -Name "desk-spider-pet" -ErrorAction SilentlyContinue | Stop-Process -Force`) or linking fails on Windows.
- **Cargo PATH on Windows.** Ensure `$env:USERPROFILE\.cargo\bin` is prepended to `PATH` when running `cargo` in fresh shells.
- **Multi-entry Vite bundle.** Preserve both HTML entries in `vite.config.ts` (`index.html` for transparent desktop overlay, `control.html` for Terrarium UI) and never remove `public/models/*.glb` (Vite copies `public/` into `dist/`).

## 2. Cross-Layer Schema & User Data Safety

- **1:1 Rust <-> TypeScript Contract.** Any field or enum variant added/modified in `src/shared/types.ts` (`PetProfile`, `AppConfig`, `DailyCareState`, `EggSacRecord`, `SpiderSpeciesId`, `LifeStage`, `PetMood`, `CareActionKind`, `InteractiveMode`) MUST match `src-tauri/src/settings.rs` and `src-tauri/src/overlay.rs` identically (`camelCase` struct fields, `snake_case` enums).
- **Backwards-Compatible Config Migration.** Every new field added to `AppConfig`, `PetProfile`, or `EggSacRecord` in `src-tauri/src/settings.rs` MUST declare `#[serde(default = ...)]` and safe bounds clamping inside `sanitize_config()`. Existing `%APPDATA%\DeskSpiderPet\config.json` files from earlier versions MUST deserialize cleanly without resetting levels, bugs eaten, or molts.
- **Never touch real user `%APPDATA%\DeskSpiderPet\config.json` in tests or scripts.** All persistence tests MUST write only to temporary paths.

## 3. Win32 Overlay, Input & Privacy Invariants

- **Never break desktop click-through.** While `InteractiveMode::Passive`, the overlay window MUST keep `set_ignore_cursor_events(true)` and `WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_NOREDIRECTIONBITMAP | WS_EX_NOACTIVATE` (`overlay.rs`).
- **Keep safety fallbacks intact.** Never remove `WindowEvent::Focused(false)` auto-revert to `InteractiveMode::Passive`, nor `Esc` / right-click / HUD-click exit handlers in `src/overlay/main.ts`. If `Pet`/`Laser`/`Bait` sticks while unfocused, Windows desktop input locks up.
- **Preserve WebView audio flags.** Keep `additional_browser_args("--autoplay-policy=no-user-gesture-required")` in `overlay.rs` and `tauri.conf.json` so Web Audio clicks/trills play on click-through overlays without user gesture blocking.
- **Fullscreen detection precision.** `win32_tracker.rs` MUST hide only on `QUNS_RUNNING_D3D_FULL_SCREEN` or `QUNS_PRESENTATION_MODE` (or full-monitor window cover). Never hide on `QUNS_BUSY` alone (triggered by Windows Focus Assist).
- **Strict privacy guarantee.** Input vibration (`GetLastInputInfo`) and luminance flash detection (`screen_watch.rs`) MUST remain ephemeral / RAM-only counters. Never record keystrokes, window titles, OCR text, or screenshots to disk.

## 4. Coordinate Frames & 3D WebGL2 Pipeline (`src/engine/`)

- **Win32 vs Three.js Y-axis contract.** Win32 screen coordinates are top-down (`y = 0` at top). The Three.js orthographic overlay camera (`src/overlay/main.ts`) is bottom-up (`+Y` up, `z = 0` shadow plane). Window ledges, cursor coords, flashes, and web anchors MUST be converted consistently via `screenH - y` in `WindowWorld` / `overlay/main.ts`.
- **GLB Orientation Contracts (Do NOT change one side alone):**
  - **Spiders (`public/models/{jumping,wolf,black_widow}.glb`):** Exported in Blender with **`-Y` forward, `+X` left, `+Z` up** (`export_yup=True`). `src/engine/glbSpiderRig.ts` aligns them via `Euler(Math.PI * 0.5, 0, Math.PI * 0.5, 'ZYX')` into `+X` forward, `+Y` left, `+Z` up. Required NLA tracks: `Idle`, `Walk`, `Pounce`, `Groom`, `HappyDance`, `CurlSleep`.
  - **Insects (`public/models/insect_*.glb`):** Exported in Blender with **`+X` forward, `+Y` left, `+Z` up** (`export_yup=True`). `src/engine/insects.ts` aligns them via `rotation.x = Math.PI * 0.5`.
- **SkinnedMesh Cloning & Shared Disposal:**
  - Always clone GLTF scenes with `SkeletonUtils.clone()`, NOT `Object3D.clone()`.
  - Always set `castShadow = true`, `frustumCulled = false`, and `userData.sharedAsset = true` on cloned `.glb` meshes (`SkinnedMesh` culling causes spiders to vanish near screen borders).
  - Never call `.geometry.dispose()` or `.material.dispose()` on `userData.sharedAsset === true` meshes in `insects.ts` or `glbSpiderRig.ts`, or removing one entity corrupts shared GPU buffers for the entire species.
- **Headless / Vitest Guard:** Tests run in Node without `window`, `document`, `fetch`, or WebGL2. Keep synchronous procedural fallback working cleanly when `loadCachedGlb` returns `null` and guard `document` / `AudioContext` access (`typeof window === 'undefined'`).

## 5. Physics, Gameplay & Blender Export Rules

- **Progressive Webs & Physics (`webPhysics.ts`, `spiderAI.ts`, `insects.ts`):**
  - Spiders weave webs progressively (`WEAVE_WEB` -> `layRadialSpoke` / `laySpiralSegment`), never spawning full webs instantaneously on autonomous AI triggers.
  - Trapped insects MUST detach immediately whenever `!webs.hasIntactSilkAt(...)`.
- **Daily Progression Gating (`settings.rs`):** Keep calendar-day growth caps (`daily.feeds_today`, `rituals_completed >= 2`) intact unless `config.sandbox_growth == true`.
- **Blender Asset Normalization (`scripts/normalize_sketchfab.py`):**
  - Clear parent transforms (`CLEAR_KEEP_TRANSFORM` + `transform_apply`) before resizing/splitting meshes, and strip Sketchfab `Icosphere` / pedestal (`Cylinder001`) / watermark text (`1catalogue`) helpers.
  - When updating `wolf_spider_rigged_-_rabidosa_rabida.glb`, derive upright `Idle` / pose clips from **`Spider walking` frame 1**, NEVER `ArmatureAction` (which is inverted upside-down in `-Z`).
  - When splitting wing halves, delete opposite vertices via `bmesh.ops.delete` (never collapse vertices to origin).
  - Attribute all third-party models in `CREDITS.md` and preserve `BLENDSWAP_LICENSE.txt` and `Black Widow Rigged n' Ready.blend`.

## 6. UI Layout & CSS Guardrails (`src/control/`)

- Keep CSS grid containers safe against overflow on scaled Windows laptops (`grid-template-columns: minmax(0, ...)`, `min-width: 0` on flex/grid children and `<select>`/`<input>`).
- When capturing `Desk Spider Pet — Terrarium` screenshots on Windows via `PrintWindow(hwnd, hdc, 2)`, call `SetProcessDPIAware()` first so High-DPI windows are not cropped.

## 7. Mandatory Verification Gate (After Final Edit)

Never report work complete until ALL relevant gates pass **after your final code/asset edit**:

1. `npm run typecheck` -> `0` errors.
2. `npx vitest run` -> all tests in `tests/*.test.ts` pass (`0` failures/skips).
3. `cargo test --manifest-path src-tauri/Cargo.toml` -> all Rust tests pass.
4. `npx tauri build` -> exits `0` whenever Rust, `tauri.conf.json`, `public/`, or `src/` changed.
5. Visual verification (`read_file` on rendered Blender EEVEE PNG or live DPI-aware `PrintWindow` screenshot) whenever 3D models, materials, shaders, or UI CSS/DOM changed.
