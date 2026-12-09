use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWindow {
    pub id: u64,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub is_foreground: bool,
    pub z_index: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenFlashPayload {
    pub strength: f64,
    pub x: f64,
    pub y: f64,
}

/// Where the text cursor (caret) of the focused app is, in logical overlay pixels
/// (top-down, like the cursor). Only this rectangle is read: never the text, the window
/// title or any content.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaretRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Largest caret accepted: anything bigger is not a text cursor (some apps report a
/// whole-control rectangle).
const MAX_CARET_W: i32 = 400;
const MAX_CARET_H: i32 = 200;

/// Converts a caret rectangle in physical screen pixels to overlay coordinates; `None`
/// for empty, implausibly large, or off-desktop rectangles.
pub fn caret_from_screen_rect(left: i32, top: i32, right: i32, bottom: i32, bounds: VirtualBounds) -> Option<CaretRect> {
    let (w, h) = (right - left, bottom - top);
    if w < 0 || h <= 0 || w > MAX_CARET_W || h > MAX_CARET_H {
        return None;
    }
    let inside_x = left >= bounds.phys_x && right <= bounds.phys_x + bounds.phys_w;
    let inside_y = top >= bounds.phys_y && bottom <= bounds.phys_y + bounds.phys_h;
    if !inside_x || !inside_y {
        return None;
    }
    let (x0, y0) = transform_physical_to_logical(left, top, bounds.phys_x, bounds.phys_y, bounds.scale_factor);
    let (x1, y1) = transform_physical_to_logical(right, bottom, bounds.phys_x, bounds.phys_y, bounds.scale_factor);
    Some(CaretRect {
        x: x0,
        y: y0,
        w: (x1 - x0).max(1.0),
        h: y1 - y0,
    })
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSnapshot {
    pub cursor_x: f64,
    pub cursor_y: f64,
    pub cursor_vx: f64,
    pub cursor_vy: f64,
    pub mouse_down: bool,
    pub input_impulse: f64,
    pub screen_flash: Option<ScreenFlashPayload>,
    pub fullscreen_active: bool,
    pub screen_w: f64,
    pub screen_h: f64,
    pub windows: Vec<DesktopWindow>,
    /// Text cursor of the focused app (not ours), when it shows one.
    pub caret: Option<CaretRect>,
    pub timestamp_ms: u64,
}

/// Most frames on an idle desktop repeat the previous snapshot exactly (cursor still,
/// windows still): sending those over IPC 60 times a second only costs CPU. A snapshot is
/// sent when anything but its timestamp changed, or as a heartbeat every `KEEPALIVE`.
pub const SNAPSHOT_KEEPALIVE_MS: u64 = 1000;

pub fn snapshot_worth_sending(prev: Option<&DesktopSnapshot>, next: &DesktopSnapshot) -> bool {
    match prev {
        None => true,
        Some(p) => {
            next.timestamp_ms.saturating_sub(p.timestamp_ms) >= SNAPSHOT_KEEPALIVE_MS
                || DesktopSnapshot { timestamp_ms: next.timestamp_ms, ..p.clone() } != *next
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct VirtualBounds {
    pub phys_x: i32,
    pub phys_y: i32,
    pub phys_w: i32,
    pub phys_h: i32,
    pub scale_factor: f64,
    pub logical_x: f64,
    pub logical_y: f64,
    pub logical_w: f64,
    pub logical_h: f64,
}

#[derive(Debug, Clone)]
pub struct WindowCandidateMeta {
    pub is_self_pid: bool,
    pub is_visible: bool,
    pub is_minimized: bool,
    pub is_cloaked: bool,
    pub is_tool_window: bool,
    pub width: i32,
    pub height: i32,
    pub class_name: String,
}

pub fn transform_physical_to_logical(
    px: i32,
    py: i32,
    origin_x: i32,
    origin_y: i32,
    scale: f64,
) -> (f64, f64) {
    let safe_scale = if scale.is_finite() && scale > 0.1 {
        scale
    } else {
        1.0
    };
    (
        (px - origin_x) as f64 / safe_scale,
        (py - origin_y) as f64 / safe_scale,
    )
}

pub fn rect_physical_to_logical(
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    origin_x: i32,
    origin_y: i32,
    scale: f64,
) -> (f64, f64, f64, f64) {
    let safe_scale = if scale.is_finite() && scale > 0.1 {
        scale
    } else {
        1.0
    };
    let x = (left - origin_x) as f64 / safe_scale;
    let y = (top - origin_y) as f64 / safe_scale;
    let w = (right - left).max(0) as f64 / safe_scale;
    let h = (bottom - top).max(0) as f64 / safe_scale;
    (x, y, w, h)
}

pub fn should_keep_window(meta: &WindowCandidateMeta) -> bool {
    if meta.is_self_pid || !meta.is_visible || meta.is_minimized || meta.is_cloaked {
        return false;
    }
    if meta.is_tool_window {
        return false;
    }
    if meta.width < 48 || meta.height < 28 {
        return false;
    }
    !matches!(
        meta.class_name.as_str(),
        "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Windows.UI.Core.CoreWindow"
    )
}

pub fn is_fullscreen_state(
    quns_fullscreen: bool,
    fg_rect: Option<(i32, i32, i32, i32)>,
    monitor_rect: (i32, i32, i32, i32),
    fg_is_desktop_shell: bool,
) -> bool {
    if quns_fullscreen {
        return true;
    }
    if fg_is_desktop_shell {
        return false;
    }
    if let Some((fl, ft, fr, fb)) = fg_rect {
        let (ml, mt, mr, mb) = monitor_rect;
        let mw = (mr - ml).max(1);
        let mh = (mb - mt).max(1);
        // Full coverage of a monitor (without taskbars/borders) indicates fullscreen media/game.
        return fl <= ml + 2 && ft <= mt + 2 && fr >= mr - 2 && fb >= mb - 2 && (fr - fl) >= mw - 4 && (fb - ft) >= mh - 4;
    }
    false
}

#[cfg(windows)]
pub fn query_virtual_bounds(multi_monitor: bool, scale_factor: f64) -> VirtualBounds {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXSCREEN, SM_CXVIRTUALSCREEN, SM_CYSCREEN, SM_CYVIRTUALSCREEN,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };

    let safe_scale = if scale_factor.is_finite() && scale_factor > 0.1 {
        scale_factor
    } else {
        1.0
    };

    unsafe {
        let (px, py, pw, ph) = if multi_monitor {
            (
                GetSystemMetrics(SM_XVIRTUALSCREEN),
                GetSystemMetrics(SM_YVIRTUALSCREEN),
                GetSystemMetrics(SM_CXVIRTUALSCREEN).max(640),
                GetSystemMetrics(SM_CYVIRTUALSCREEN).max(480),
            )
        } else {
            (
                0,
                0,
                GetSystemMetrics(SM_CXSCREEN).max(640),
                GetSystemMetrics(SM_CYSCREEN).max(480),
            )
        };

        VirtualBounds {
            phys_x: px,
            phys_y: py,
            phys_w: pw,
            phys_h: ph,
            scale_factor: safe_scale,
            logical_x: px as f64 / safe_scale,
            logical_y: py as f64 / safe_scale,
            logical_w: pw as f64 / safe_scale,
            logical_h: ph as f64 / safe_scale,
        }
    }
}

#[cfg(not(windows))]
pub fn query_virtual_bounds(_multi_monitor: bool, scale_factor: f64) -> VirtualBounds {
    VirtualBounds {
        phys_x: 0,
        phys_y: 0,
        phys_w: 1920,
        phys_h: 1080,
        scale_factor,
        logical_x: 0.0,
        logical_y: 0.0,
        logical_w: 1920.0 / scale_factor,
        logical_h: 1080.0 / scale_factor,
    }
}

#[cfg(windows)]
pub fn sample_desktop_snapshot(
    bounds: VirtualBounds,
    last_cursor: &mut (f64, f64),
    last_input_tick: &mut u32,
    impulse_level: &mut f64,
    prev_luma: &mut Option<Vec<u8>>,
    enable_vibration: bool,
    enable_screen_flash: bool,
    last_flash_ms: &mut u64,
    now_ms: u64,
    dt_sec: f64,
) -> DesktopSnapshot {
    use std::ffi::c_void;
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, GetLastInputInfo, LASTINPUTINFO, VK_LBUTTON, VK_RBUTTON,
    };
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongW,
        GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE,
        WS_EX_TOOLWINDOW,
    };

    unsafe {
        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let (cx, cy) = transform_physical_to_logical(
            pt.x,
            pt.y,
            bounds.phys_x,
            bounds.phys_y,
            bounds.scale_factor,
        );
        let safe_dt = dt_sec.max(0.004);
        let cursor_vx = (cx - last_cursor.0) / safe_dt;
        let cursor_vy = (cy - last_cursor.1) / safe_dt;
        *last_cursor = (cx, cy);

        let left_down = (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0;
        let right_down = (GetAsyncKeyState(VK_RBUTTON.0 as i32) as u16 & 0x8000) != 0;
        let mouse_down = left_down || right_down;

        if enable_vibration {
            let mut lii = LASTINPUTINFO {
                cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if GetLastInputInfo(&mut lii).as_bool() {
                if lii.dwTime != *last_input_tick && *last_input_tick != 0 {
                    // Add impulse only on discrete click/key activity (not tiny mouse jitter)
                    let move_dist = (cursor_vx * safe_dt).hypot(cursor_vy * safe_dt);
                    if mouse_down || move_dist < 1.5 {
                        *impulse_level = (*impulse_level + 0.55).clamp(0.0, 1.0);
                    }
                }
                *last_input_tick = lii.dwTime;
            }
        } else {
            *impulse_level = 0.0;
        }
        *impulse_level = (*impulse_level - dt_sec * 2.8).max(0.0);

        let fg_hwnd = GetForegroundWindow();
        let mut fg_class_buf = [0u16; 128];
        let fg_class_len = if !fg_hwnd.0.is_null() {
            GetClassNameW(fg_hwnd, &mut fg_class_buf) as usize
        } else {
            0
        };
        let fg_class = String::from_utf16_lossy(&fg_class_buf[..fg_class_len]);
        let fg_is_shell = matches!(
            fg_class.as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
        );

        let quns_fs = match SHQueryUserNotificationState() {
            Ok(state) => {
                // Do NOT treat QUNS_BUSY alone as fullscreen, because Windows 11
                // Focus Assist / Do Not Disturb / desktop lock states report QUNS_BUSY.
                state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_PRESENTATION_MODE
            }
            Err(_) => false,
        };

        let mut fg_rect_opt = None;
        let mut mon_rect = (0, 0, bounds.phys_w, bounds.phys_h);
        if !fg_hwnd.0.is_null() {
            let mut fg_pid = 0u32;
            GetWindowThreadProcessId(fg_hwnd, Some(&mut fg_pid));
            if fg_pid != GetCurrentProcessId() {
                let mut r = RECT::default();
                if GetWindowRect(fg_hwnd, &mut r).is_ok() {
                    fg_rect_opt = Some((r.left, r.top, r.right, r.bottom));
                }
                let hmon = MonitorFromWindow(fg_hwnd, MONITOR_DEFAULTTONEAREST);
                let mut mi = MONITORINFO {
                    cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };
                if GetMonitorInfoW(hmon, &mut mi).as_bool() {
                    mon_rect = (
                        mi.rcMonitor.left,
                        mi.rcMonitor.top,
                        mi.rcMonitor.right,
                        mi.rcMonitor.bottom,
                    );
                }
            }
        }
        let fullscreen_active = is_fullscreen_state(quns_fs, fg_rect_opt, mon_rect, fg_is_shell);
        // fg_rect_opt is only set for another process's window: never track our own caret.
        let caret = if fg_rect_opt.is_some() && !fg_is_shell {
            read_text_caret(fg_hwnd, bounds)
        } else {
            None
        };

        struct EnumCtx {
            self_pid: u32,
            fg_hwnd: HWND,
            bounds: VirtualBounds,
            windows: Vec<DesktopWindow>,
        }

        unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut EnumCtx);
            if ctx.windows.len() >= 24 {
                return BOOL(0);
            }

            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            let is_self = pid == ctx.self_pid;

            let is_visible = IsWindowVisible(hwnd).as_bool();
            let is_minimized = IsIconic(hwnd).as_bool();

            let mut cloaked: u32 = 0;
            let _ = DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut c_void,
                std::mem::size_of::<u32>() as u32,
            );

            let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            let is_tool = (ex_style & WS_EX_TOOLWINDOW.0) != 0;

            let mut rect = RECT::default();
            if DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut rect as *mut RECT as *mut c_void,
                std::mem::size_of::<RECT>() as u32,
            )
            .is_err()
            {
                let _ = GetWindowRect(hwnd, &mut rect);
            }

            let mut cls = [0u16; 96];
            let cls_len = GetClassNameW(hwnd, &mut cls) as usize;
            let class_name = String::from_utf16_lossy(&cls[..cls_len]);

            let meta = WindowCandidateMeta {
                is_self_pid: is_self,
                is_visible,
                is_minimized,
                is_cloaked: cloaked != 0,
                is_tool_window: is_tool,
                width: rect.right - rect.left,
                height: rect.bottom - rect.top,
                class_name,
            };

            if should_keep_window(&meta) {
                let (x, y, w, h) = rect_physical_to_logical(
                    rect.left,
                    rect.top,
                    rect.right,
                    rect.bottom,
                    ctx.bounds.phys_x,
                    ctx.bounds.phys_y,
                    ctx.bounds.scale_factor,
                );
                let z = ctx.windows.len();
                ctx.windows.push(DesktopWindow {
                    id: hwnd.0 as usize as u64,
                    x,
                    y,
                    w,
                    h,
                    is_foreground: hwnd == ctx.fg_hwnd,
                    z_index: z,
                });
            }

            BOOL(1)
        }

        let mut ctx = EnumCtx {
            self_pid: GetCurrentProcessId(),
            fg_hwnd,
            bounds,
            windows: Vec::with_capacity(24),
        };
        let _ = EnumWindows(Some(enum_cb), LPARAM(&mut ctx as *mut EnumCtx as isize));

        let mut screen_flash = None;
        if enable_screen_flash && now_ms.saturating_sub(*last_flash_ms) >= 240 {
            *last_flash_ms = now_ms;
            if let Some(curr) = crate::screen_watch::capture_luma_32x18() {
                if let Some(prev) = prev_luma.as_ref() {
                    if let Some(f) =
                        crate::screen_watch::compute_luminance_delta(prev, &curr, 32, 18, 0.05)
                    {
                        screen_flash = Some(ScreenFlashPayload {
                            strength: f.strength,
                            x: f.x * bounds.logical_w,
                            y: f.y * bounds.logical_h,
                        });
                    }
                }
                *prev_luma = Some(curr);
            }
        } else if !enable_screen_flash {
            *prev_luma = None;
        }

        DesktopSnapshot {
            cursor_x: cx,
            cursor_y: cy,
            cursor_vx,
            cursor_vy,
            mouse_down,
            input_impulse: *impulse_level,
            screen_flash,
            fullscreen_active,
            screen_w: bounds.logical_w,
            screen_h: bounds.logical_h,
            windows: ctx.windows,
            caret,
            timestamp_ms: now_ms,
        }
    }
}

/// The focused app's text caret, via GetGUIThreadInfo (the same system caret screen
/// magnifiers follow; Win32 edits, Chromium/Edge/Electron and most editors set it).
#[cfg(windows)]
fn read_text_caret(fg_hwnd: windows::Win32::Foundation::HWND, bounds: VirtualBounds) -> Option<CaretRect> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{GetGUIThreadInfo, GetWindowThreadProcessId, GUITHREADINFO};

    // SAFETY: plain Win32 queries on a window handle; GUITHREADINFO is sized as required.
    unsafe {
        let thread = GetWindowThreadProcessId(fg_hwnd, None);
        if thread == 0 {
            return None;
        }
        let mut info = GUITHREADINFO {
            cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        GetGUIThreadInfo(thread, &mut info).ok()?;
        if info.hwndCaret.0.is_null() {
            return None;
        }
        let r = info.rcCaret;
        let mut top_left = POINT { x: r.left, y: r.top };
        let mut bottom_right = POINT { x: r.right, y: r.bottom };
        if !ClientToScreen(info.hwndCaret, &mut top_left).as_bool()
            || !ClientToScreen(info.hwndCaret, &mut bottom_right).as_bool()
        {
            return None;
        }
        caret_from_screen_rect(top_left.x, top_left.y, bottom_right.x, bottom_right.y, bounds)
    }
}

#[cfg(not(windows))]
pub fn sample_desktop_snapshot(
    bounds: VirtualBounds,
    _last_cursor: &mut (f64, f64),
    _last_input_tick: &mut u32,
    _impulse_level: &mut f64,
    _prev_luma: &mut Option<Vec<u8>>,
    _enable_vibration: bool,
    _enable_screen_flash: bool,
    _last_flash_ms: &mut u64,
    now_ms: u64,
    _dt_sec: f64,
) -> DesktopSnapshot {
    DesktopSnapshot {
        cursor_x: bounds.logical_w * 0.5,
        cursor_y: bounds.logical_h * 0.5,
        cursor_vx: 0.0,
        cursor_vy: 0.0,
        mouse_down: false,
        input_impulse: 0.0,
        screen_flash: None,
        fullscreen_active: false,
        screen_w: bounds.logical_w,
        screen_h: bounds.logical_h,
        windows: vec![],
        caret: None,
        timestamp_ms: now_ms,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bounds_150() -> VirtualBounds {
        VirtualBounds {
            phys_x: 0,
            phys_y: 0,
            phys_w: 2560,
            phys_h: 1440,
            scale_factor: 1.5,
            logical_x: 0.0,
            logical_y: 0.0,
            logical_w: 2560.0 / 1.5,
            logical_h: 960.0,
        }
    }

    fn snap(ts: u64, cursor_x: f64) -> DesktopSnapshot {
        DesktopSnapshot {
            cursor_x,
            cursor_y: 100.0,
            cursor_vx: 0.0,
            cursor_vy: 0.0,
            mouse_down: false,
            input_impulse: 0.0,
            screen_flash: None,
            fullscreen_active: false,
            screen_w: 1707.0,
            screen_h: 960.0,
            windows: vec![],
            caret: None,
            timestamp_ms: ts,
        }
    }

    #[test]
    fn unchanged_snapshots_are_not_resent_except_as_a_heartbeat() {
        let first = snap(1000, 50.0);
        assert!(snapshot_worth_sending(None, &first));
        assert!(!snapshot_worth_sending(Some(&first), &snap(1016, 50.0)), "nothing changed");
        assert!(snapshot_worth_sending(Some(&first), &snap(1016, 51.0)), "cursor moved");
        assert!(snapshot_worth_sending(Some(&first), &snap(1000 + SNAPSHOT_KEEPALIVE_MS, 50.0)), "heartbeat");
    }

    #[test]
    fn caret_is_converted_to_logical_pixels() {
        let c = caret_from_screen_rect(300, 600, 302, 630, bounds_150()).unwrap();
        assert_eq!((c.x, c.y), (200.0, 400.0));
        assert!((c.h - 20.0).abs() < 1e-9);
        assert!(c.w >= 1.0);
    }

    #[test]
    fn implausible_carets_are_ignored() {
        let b = bounds_150();
        assert_eq!(caret_from_screen_rect(10, 10, 10, 10, b), None, "empty");
        assert_eq!(caret_from_screen_rect(0, 0, 900, 30, b), None, "a whole control, not a caret");
        assert_eq!(caret_from_screen_rect(-50, 10, -48, 30, b), None, "off the desktop");
        assert_eq!(caret_from_screen_rect(2600, 10, 2602, 30, b), None, "on a monitor not covered");
    }

    fn base_meta() -> WindowCandidateMeta {
        WindowCandidateMeta {
            is_self_pid: false,
            is_visible: true,
            is_minimized: false,
            is_cloaked: false,
            is_tool_window: false,
            width: 800,
            height: 600,
            class_name: "Chrome_WidgetWin_1".to_string(),
        }
    }

    #[test]
    fn physical_to_logical_handles_150_dpi_and_negative_left_monitor() {
        let (x, y) = transform_physical_to_logical(-960, 540, -1920, 0, 1.5);
        assert!((x - 640.0).abs() < 1e-6);
        assert!((y - 360.0).abs() < 1e-6);

        let (rx, ry, rw, rh) = rect_physical_to_logical(0, 0, 2560, 1440, 0, 0, 1.5);
        assert!((rx - 0.0).abs() < 1e-6);
        assert!((ry - 0.0).abs() < 1e-6);
        assert!((rw - 1706.666666).abs() < 1e-3);
        assert!((rh - 960.0).abs() < 1e-3);
    }

    #[test]
    fn filters_cloaked_minimized_self_tiny_and_shell_windows() {
        assert!(should_keep_window(&base_meta()));

        let mut m = base_meta();
        m.is_cloaked = true;
        assert!(!should_keep_window(&m));

        let mut m = base_meta();
        m.is_minimized = true;
        assert!(!should_keep_window(&m));

        let mut m = base_meta();
        m.is_self_pid = true;
        assert!(!should_keep_window(&m));

        let mut m = base_meta();
        m.width = 20;
        assert!(!should_keep_window(&m));

        let mut m = base_meta();
        m.class_name = "Progman".to_string();
        assert!(!should_keep_window(&m));
    }

    #[test]
    fn fullscreen_detection_respects_quns_and_ignores_desktop_shell() {
        assert!(is_fullscreen_state(true, None, (0, 0, 1920, 1080), false));
        assert!(!is_fullscreen_state(
            false,
            Some((0, 0, 1920, 1080)),
            (0, 0, 1920, 1080),
            true
        ));
        assert!(is_fullscreen_state(
            false,
            Some((0, 0, 1920, 1080)),
            (0, 0, 1920, 1080),
            false
        ));
        assert!(!is_fullscreen_state(
            false,
            Some((100, 100, 1200, 800)),
            (0, 0, 1920, 1080),
            false
        ));
    }
}
