# Strict Engineering Rules — Desk Spider Pet

All coding agents operating in this repository MUST follow these invariants strictly to prevent regressions across the Rust Win32 host, Three.js WebGL2 engine, Blender 3D asset pipeline, AI/album security boundaries, and Tamagotchi lifecycle state.

## 1. Build, Toolchain & Runtime Discipline

- **Never test release builds via raw `cargo build --release`.** It skips Tauri's `custom-protocol` asset embedding and leaves WebView2 loading a missing dev URL. Always run `npx tauri build` (or `npx tauri build --no-bundle` when verifying binaries only).
- **Kill running instances before building.** Before `npx tauri build`, terminate any active `desk-spider-pet` process (`Get-Process -Name "desk-spider-pet" -ErrorAction SilentlyContinue | Stop-Process -Force`) or linking fails on Windows.
- **Cargo PATH on Windows.** Ensure `$env:USERPROFILE\.cargo\bin` is prepended to `PATH` when running `cargo` in fresh shells.
- **Multi-entry Vite bundle.** Preserve both HTML entries in `vite.config.ts` (`index.html` for transparent desktop overlay, `control.html` for Terrarium UI) and never remove `public/models/*.glb` (Vite copies `public/` into `dist/`).

## 2. Cross-Layer Schema & User Data Safety

- **1:1 Rust <-> TypeScript Contract.** Any field or enum variant added/modified in `src/shared/types.ts` (`PetProfile` including `homeXNorm`/`homeYNorm`, `AppConfig` including `quietHours`/`focusMinutes`/`breakMinutes`/`assistantOverlay`/`aiSaveHistory`/`playZone`, `PlayZone`, `DailyCareState`, `EggSacRecord`, `SpiderSpeciesId`, `LifeStage`, `PetMood`, `CareActionKind` including `'scare'`, `InteractiveMode` including `'zone'`, `Personality`, `JournalEntry`, `JournalKind`, `CaretRect`, `DesktopSnapshot`, `AiProvider` including `'ollama'`, `Language`, `StoredAssistantState`) MUST match `src-tauri/src/settings.rs`, `src-tauri/src/assistant_store.rs`, `src-tauri/src/overlay.rs`, `src-tauri/src/personality.rs`, `src-tauri/src/journal.rs`, `src-tauri/src/i18n.rs`, `src-tauri/src/ai/mod.rs`, and `src-tauri/src/win32_tracker.rs` identically (`camelCase` struct fields, `snake_case` / `lowercase` enums as declared).
- **5-Pet Roster Cap (`MAX_SPIDERS = 5`).** Keep `MAX_SPIDERS = 5` synced in `src/shared/limits.ts` and `src-tauri/src/settings.rs`. Unhatched egg sacs reserve a roster slot (`cfg.pets.len() + cfg.eggs.len() <= MAX_SPIDERS`).
- **Server-Authoritative Config Merging (`merge_client_config`).** `save_config_cmd` (`src-tauri/src/lib.rs`) MUST route UI configs through `merge_client_config` + `sanitize_config` (`src-tauri/src/settings.rs`). The UI may only alter settings, `{name, species, scale, tintHex}`, or add/remove pets within `MAX_SPIDERS`; backend-owned progression (`xp`, `level`, `stage`, `bugs_eaten`, `molts_count`, `trust`, `affection`, `hunger`, `energy`, `personality`, `journal`, `generation`, `parent_id`, `eggs`) MUST stay authoritative in `SettingsState`.
- **Backwards-Compatible Config Migration & Corrupt Backup.** Every new field added to `AppConfig`, `PetProfile`, or `EggSacRecord` MUST declare `#[serde(default = ...)]` and safe bounds clamping inside `sanitize_config()`. Preserve `#[serde(other)]` fallbacks (`Language::Unknown` -> `Language::Uz`, `JournalKind::Unknown`), and keep `load_config()` writing `config.json.corrupt` on parse error instead of silently wiping progress.
- **Per-Event Abuse Caps & Test Safety.** Preserve `MAX_XP_PER_ACTION = 10` and `SCARE_COOLDOWN` (`15s`) in `settings.rs`, plus `CARE_EVENT_COOLDOWN_MS` (`call`, `ride`, `scare`) in `src/overlay/main.ts`. Never touch real `%APPDATA%\DeskSpiderPet\config.json` in tests or scripts; write only to temporary paths.

## 3. Win32 Overlay, Input, AI Chat & Privacy Invariants

- **Never break desktop click-through.** While `InteractiveMode::Passive`, the overlay window MUST keep `set_ignore_cursor_events(true)` and `WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_NOREDIRECTIONBITMAP | WS_EX_NOACTIVATE` (`overlay.rs`).
- **Keep safety fallbacks & hotkeys intact.** Never remove `WindowEvent::Focused(false)` auto-revert to `InteractiveMode::Passive`, nor `Esc` / right-click / HUD-click exit handlers in `src/overlay/main.ts` (if `Pet`/`Laser`/`Bait`/`Zone` sticks while unfocused, Windows desktop input locks up). Preserve all global hotkeys in `lib.rs` / `tray.rs`: `Ctrl+Alt+S` (show/hide), `Ctrl+Alt+L` (laser), `Ctrl+Alt+P` (petting), `Ctrl+Alt+F` (drop bug), `Ctrl+Alt+O` (open Terrarium), `Ctrl+Alt+C` (`call_pets`).
- **Preserve WebView audio flags.** Keep `additional_browser_args("--autoplay-policy=no-user-gesture-required")` in `overlay.rs` and `tauri.conf.json` so Web Audio clicks/trills play on click-through overlays without user gesture blocking.
- **Fullscreen detection precision.** `win32_tracker.rs` MUST hide only on `QUNS_RUNNING_D3D_FULL_SCREEN` or `QUNS_PRESENTATION_MODE` (or full-monitor window cover). Never hide on `QUNS_BUSY` alone (triggered by Windows Focus Assist).
- **Strict Privacy & Caret Tracking (`win32_tracker.rs`, `screen_watch.rs`, `typingSpot.ts`).** Input vibration (`GetLastInputInfo`), luminance flash detection, and focused text caret geometry (`CaretRect`, `MAX_CARET_W = 400`, `MAX_CARET_H = 200`) MUST remain ephemeral / RAM-only coordinates. Never read, log, or record typed characters, UI Automation text, window titles, OCR text, or desktop screenshots.
- **Photo Album Safety (`album.rs`, `lib.rs`).** `save_album_photo` (kept `#[tauri::command(async)]`) MUST only save PNG portraits from the Terrarium 3D preview (`PreviewStudio`), never the desktop. Preserve PNG signature checks, `MAX_PHOTO_BYTES` (`8 MiB`), `MAX_PHOTOS` (`500`), path-traversal sanitization (`safe_file_stem`), and `OpenOptions::create_new(true)`.
- **Optional AI Chat Security (`src-tauri/src/ai/`, `src/control/aiChatPanel.ts`):**
  - Cloud API keys MUST remain encrypted at rest via Windows DPAPI (`DeskSpiderPet.ai-key.v1` entropy in `keystore.rs`) and NEVER returned to the WebView (`KeyState` only).
  - Enforce `require_control` (`window.label() == "control"`) on `ai_status`, `ai_set_key`, `ai_clear_key`, `ai_load_history`, `ai_clear_history`, and `ai_chat` so `"overlay"` cannot access keys, chat history, or invoke AI calls.
  - Preserve `https_only(true)` for cloud providers (`Gemini`, `Openai`, `Anthropic`), `max_redirects(0)`, `NativeTls` platform roots, `45s` timeout, and `MAX_RESPONSE_BYTES` (`1 MiB`) in `http.rs`; allow plain HTTP ONLY for `AiProvider::Ollama` via `is_loopback_http_url` (`127.0.0.1` / `localhost` only); preserve `MIN_INTERVAL` (`1500ms`) + `AtomicBool` single-flight guard (`BusyGuard`) in `commands.rs`; and keep `is_valid_model`, `MAX_TURNS` (`16`), `MAX_SAVED_TURNS` (`30`), `MAX_TURN_CHARS` (`2000`), and `MAX_REPLY_CHARS` (`4000`) bounds.
  - AI prompts MUST NEVER include desktop screenshots, window titles, caret text, or system telemetry outside the spider's profile/mood/chat history. Local history persistence (`history.rs`) stays strictly optional via `ai_save_history` and sanitize-bounded.
- **Safe External Links (`open_source_link` in `lib.rs`).** Allow only URL-safe `https://` links (`is_safe_https_url`) opened via explicit `%SystemRoot%\explorer.exe` path (`windows_explorer()`).

## 4. Coordinate Frames, GPU Pacing & 3D WebGL2 Pipeline (`src/engine/`, `src/overlay/`)

- **Win32 vs Three.js Y-axis contract.** Win32 screen coordinates are top-down (`y = 0` at top). The Three.js orthographic overlay camera (`src/overlay/main.ts`) is bottom-up (`+Y` up, `z = 0` shadow plane). Window ledges, cursor coords, carets, flashes, and web anchors MUST be converted consistently via `screenH - y` in `WindowWorld` / `overlay/main.ts` / `typingSpot.ts`.
- **GLB Orientation Contracts (Do NOT change one side alone):**
  - **Spiders (`public/models/{jumping,wolf,black_widow}.glb`):** Exported in Blender with **`-Y` forward, `+X` left, `+Z` up** (`export_yup=True`). `src/engine/glbSpiderRig.ts` aligns them via `Euler(Math.PI * 0.5, 0, Math.PI * 0.5, 'ZYX')` into `+X` forward, `+Y` left, `+Z` up. Required NLA tracks: `Idle`, `Walk`, `Pounce`, `Groom`, `HappyDance`, `CurlSleep`.
  - **Insects (`public/models/insect_*.glb`):** Exported in Blender with **`+X` forward, `+Y` left, `+Z` up** (`export_yup=True`). `src/engine/insects.ts` aligns them via `rotation.x = Math.PI * 0.5`.
- **Runtime Clip Upright Fix & Pastel Tint Disposal (`src/engine/glbSpiderRig.ts`, `src/shared/tints.ts`):**
  - Keep `keepClipsUpright()` so off-axis carrier bones (e.g., wolf spider >45° tilt) stay upright at runtime without editing shared `.glb` files.
  - `applyCuteTint()` (`CUTE_TINT_STRENGTH = 0.78`) clones `MeshStandardMaterial` into `this.ownMaterials`; `dispose()` MUST dispose ONLY `this.ownMaterials` while leaving shared textures/geometries intact.
- **SkinnedMesh Cloning & Shared Disposal:**
  - Always clone GLTF scenes with `SkeletonUtils.clone()`, NOT `Object3D.clone()`.
  - Always set `castShadow = true`, `frustumCulled = false`, and `userData.sharedAsset = true` on cloned `.glb` meshes (`SkinnedMesh` culling causes spiders to vanish near screen borders).
  - Never call `.geometry.dispose()` or `.material.dispose()` on `userData.sharedAsset === true` meshes in `insects.ts` or `glbSpiderRig.ts`, or removing one entity corrupts shared GPU buffers for the entire species.
- **GPU Shadow & Frame-Pacing Budget (`shadowPatches.ts`, `framePacing.ts`, `overlay/main.ts`, `control/main.ts`):**
  - Overlay desk shadows MUST use `ShadowPatches` (per-caster merged rectangles, `EDGE_PAD = 24`) — NEVER revert to a full-screen `shadowPlane` — and preserve `OVERLAY_MSAA = (window.devicePixelRatio || 1) < 1.5`.
  - Preserve `FramePacer` (`ACTIVE_FPS = 60`, `CALM_FPS = 30`, `PAUSED_FPS = 4`) and static `restingDrawn` skip in `src/overlay/main.ts`.
  - Keep Terrarium `PreviewStudio` lazily created via `ensureStudio()` only while visible/focused (`!document.hidden`), and disposed cleanly when rebuilding for language changes.
- **Headless / Vitest Guard:** Tests run in Node without `window`, `document`, `fetch`, or WebGL2. Keep synchronous procedural fallback working cleanly when `loadCachedGlb` returns `null` and guard `document` / `AudioContext` access (`typeof window === 'undefined'`).

## 5. Physics, Gameplay, Multi-Spider Ecology & Blender Export Rules

- **Solid-Support Webs & Progressive Physics (`webSites.ts`, `webPhysics.ts`, `spiderAI.ts`, `insects.ts`):**
  - Autonomous webs MUST only be placed on solid supports (`screen_corner` or `gap_span` via `findWebSite` / `listWebSites`, never floating over open space or covered windows) and woven progressively (`WEAVE_WEB` -> `layRadialSpoke` / `laySpiralSegment`).
  - Trapped insects MUST detach immediately whenever `!webs.hasIntactSilkAt(...)`; cocoon wrapping (`WRAP_PREY`) finishes prey via `handlerId` ownership without abandoning wraps.
- **Satiety, Home Retreats & Demand-Driven Insects (`spiderAI.ts`, `insects.ts`, `homeRetreat3d.ts`):**
  - Preserve `FULL_SATIETY_THRESHOLD` (`0.78`) / `HUNGRY_RESUME_THRESHOLD` (`0.68`) hysteresis so full spiders stop chasing autonomous bugs, and preserve satiety-driven bug spawning (`liveCap = 0` when all spiders are full) + natural ambient exit so idle GPU/CPU drops near zero.
  - Keep `HomeRetreatSystem` shadows disabled (`castShadow = false`, `receiveShadow = false`) and minimal static geometry; jumping/wolf home retreats MUST NOT populate `WebSystem` capture webs (`webs.webs`).
- **Multi-Spider Crowding, Territory & Typing Avoidance (`crowding.ts`, `territory.ts`, `typingSpot.ts`, `focusZone.ts`):**
  - Preserve `avoidanceDirection` / `personalRadius` / `targetTaken` crowd steering, `findClashes` non-lethal territory displays (`CLASH_COOLDOWN_SEC = 25`), and `typingSpot` (`BEHIND = 140`, `AHEAD = 240`, `ABOVE_BELOW = 70`, `TYPING_IDLE_SEC = 45`) + `focusZone` avoidance.
- **Daily Progression, Trust & Lifecycle (`settings.rs`, `trust.ts`, `personality.ts`, `journal.rs`):**
  - Keep calendar-day growth caps (`daily.feeds_today`, `rituals_completed >= 2`, `rollover_calendar_day`) intact unless `config.sandbox_growth == true`.
  - Preserve `TrustTier` thresholds (`CALLABLE_TRUST = 40`, `RIDE_CURSOR_TRUST = 80`), personality nudging, and `MAX_JOURNAL_ENTRIES = 80`.
- **Blender Asset Normalization & Licensing (`scripts/normalize_sketchfab.py`, `CREDITS.md`, `src/control/credits.ts`, `docs/RELEASE.md`):**
  - Clear parent transforms (`CLEAR_KEEP_TRANSFORM` + `transform_apply`) before resizing/splitting meshes, and strip Sketchfab `Icosphere` / pedestal (`Cylinder001`) / watermark text (`1catalogue`) helpers.
  - When updating `wolf_spider_rigged_-_rabidosa_rabida.glb`, derive upright `Idle` / pose clips from **`Spider walking` frame 1**, NEVER `ArmatureAction` (which is inverted upside-down in `-Z`).
  - When splitting wing halves, delete opposite vertices via `bmesh.ops.delete` (never collapse vertices to origin).
  - Attribute all third-party models in BOTH `CREDITS.md` and `src/control/credits.ts`, preserve `BLENDSWAP_LICENSE.txt` and `Black Widow Rigged n' Ready.blend`, and honor/resolve the license constraints in `docs/RELEASE.md` (`jumping.glb` CC BY-NC, unidentified `insect_mosquito.glb`) before commercial or Store distribution.

## 6. Localization, Themes & UI Layout Guardrails (`src/shared/`, `src/control/`, `src-tauri/src/i18n.rs`)

- **Three-Locale Sync (`uz` default, `en`, `ru`).** Every user-facing string MUST live in `src/shared/locales/{uz,en,ru}.ts` (typed via `MessageKey`) or `src-tauri/src/i18n.rs` (tray menu), with Uzbek (`uz` / `Language::Uz`) as default and unknown-language fallback. Always invoke `tray::refresh_tray_language()` when `config.language` changes.
- **Themes & Overflow Safety (`src/control/theme.ts`, `src/control/style.css`).** Preserve `"dark"` nocturnal Terrarium default theme (`'deskSpider.theme'` localStorage key, with `"light"` Silk Morning optional), accessible dark/light contrast tokens, CSS grid/flex overflow guards (`grid-template-columns: minmax(0, ...)`, `min-width: 0` on flex/grid children and `<select>`/`<input>`), and `SetProcessDPIAware()` for Terrarium `PrintWindow` captures.

## 7. Mandatory Verification Gate (After Final Edit)

Never report work complete until ALL relevant gates pass **after your final code/asset edit**:

1. `npm run typecheck` -> `0` errors.
2. `npx vitest run` -> all tests in `tests/*.test.ts` pass (`0` failures/skips).
3. `cargo test --manifest-path src-tauri/Cargo.toml` -> all Rust tests pass.
4. `npx tauri build` -> exits `0` whenever Rust, `tauri.conf.json`, `public/`, or `src/` changed.
5. Visual verification (`read_file` on rendered Blender EEVEE PNG or live DPI-aware `PrintWindow` screenshot) whenever 3D models, materials, shaders, or UI CSS/DOM changed.
