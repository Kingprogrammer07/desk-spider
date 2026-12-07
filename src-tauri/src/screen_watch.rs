#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenFlash {
    pub strength: f64,
    pub x: f64,
    pub y: f64,
}

/// Computes normalized brightness delta and hotspot coordinates between two 8-bit grayscale frames.
/// Returns `None` when frames differ in size, are empty, or delta is below `threshold`.
pub fn compute_luminance_delta(
    prev: &[u8],
    curr: &[u8],
    width: usize,
    height: usize,
    threshold: f64,
) -> Option<ScreenFlash> {
    let expected = width.checked_mul(height)?;
    if expected == 0 || prev.len() != expected || curr.len() != expected {
        return None;
    }

    let mut total_diff = 0.0f64;
    let mut weighted_x = 0.0f64;
    let mut weighted_y = 0.0f64;
    let mut weight_sum = 0.0f64;

    for y in 0..height {
        for x in 0..width {
            let idx = y * width + x;
            let diff = (curr[idx] as i32 - prev[idx] as i32).abs() as f64 / 255.0;
            total_diff += diff;
            if diff > 0.08 {
                let w = diff * diff;
                weighted_x += (x as f64 + 0.5) / (width as f64) * w;
                weighted_y += (y as f64 + 0.5) / (height as f64) * w;
                weight_sum += w;
            }
        }
    }

    let mean_delta = total_diff / (expected as f64);
    if mean_delta < threshold {
        return None;
    }

    let (nx, ny) = if weight_sum > 1e-6 {
        (
            (weighted_x / weight_sum).clamp(0.0, 1.0),
            (weighted_y / weight_sum).clamp(0.0, 1.0),
        )
    } else {
        (0.5, 0.5)
    };

    Some(ScreenFlash {
        strength: (mean_delta * 3.0).clamp(0.0, 1.0),
        x: nx,
        y: ny,
    })
}

/// Ephemeral in-memory primary screen downsampler (32x18 luma grid).
/// Never writes to disk and never leaves RAM.
#[cfg(windows)]
pub fn capture_luma_32x18() -> Option<Vec<u8>> {
    use std::ffi::c_void;
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
        ReleaseDC, SelectObject, SetStretchBltMode, StretchBlt, BITMAPINFO, BITMAPINFOHEADER,
        BI_RGB, DIB_RGB_COLORS, HALFTONE, SRCCOPY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};

    const W: i32 = 32;
    const H: i32 = 18;

    unsafe {
        let src_w = GetSystemMetrics(SM_CXSCREEN);
        let src_h = GetSystemMetrics(SM_CYSCREEN);
        if src_w <= 0 || src_h <= 0 {
            return None;
        }

        let hdc_screen = GetDC(None);
        if hdc_screen.is_invalid() {
            return None;
        }

        let hdc_mem = CreateCompatibleDC(Some(hdc_screen));
        let hbm = CreateCompatibleBitmap(hdc_screen, W, H);
        let old = SelectObject(hdc_mem, hbm.into());

        let _ = SetStretchBltMode(hdc_mem, HALFTONE);
        let ok = StretchBlt(
            hdc_mem,
            0,
            0,
            W,
            H,
            Some(hdc_screen),
            0,
            0,
            src_w,
            src_h,
            SRCCOPY,
        )
        .as_bool();

        let mut out = None;
        if ok {
            let mut bi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: W,
                    biHeight: -H, // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bgra = vec![0u8; (W * H * 4) as usize];
            let lines = GetDIBits(
                hdc_mem,
                hbm,
                0,
                H as u32,
                Some(bgra.as_mut_ptr() as *mut c_void),
                &mut bi,
                DIB_RGB_COLORS,
            );
            if lines > 0 {
                let mut luma = Vec::with_capacity((W * H) as usize);
                for px in bgra.chunks_exact(4) {
                    let b = px[0] as f64;
                    let g = px[1] as f64;
                    let r = px[2] as f64;
                    let y = (0.2126 * r + 0.7152 * g + 0.0722 * b).clamp(0.0, 255.0) as u8;
                    luma.push(y);
                }
                out = Some(luma);
            }
        }

        let _ = SelectObject(hdc_mem, old);
        let _ = DeleteObject(hbm.into());
        let _ = DeleteDC(hdc_mem);
        let _ = ReleaseDC(None, hdc_screen);
        out
    }
}

#[cfg(not(windows))]
pub fn capture_luma_32x18() -> Option<Vec<u8>> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identical_frames_produce_no_flash() {
        let a = vec![100u8; 32 * 18];
        let b = vec![100u8; 32 * 18];
        assert!(compute_luminance_delta(&a, &b, 32, 18, 0.05).is_none());
    }

    #[test]
    fn localized_bright_flash_returns_hotspot_coords() {
        let a = vec![20u8; 32 * 18];
        let mut b = vec![20u8; 32 * 18];
        // Bright flash in bottom-right quadrant
        for y in 12..18 {
            for x in 20..32 {
                b[y * 32 + x] = 245;
            }
        }
        let flash = compute_luminance_delta(&a, &b, 32, 18, 0.04).expect("flash detected");
        assert!(flash.strength > 0.2);
        assert!(flash.x > 0.6);
        assert!(flash.y > 0.6);
    }

    #[test]
    fn mismatched_lengths_return_none_safely() {
        let a = vec![0u8; 10];
        let b = vec![255u8; 12];
        assert!(compute_luminance_delta(&a, &b, 4, 3, 0.01).is_none());
    }
}
