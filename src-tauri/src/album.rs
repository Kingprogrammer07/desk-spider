//! Photo album: PNG portraits of a spider rendered in the Terrarium studio.
//! Only the 3D preview canvas is ever saved, never the desktop (AGENTS.md §3 privacy).

use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
/// A studio portrait is well under this; anything bigger is not one of ours.
pub const MAX_PHOTO_BYTES: usize = 8 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 24;
/// Keeps a runaway caller from filling the disk (500 x ~0.3 MB studio shots).
pub const MAX_PHOTOS: usize = 500;

/// Logs the OS detail and returns the code the WebView translates.
fn io_error(e: std::io::Error) -> String {
    eprintln!("{{\"level\":\"error\",\"event\":\"album_io_failed\",\"kind\":\"{:?}\"}}", e.kind());
    "err.album_io".to_string()
}

/// `<config dir>/album`, next to config.json.
pub fn album_dir(config_path: &Path) -> PathBuf {
    config_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("album")
}

/// Keeps letters, digits, '-' and '_' so a pet name can never escape the album folder.
pub fn safe_file_stem(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(MAX_NAME_CHARS)
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        "spider".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Validates and writes one PNG; returns the saved file's path.
pub fn save_photo(dir: &Path, pet_name: &str, date_ymd: &str, png: &[u8]) -> Result<PathBuf, String> {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    save_photo_at(dir, pet_name, date_ymd, millis, png, MAX_PHOTOS)
}

/// `save_photo` with an explicit timestamp and album limit (for tests). Never overwrites a file.
pub fn save_photo_at(
    dir: &Path,
    pet_name: &str,
    date_ymd: &str,
    stamp: u128,
    png: &[u8],
    max_photos: usize,
) -> Result<PathBuf, String> {
    if png.len() < PNG_SIGNATURE.len() || png[..PNG_SIGNATURE.len()] != PNG_SIGNATURE {
        return Err("err.photo_invalid".to_string());
    }
    if png.len() > MAX_PHOTO_BYTES {
        return Err("err.photo_invalid".to_string());
    }
    if count_photos(dir) >= max_photos {
        return Err("err.album_full".to_string());
    }
    fs::create_dir_all(dir).map_err(io_error)?;
    let stem = format!("{}_{}_{}", date_ymd, stamp, safe_file_stem(pet_name));
    for attempt in 0..100u32 {
        let name = if attempt == 0 { format!("{stem}.png") } else { format!("{stem}_{attempt}.png") };
        let path = dir.join(name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                file.write_all(png).map_err(io_error)?;
                return Ok(path);
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(io_error(e)),
        }
    }
    Err("err.album_io".to_string())
}

pub fn count_photos(dir: &Path) -> usize {
    fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("png")))
                .count()
        })
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_album(name: &str) -> PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("desk_spider_album_{}_{}", std::process::id(), name));
        let _ = fs::remove_dir_all(&p);
        p
    }

    fn tiny_png() -> Vec<u8> {
        let mut v = PNG_SIGNATURE.to_vec();
        v.extend_from_slice(&[0u8; 16]);
        v
    }

    #[test]
    fn names_cannot_escape_the_album_folder() {
        assert_eq!(safe_file_stem("../../Windows/evil"), "Windows_evil");
        assert_eq!(safe_file_stem("Vesper II"), "Vesper_II");
        assert_eq!(safe_file_stem("..."), "spider");
        assert_eq!(safe_file_stem("O‘rgimchak"), "O_rgimchak");
    }

    #[test]
    fn saves_only_real_pngs_within_the_size_limit() {
        let dir = temp_album("save");
        assert!(save_photo(&dir, "Vesper", "2026-12-07", b"not a png").is_err());
        let mut huge = tiny_png();
        huge.resize(MAX_PHOTO_BYTES + 1, 0);
        assert!(save_photo(&dir, "Vesper", "2026-12-07", &huge).is_err());

        let path = save_photo(&dir, "../Vesper", "2026-12-07", &tiny_png()).expect("saved");
        assert_eq!(path.parent().unwrap(), dir.as_path());
        assert!(path.file_name().unwrap().to_string_lossy().starts_with("2026-12-07_"));
        assert_eq!(count_photos(&dir), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn photos_taken_in_the_same_millisecond_do_not_overwrite_each_other() {
        let dir = temp_album("collide");
        let a = save_photo_at(&dir, "Vesper", "2026-12-07", 42, &tiny_png(), 10).unwrap();
        let b = save_photo_at(&dir, "Vesper", "2026-12-07", 42, &tiny_png(), 10).unwrap();
        assert_ne!(a, b);
        assert_eq!(count_photos(&dir), 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_full_album_refuses_more_photos() {
        let dir = temp_album("quota");
        for i in 0..3 {
            save_photo_at(&dir, "Vesper", "2026-12-07", i, &tiny_png(), 3).unwrap();
        }
        assert!(save_photo_at(&dir, "Vesper", "2026-12-07", 9, &tiny_png(), 3).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_album_counts_as_empty() {
        assert_eq!(count_photos(&temp_album("missing")), 0);
    }
}
