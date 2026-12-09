# Contributing to Desk Spider Pet

Thank you for helping improve **Desk Spider Pet**! Please keep the invariants below in mind so updates never regress Win32 click-through behavior, GPU pacing, or user save data.

## Quick Start for Contributors

```powershell
npm ci
npm run typecheck
npx vitest run
cargo test --manifest-path src-tauri/Cargo.toml
```

Always read [AGENTS.md](./AGENTS.md) before changing Rust/TypeScript shared schemas, `.glb` assets, or overlay window behavior.

## Key Engineering Rules

1. **1:1 Rust <-> TypeScript Contract:** Any field or enum variant changed in `src/shared/types.ts` must match `src-tauri/src/` (`settings.rs`, `overlay.rs`, `win32_tracker.rs`, `ai/`, `journal.rs`, `personality.rs`) with `#[serde(default)]` backwards compatibility in `sanitize_config()`.
2. **Never Lock Desktop Input:** Passive overlay mode (`InteractiveMode::Passive`) must always keep click-through enabled; interactive modes (`pet`, `laser`, `bait`, `zone`) must always keep `Esc`, right-click, HUD click, and `Focused(false)` auto-revert handlers intact.
3. **Trilingual Locales:** Add any new UI string key to all three locale files (`src/shared/locales/uz.ts`, `en.ts`, `ru.ts`) or `src-tauri/src/i18n.rs`. Existing unit tests enforce full key parity.
4. **3D Asset Licensing:** Keep `CREDITS.md` and `src/control/credits.ts` in sync whenever a model changes. Note that `public/models/jumping.glb` is `CC BY-NC`.
5. **Headless Test Safety:** Engine modules in `src/engine/` must remain importable in Node (`vitest`) without `window`, `document`, or WebGL2.
6. **Release Verification Gate:** Before opening a PR or tagging a release (`git tag vX.Y.Z`), verify:
   - `npm run typecheck` (`0` errors)
   - `npx vitest run` (`0` failures)
   - `cargo test --manifest-path src-tauri/Cargo.toml` (`0` failures)
   - `Get-Process -Name "desk-spider-pet" -ErrorAction SilentlyContinue | Stop-Process -Force; npx tauri build` (when code/assets/config changed)
