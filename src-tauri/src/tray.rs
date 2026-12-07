use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

use crate::overlay::{
    set_interactive_mode_internal, show_control_window, sync_overlay_visibility, InteractiveMode,
    OverlayRuntimeState,
};
use crate::settings::{save_config, SettingsState};

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_i = MenuItem::with_id(app, "open_control", "Terrarium Panelini Ochish", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let toggle_hide_i =
        MenuItem::with_id(app, "toggle_overlay", "O‘rgimchaklarni Ko‘rsat / Yashir (Ctrl+Alt+S)", true, None::<&str>)?;
    let laser_i =
        MenuItem::with_id(app, "toggle_laser", "Lazer O‘yinchoq Rejimi (Ctrl+Alt+L)", true, None::<&str>)?;
    let pet_i =
        MenuItem::with_id(app, "toggle_pet", "Erkalash / Mehr Rejimi (Ctrl+Alt+P)", true, None::<&str>)?;
    let call_i =
        MenuItem::with_id(app, "call_pets", "O‘rgimchaklarni Chaqirish (Ctrl+Alt+C)", true, None::<&str>)?;
    let spawn_bug_i =
        MenuItem::with_id(app, "spawn_bug", "Hasharot Tashlash (Ctrl+Alt+F)", true, None::<&str>)?;
    let weave_i = MenuItem::with_id(app, "weave_web", "To‘r To‘qish", true, None::<&str>)?;
    let clear_webs_i = MenuItem::with_id(app, "clear_webs", "To‘rlarni Tozalash", true, None::<&str>)?;
    let mute_i = MenuItem::with_id(app, "toggle_mute", "ASMR Ovozni O‘chir / Yoq", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_i = MenuItem::with_id(app, "quit", "Chiqish", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_i,
            &sep1,
            &toggle_hide_i,
            &laser_i,
            &pet_i,
            &call_i,
            &spawn_bug_i,
            &weave_i,
            &clear_webs_i,
            &mute_i,
            &sep2,
            &quit_i,
        ],
    )?;

    let icon = app
        .default_window_icon()
        .cloned()
        .expect("default window icon must exist");

    TrayIconBuilder::with_id("main-tray")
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
