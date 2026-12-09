use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

use crate::overlay::{
    set_interactive_mode_internal, show_control_window, sync_overlay_visibility, InteractiveMode,
    OverlayRuntimeState,
};
use crate::i18n::{tray_text, Language, TrayText};
use crate::settings::{save_config, SettingsState};

/// The tray menu in `lang`; rebuilt when the user switches language.
fn build_menu(app: &AppHandle, lang: Language) -> tauri::Result<Menu<tauri::Wry>> {
    let item = |id: &str, text: TrayText| MenuItem::with_id(app, id, tray_text(lang, text), true, None::<&str>);
    let open_i = item("open_control", TrayText::OpenTerrarium)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let toggle_hide_i = item("toggle_overlay", TrayText::ToggleOverlay)?;
    let laser_i = item("toggle_laser", TrayText::Laser)?;
    let pet_i = item("toggle_pet", TrayText::Pet)?;
    let draw_zone_i = item("draw_zone", TrayText::DrawZone)?;
    let clear_zone_i = item("clear_zone", TrayText::ClearZone)?;
    let call_i = item("call_pets", TrayText::Call)?;
    let spawn_bug_i = item("spawn_bug", TrayText::SpawnBug)?;
    let weave_i = item("weave_web", TrayText::Weave)?;
    let clear_webs_i = item("clear_webs", TrayText::ClearWebs)?;
    let mute_i = item("toggle_mute", TrayText::Mute)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_i = item("quit", TrayText::Quit)?;
    Menu::with_items(
        app,
        &[
            &open_i,
            &sep1,
            &toggle_hide_i,
            &laser_i,
            &pet_i,
            &draw_zone_i,
            &clear_zone_i,
            &call_i,
            &spawn_bug_i,
            &weave_i,
            &clear_webs_i,
            &mute_i,
            &sep2,
            &quit_i,
        ],
    )
}

/// Re-labels the tray menu after a language switch.
pub fn refresh_tray_language(app: &AppHandle, lang: Language) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY_ID), build_menu(app, lang)) {
        let _ = tray.set_menu(Some(menu));
    }
}

const TRAY_ID: &str = "main-tray";

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let lang = app.state::<SettingsState>().config.lock().unwrap().language;
    let menu = build_menu(app, lang)?;

    let icon = app
        .default_window_icon()
        .cloned()
        .expect("default window icon must exist");

    TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Desk Spider Pet")
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open_control" => show_control_window(app),
            "toggle_overlay" => {
                let state = app.state::<OverlayRuntimeState>();
                let mut hidden = state.hidden_by_user.lock().unwrap();
                *hidden = !*hidden;
                drop(hidden);
                sync_overlay_visibility(app);
            }
            "toggle_laser" => {
                let state = app.state::<OverlayRuntimeState>();
                let cur = *state.interactive_mode.lock().unwrap();
                let next = if cur == InteractiveMode::Laser {
                    InteractiveMode::Passive
                } else {
                    InteractiveMode::Laser
                };
                set_interactive_mode_internal(app, next);
            }
            "toggle_pet" => {
                let state = app.state::<OverlayRuntimeState>();
                let cur = *state.interactive_mode.lock().unwrap();
                let next = if cur == InteractiveMode::Pet {
                    InteractiveMode::Passive
                } else {
                    InteractiveMode::Pet
                };
                set_interactive_mode_internal(app, next);
            }
            "draw_zone" => {
                let state = app.state::<OverlayRuntimeState>();
                let cur = *state.interactive_mode.lock().unwrap();
                let next = if cur == InteractiveMode::Zone {
                    InteractiveMode::Passive
                } else {
                    InteractiveMode::Zone
                };
                set_interactive_mode_internal(app, next);
            }
            "clear_zone" => {
                let settings = app.state::<SettingsState>();
                let mut cfg = settings.config.lock().unwrap();
                cfg.play_zone = None;
                let updated = cfg.clone();
                drop(cfg);
                let _ = save_config(&settings.path, &updated);
                let _ = app.emit_to("overlay", "config-updated", &updated);
                let _ = app.emit_to("control", "config-updated", &updated);
            }
            "call_pets" => {
                let _ = app.emit_to("overlay", "overlay-action", ("call_pets", ""));
            }
            "spawn_bug" => {
                let _ = app.emit_to("overlay", "overlay-action", ("spawn_bug", ""));
            }
            "weave_web" => {
                let _ = app.emit_to("overlay", "overlay-action", ("weave_web", ""));
            }
            "clear_webs" => {
                let _ = app.emit_to("overlay", "overlay-action", ("clear_webs", ""));
            }
            "toggle_mute" => {
                let settings = app.state::<SettingsState>();
                let mut cfg = settings.config.lock().unwrap();
                cfg.audio_muted = !cfg.audio_muted;
                let updated = cfg.clone();
                drop(cfg);
                let _ = save_config(&settings.path, &updated);
                let _ = app.emit_to("overlay", "config-updated", &updated);
                let _ = app.emit_to("control", "config-updated", &updated);
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_control_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}
