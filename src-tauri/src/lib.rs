pub mod ai;
pub mod album;
pub mod assistant_store;
pub mod i18n;
pub mod journal;
pub mod overlay;
pub mod personality;
pub mod screen_watch;
pub mod settings;
pub mod tray;
pub mod win32_tracker;

use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use overlay::{
    create_overlay_window, set_interactive_mode_internal, show_control_window,
    sync_overlay_visibility, update_overlay_bounds, InteractiveMode, OverlayRuntimeState,
};
use settings::{
    apply_care_action, current_local_ymd, default_config_path, hatch_egg_sac, lay_egg_sac,
    load_config, merge_client_config, rollover_calendar_day, sanitize_config, SCARE_COOLDOWN, save_config, warm_egg_sac, AppConfig,
    CareActionKind, CareStepResult, EggSacRecord, PetProfile, SettingsState,
};
use win32_tracker::{query_virtual_bounds, sample_desktop_snapshot, snapshot_worth_sending};

#[tauri::command]
fn get_config(state: State<'_, SettingsState>) -> AppConfig {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
fn save_config_cmd(
    app: AppHandle,
    state: State<'_, SettingsState>,
    config: AppConfig,
) -> Result<AppConfig, String> {
    // The UI may change settings and looks only; progress stays the backend's (see merge_client_config).
    let clean = {
        let current = state.config.lock().unwrap();
        sanitize_config(merge_client_config(&current, config))
    };
    let prev_multi = state.config.lock().unwrap().multi_monitor;
    let prev_auto = state.config.lock().unwrap().autostart;
    let prev_lang = state.config.lock().unwrap().language;

    save_config(&state.path, &clean)?;
    *state.config.lock().unwrap() = clean.clone();

    if clean.autostart != prev_auto {
        let autolaunch = app.autolaunch();
        if clean.autostart {
            let _ = autolaunch.enable();
        } else {
            let _ = autolaunch.disable();
        }
    }

    if clean.language != prev_lang {
        tray::refresh_tray_language(&app, clean.language);
    }

    if clean.multi_monitor != prev_multi {
        let scale = app
            .get_webview_window("overlay")
            .and_then(|w| w.scale_factor().ok())
            .unwrap_or(1.0);
        let bounds = query_virtual_bounds(clean.multi_monitor, scale);
        update_overlay_bounds(&app, bounds);
    }

    let _ = app.emit_to("overlay", "config-updated", &clean);
    let _ = app.emit_to("control", "config-updated", &clean);
    Ok(clean)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AlbumInfo {
    photo_count: usize,
}

/// Saves a Terrarium studio portrait (PNG bytes of the 3D preview canvas only).
/// Async so decoding and writing the image never blocks the main (UI) thread.
#[tauri::command(async)]
fn save_album_photo(state: State<'_, SettingsState>, pet_id: String, png: Vec<u8>) -> Result<AlbumInfo, String> {
    let pet_name = {
        let cfg = state.config.lock().unwrap();
        cfg.pets
            .iter()
            .find(|p| p.id == pet_id)
            .map(|p| p.name.clone())
            .ok_or_else(|| "err.pet_not_found".to_string())?
    };
    let dir = album::album_dir(&state.path);
    album::save_photo(&dir, &pet_name, &current_local_ymd(), &png)?;
    Ok(AlbumInfo {
        photo_count: album::count_photos(&dir),
    })
}

#[tauri::command]
fn album_info(state: State<'_, SettingsState>) -> AlbumInfo {
    AlbumInfo {
        photo_count: album::count_photos(&album::album_dir(&state.path)),
    }
}

#[tauri::command]
fn open_album_folder(state: State<'_, SettingsState>) -> Result<(), String> {
    let dir = album::album_dir(&state.path);
    std::fs::create_dir_all(&dir).map_err(|_| "err.album_io".to_string())?;
    let dir = dir.canonicalize().unwrap_or(dir);
    std::process::Command::new(windows_explorer())
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|_| "err.album_io".to_string())
}

/// Absolute path to explorer.exe: never pick up a copy planted next to the app.
fn windows_explorer() -> std::path::PathBuf {
    let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
    std::path::PathBuf::from(system_root).join("explorer.exe")
}

/// Only plain https links made of URL-safe characters (the science panel's sources).
fn is_safe_https_url(url: &str) -> bool {
    url.len() <= 300
        && url.starts_with("https://")
        && url
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-._~:/?#[]@!$&'()*+,;=%".contains(c))
}

/// Opens a science-source link in the user's default browser.
#[tauri::command]
fn open_source_link(url: String) -> Result<(), String> {
    if !is_safe_https_url(&url) {
        return Err("err.link_rejected".to_string());
    }
    std::process::Command::new(windows_explorer())
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|_| "err.open_failed".to_string())
}

#[cfg(test)]
mod link_tests {
    use super::is_safe_https_url;

    #[test]
    fn only_plain_https_links_are_opened() {
        assert!(is_safe_https_url("https://en.wikipedia.org/wiki/Latrodectus_mactans"));
        assert!(!is_safe_https_url("http://example.com"));
        assert!(!is_safe_https_url("file:///C:/Windows/System32/calc.exe"));
        assert!(!is_safe_https_url("https://x.com/\"&calc"));
        assert!(!is_safe_https_url("https://x.com/a b"));
    }
}

#[tauri::command]
fn overlay_ready(app: AppHandle, state: State<'_, OverlayRuntimeState>) {
    *state.ready.lock().unwrap() = true;
    sync_overlay_visibility(&app);
}

#[tauri::command]
fn set_interactive_mode(app: AppHandle, mode: InteractiveMode) {
    set_interactive_mode_internal(&app, mode);
}

#[tauri::command]
fn get_interactive_mode(state: State<'_, OverlayRuntimeState>) -> InteractiveMode {
    *state.interactive_mode.lock().unwrap()
}

#[tauri::command]
fn dispatch_overlay_action(app: AppHandle, action: String, payload: Option<String>) {
    let arg = payload.unwrap_or_default();
    let _ = app.emit_to("overlay", "overlay-action", (action, arg));
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FeedOutcome {
    config: AppConfig,
    molted: bool,
    unlocked_daily_growth: bool,
}

#[tauri::command]
fn record_pet_feed(
    app: AppHandle,
    state: State<'_, SettingsState>,
    pet_id: String,
    xp_gain: u32,
) -> Result<FeedOutcome, String> {
    record_care_action(app, state, pet_id, CareActionKind::Feed, Some(xp_gain))
}

#[tauri::command]
fn record_care_action(
    app: AppHandle,
    state: State<'_, SettingsState>,
    pet_id: String,
    action: CareActionKind,
    xp_gain: Option<u32>,
) -> Result<FeedOutcome, String> {
    if action == CareActionKind::Scare {
        let mut last = state.last_scare.lock().unwrap();
        let now = Instant::now();
        if last.get(&pet_id).is_some_and(|t| now.duration_since(*t) < SCARE_COOLDOWN) {
            let config = state.config.lock().unwrap().clone();
            return Ok(FeedOutcome { config, molted: false, unlocked_daily_growth: false });
        }
        last.insert(pet_id.clone(), now);
    }
    let today = current_local_ymd();
    let mut cfg = state.config.lock().unwrap();
    rollover_calendar_day(&mut cfg, &today);
    let sandbox = cfg.sandbox_growth;
    let mut step = CareStepResult {
        molted: false,
        unlocked_daily_growth: false,
    };
    if let Some(pet) = cfg.pets.iter_mut().find(|p| p.id == pet_id) {
        step = apply_care_action(pet, action, xp_gain.unwrap_or(2), &today, sandbox);
    }
    let updated = cfg.clone();
    drop(cfg);

    save_config(&state.path, &updated)?;
    let _ = app.emit_to("control", "config-updated", &updated);
    let _ = app.emit_to("overlay", "config-updated", &updated);
    Ok(FeedOutcome {
        config: updated,
        molted: step.molted,
        unlocked_daily_growth: step.unlocked_daily_growth,
    })
}

#[tauri::command]
fn lay_egg_sac_cmd(
    app: AppHandle,
    state: State<'_, SettingsState>,
    pet_id: String,
    x_norm: Option<f64>,
    y_norm: Option<f64>,
) -> Result<(AppConfig, EggSacRecord), String> {
    let today = current_local_ymd();
    let mut cfg = state.config.lock().unwrap();
    rollover_calendar_day(&mut cfg, &today);
    let egg = lay_egg_sac(
        &mut cfg,
        &pet_id,
        x_norm.unwrap_or(0.24),
        y_norm.unwrap_or(0.24),
        &today,
    )?;
    let updated = cfg.clone();
    drop(cfg);

    save_config(&state.path, &updated)?;
    let _ = app.emit_to("control", "config-updated", &updated);
    let _ = app.emit_to("overlay", "config-updated", &updated);
    Ok((updated, egg))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct WarmOutcome {
    config: AppConfig,
    incubation: f64,
    ready_to_hatch: bool,
}

#[tauri::command]
fn warm_egg_sac_cmd(
    app: AppHandle,
    state: State<'_, SettingsState>,
    egg_id: String,
) -> Result<WarmOutcome, String> {
    let today = current_local_ymd();
    let mut cfg = state.config.lock().unwrap();
    rollover_calendar_day(&mut cfg, &today);
    let (incubation, ready_to_hatch) = warm_egg_sac(&mut cfg, &egg_id, &today)?;
    let updated = cfg.clone();
    drop(cfg);

    save_config(&state.path, &updated)?;
    let _ = app.emit_to("control", "config-updated", &updated);
    let _ = app.emit_to("overlay", "config-updated", &updated);
    Ok(WarmOutcome {
        config: updated,
        incubation,
        ready_to_hatch,
    })
}

#[tauri::command]
fn hatch_egg_sac_cmd(
    app: AppHandle,
    state: State<'_, SettingsState>,
    egg_id: String,
    child_name: Option<String>,
) -> Result<(AppConfig, PetProfile), String> {
    let today = current_local_ymd();
    let mut cfg = state.config.lock().unwrap();
    rollover_calendar_day(&mut cfg, &today);
    let child = hatch_egg_sac(&mut cfg, &egg_id, child_name, &today)?;
    let updated = cfg.clone();
    drop(cfg);

    save_config(&state.path, &updated)?;
    let _ = app.emit_to("control", "config-updated", &updated);
    let _ = app.emit_to("overlay", "config-updated", &updated);
    let _ = app.emit_to("overlay", "egg-hatched", &child);
    Ok((updated, child))
}

#[tauri::command]
fn open_control_panel(app: AppHandle) {
    show_control_window(&app);
}

#[tauri::command]
fn toggle_overlay_hidden(app: AppHandle, state: State<'_, OverlayRuntimeState>) -> bool {
    let mut hidden = state.hidden_by_user.lock().unwrap();
    *hidden = !*hidden;
    let now_hidden = *hidden;
    drop(hidden);
    sync_overlay_visibility(&app);
    now_hidden
}

#[tauri::command]
fn set_pet_home(
    app: AppHandle,
    state: State<'_, SettingsState>,
    pet_id: String,
    x_norm: Option<f64>,
    y_norm: Option<f64>,
) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state.config.lock().unwrap();
        let pet = cfg
            .pets
            .iter_mut()
            .find(|p| p.id == pet_id)
            .ok_or_else(|| "err.pet_not_found".to_string())?;
        match (x_norm, y_norm) {
            (Some(x), Some(y)) if x.is_finite() && y.is_finite() => {
                pet.home_x_norm = Some(x.clamp(0.04, 0.96));
                pet.home_y_norm = Some(y.clamp(0.04, 0.96));
            }
            _ => {
                pet.home_x_norm = None;
                pet.home_y_norm = None;
            }
        }
        sanitize_config(cfg.clone())
    };
    save_config(&state.path, &updated)?;
    *state.config.lock().unwrap() = updated.clone();
    let _ = app.emit_to("control", "config-updated", &updated);
    let _ = app.emit_to("overlay", "config-updated", &updated);
    Ok(updated)
}

#[tauri::command]
fn set_play_zone(
    app: AppHandle,
    state: State<'_, SettingsState>,
    zone: Option<settings::PlayZone>,
) -> Result<AppConfig, String> {
    let updated = {
        let mut cfg = state.config.lock().unwrap();
        cfg.play_zone = settings::sanitize_play_zone(zone);
        sanitize_config(cfg.clone())
    };
    save_config(&state.path, &updated)?;
    *state.config.lock().unwrap() = updated.clone();
    let _ = app.emit_to("control", "config-updated", &updated);
    let _ = app.emit_to("overlay", "config-updated", &updated);
    Ok(updated)
}

#[tauri::command(async)]
fn assistant_load(state: State<'_, SettingsState>) -> assistant_store::StoredAssistantState {
    let path = assistant_store::assistant_path(&state.path);
    assistant_store::load_state(&path)
}

#[tauri::command(async)]
fn assistant_save(
    state: State<'_, SettingsState>,
    assistant: assistant_store::StoredAssistantState,
) -> Result<assistant_store::StoredAssistantState, String> {
    let path = assistant_store::assistant_path(&state.path);
    assistant_store::save_state(&path, assistant)
}

#[tauri::command]
fn is_overlay_hidden(state: State<'_, OverlayRuntimeState>) -> bool {
    *state.hidden_by_user.lock().unwrap()
}

/// The settings the telemetry loop reads each tick.
#[derive(Clone, Copy)]
struct TelemetrySwitches {
    multi_monitor: bool,
    vibration_reaction: bool,
    screen_flash_reaction: bool,
    hide_on_fullscreen: bool,
    paused: bool,
}

impl From<&AppConfig> for TelemetrySwitches {
    fn from(cfg: &AppConfig) -> Self {
        Self {
            multi_monitor: cfg.multi_monitor,
            vibration_reaction: cfg.vibration_reaction,
            screen_flash_reaction: cfg.screen_flash_reaction,
            hide_on_fullscreen: cfg.hide_on_fullscreen,
            paused: cfg.paused,
        }
    }
}

fn spawn_win32_telemetry(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last_cursor = (0.0, 0.0);
        let mut last_input_tick: u32 = 0;
        let mut impulse_level = 0.0;
        let mut prev_luma: Option<Vec<u8>> = None;
        let mut last_flash_ms: u64 = 0;
        let mut prev_instant = Instant::now();
        let mut last_fs_state = false;

        let mut last_sent: Option<win32_tracker::DesktopSnapshot> = None;
        let mut last_change = Instant::now();
        const IDLE_AFTER: Duration = Duration::from_secs(1);
        loop {
            let now_instant = Instant::now();
            let dt = (now_instant - prev_instant).as_secs_f64().clamp(0.008, 0.25);
            prev_instant = now_instant;

            // Only the few switches this loop needs: cloning the whole config (pets with
            // their journals) 60 times a second was the loop's biggest allocation.
            let cfg = {
                let settings = app.state::<SettingsState>();
                let guard = settings.config.lock().unwrap();
                TelemetrySwitches::from(&*guard)
            };

            let hidden_by_user = {
                let ov = app.state::<OverlayRuntimeState>();
                let val = *ov.hidden_by_user.lock().unwrap();
                val
            };

            let scale = app
                .get_webview_window("overlay")
                .and_then(|w| w.scale_factor().ok())
                .unwrap_or(1.0);
            let bounds = query_virtual_bounds(cfg.multi_monitor, scale);

            let now_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            let snap = sample_desktop_snapshot(
                bounds,
                &mut last_cursor,
                &mut last_input_tick,
                &mut impulse_level,
                &mut prev_luma,
                cfg.vibration_reaction && !cfg.paused && !hidden_by_user,
                cfg.screen_flash_reaction && !cfg.paused && !hidden_by_user,
                &mut last_flash_ms,
                now_ms,
                dt,
            );

            let should_hide_fs = cfg.hide_on_fullscreen && snap.fullscreen_active;
            if should_hide_fs != last_fs_state {
                last_fs_state = should_hide_fs;
                {
                    let ov = app.state::<OverlayRuntimeState>();
                    *ov.hidden_by_fullscreen.lock().unwrap() = should_hide_fs;
                }
                sync_overlay_visibility(&app);
            }

            if !hidden_by_user && !should_hide_fs && snapshot_worth_sending(last_sent.as_ref(), &snap) {
                // A heartbeat resend is not a change; anything else is.
                let changed = last_sent
                    .as_ref()
                    .is_none_or(|p| win32_tracker::DesktopSnapshot { timestamp_ms: snap.timestamp_ms, ..p.clone() } != snap);
                if changed {
                    last_change = Instant::now();
                }
                let _ = app.emit_to("overlay", "desktop-snapshot", &snap);
                last_sent = Some(snap);
            }

            // A still desktop (no cursor, window or input change for a second) is polled at
            // 20 Hz instead of 60; the first change brings it straight back to 60.
            let sleep_ms = if hidden_by_user || should_hide_fs || cfg.paused {
                180
            } else if last_change.elapsed() > IDLE_AFTER {
                50
            } else {
                16
            };
            std::thread::sleep(Duration::from_millis(sleep_ms));
        }
    });
}

fn register_global_hotkeys(app: &AppHandle) {
    let gs = app.global_shortcut();

    let app_s = app.clone();
    let _ = gs.on_shortcut("Ctrl+Alt+S", move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let state = app_s.state::<OverlayRuntimeState>();
            let mut hidden = state.hidden_by_user.lock().unwrap();
            *hidden = !*hidden;
            drop(hidden);
            sync_overlay_visibility(&app_s);
        }
    });

    let app_l = app.clone();
    let _ = gs.on_shortcut("Ctrl+Alt+L", move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let state = app_l.state::<OverlayRuntimeState>();
            let cur = *state.interactive_mode.lock().unwrap();
            let next = if cur == InteractiveMode::Laser {
                InteractiveMode::Passive
            } else {
                InteractiveMode::Laser
            };
            set_interactive_mode_internal(&app_l, next);
        }
    });

    let app_f = app.clone();
    let _ = gs.on_shortcut("Ctrl+Alt+F", move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let _ = app_f.emit_to("overlay", "overlay-action", ("spawn_bug", ""));
        }
    });

    let app_o = app.clone();
    let _ = gs.on_shortcut("Ctrl+Alt+O", move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            show_control_window(&app_o);
        }
    });

    let app_c = app.clone();
    let _ = gs.on_shortcut("Ctrl+Alt+C", move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let _ = app_c.emit_to("overlay", "overlay-action", ("call_pets", ""));
        }
    });

    let app_p = app.clone();
    let _ = gs.on_shortcut("Ctrl+Alt+P", move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let state = app_p.state::<OverlayRuntimeState>();
            let cur = *state.interactive_mode.lock().unwrap();
            let next = if cur == InteractiveMode::Pet {
                InteractiveMode::Passive
            } else {
                InteractiveMode::Pet
            };
            set_interactive_mode_internal(&app_p, next);
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cfg_path = default_config_path();
    let first_run = !cfg_path.exists();
    let initial_cfg = load_config(&cfg_path);

    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(SettingsState {
            path: cfg_path,
            config: Mutex::new(initial_cfg.clone()),
            last_scare: Mutex::new(std::collections::HashMap::new()),
        })
        .manage(OverlayRuntimeState::default())
        .manage(ai::commands::AiState::default())
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config_cmd,
            overlay_ready,
            set_interactive_mode,
            get_interactive_mode,
            dispatch_overlay_action,
            record_pet_feed,
            record_care_action,
            save_album_photo,
            album_info,
            open_album_folder,
            open_source_link,
            lay_egg_sac_cmd,
            warm_egg_sac_cmd,
            hatch_egg_sac_cmd,
            open_control_panel,
            toggle_overlay_hidden,
            is_overlay_hidden,
            set_pet_home,
            set_play_zone,
            assistant_load,
            assistant_save,
            ai::commands::ai_status,
            ai::commands::ai_set_key,
            ai::commands::ai_clear_key,
            ai::commands::ai_chat,
            ai::commands::ai_load_history,
            ai::commands::ai_clear_history,
        ])
        .setup(move |app| {
            let handle = app.handle();

            // Intercept close on Control Panel so closing it keeps Desk Spider alive in Tray
            // The Terrarium window is created on demand and freed when closed (see
            // show_control_window); the app keeps living in the tray with the overlay.
            if first_run {
                show_control_window(handle);
            }

            let primary_scale = handle
                .primary_monitor()
                .ok()
                .flatten()
                .map(|m| m.scale_factor())
                .unwrap_or(1.0);
            let bounds = query_virtual_bounds(initial_cfg.multi_monitor, primary_scale);
            create_overlay_window(handle, bounds)?;
            tray::setup_tray(handle)?;
            register_global_hotkeys(handle);
            spawn_win32_telemetry(handle.clone());

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
