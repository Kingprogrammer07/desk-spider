use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::win32_tracker::VirtualBounds;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum InteractiveMode {
    Passive,
    Laser,
    Bait,
    Pet,
    Zone,
}

pub struct OverlayRuntimeState {
    pub interactive_mode: Mutex<InteractiveMode>,
    pub hidden_by_user: Mutex<bool>,
    pub hidden_by_fullscreen: Mutex<bool>,
    pub ready: Mutex<bool>,
}

impl Default for OverlayRuntimeState {
    fn default() -> Self {
        Self {
            interactive_mode: Mutex::new(InteractiveMode::Passive),
            hidden_by_user: Mutex::new(false),
            hidden_by_fullscreen: Mutex::new(false),
            ready: Mutex::new(false),
        }
    }
}

pub fn create_overlay_window(app: &AppHandle, bounds: VirtualBounds) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html".into()))
        .title("Desk Spider Pet Overlay")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focusable(false)
        .shadow(false)
        .visible(true)
        .position(bounds.logical_x, bounds.logical_y)
        .inner_size(bounds.logical_w.max(640.0), bounds.logical_h.max(480.0));

    #[cfg(target_os = "windows")]
    let builder = builder
        .no_redirection_bitmap(true)
        .additional_browser_args("--autoplay-policy=no-user-gesture-required");

    let win = builder.build()?;
    win.set_ignore_cursor_events(true)?;

    // Safety fallback: if overlay loses focus during interactive mode (e.g. Alt+Tab),
    // revert immediately to click-through Passive mode so desktop clicks are never blocked.
    let app_handle = app.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::Focused(false) = event {
            let state = app_handle.state::<OverlayRuntimeState>();
            let current = *state.interactive_mode.lock().unwrap();
            if current != InteractiveMode::Passive {
                set_interactive_mode_internal(&app_handle, InteractiveMode::Passive);
            }
        }
    });

    Ok(())
}

pub fn sync_overlay_visibility(app: &AppHandle) {
    let state = app.state::<OverlayRuntimeState>();
    let ready = *state.ready.lock().unwrap();
    let hidden_user = *state.hidden_by_user.lock().unwrap();
    let hidden_fs = *state.hidden_by_fullscreen.lock().unwrap();

    if let Some(win) = app.get_webview_window("overlay") {
        let should_show = ready && !hidden_user && !hidden_fs;
        let currently_visible = win.is_visible().unwrap_or(false);
        if should_show && !currently_visible {
            let _ = win.show();
            let _ = win.set_ignore_cursor_events(
                *state.interactive_mode.lock().unwrap() == InteractiveMode::Passive,
            );
        } else if !should_show && currently_visible {
            // Never stay in interactive mode while hidden
            if *state.interactive_mode.lock().unwrap() != InteractiveMode::Passive {
                set_interactive_mode_internal(app, InteractiveMode::Passive);
            }
            let _ = win.hide();
        }
    }
}

pub fn set_interactive_mode_internal(app: &AppHandle, mode: InteractiveMode) {
    let state = app.state::<OverlayRuntimeState>();
    *state.interactive_mode.lock().unwrap() = mode;

    if let Some(win) = app.get_webview_window("overlay") {
        let interactive = mode != InteractiveMode::Passive;
        let _ = win.set_ignore_cursor_events(!interactive);
        let _ = win.set_focusable(interactive);
        if interactive {
            let _ = win.show();
            let _ = win.set_focus();
        }
    }

    let _ = app.emit_to("overlay", "interactive-mode", mode);
    let _ = app.emit_to("control", "interactive-mode", mode);
}

pub fn update_overlay_bounds(app: &AppHandle, bounds: VirtualBounds) {
    if let Some(win) = app.get_webview_window("overlay") {
        use tauri::{LogicalPosition, LogicalSize, Position, Size};
        let _ = win.set_position(Position::Logical(LogicalPosition::new(
            bounds.logical_x,
            bounds.logical_y,
        )));
        let _ = win.set_size(Size::Logical(LogicalSize::new(
            bounds.logical_w.max(640.0),
            bounds.logical_h.max(480.0),
        )));
    }
}

/// Opens the Terrarium, creating its window first if needed. The window is not created
/// at startup and is destroyed when closed (not just hidden): a hidden WebView2 window
/// still holds its renderer process, GPU context and 3D studio (~100+ MB). Pet state
/// lives in the backend and the overlay, so nothing is lost by closing it.
pub fn show_control_window(app: &AppHandle) {
    let win = match app.get_webview_window("control") {
        Some(win) => win,
        None => match create_control_window(app) {
            Ok(win) => win,
            Err(e) => {
                eprintln!("{{\"level\":\"error\",\"event\":\"control_window_create_failed\",\"error\":{:?}}}", e.to_string());
                return;
            }
        },
    };
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
}

fn create_control_window(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "control")
        .cloned()
        .ok_or_else(|| tauri::Error::WindowNotFound)?;
    tauri::WebviewWindowBuilder::from_config(app, &config)?.build()
}
