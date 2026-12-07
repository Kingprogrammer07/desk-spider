//! Photo album: PNG portraits of a spider rendered in the Terrarium studio.
//! Only the 3D preview canvas is ever saved, never the desktop (AGENTS.md §3 privacy).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
/// A studio portrait is well under this; anything bigger is not one of ours.
pub const MAX_PHOTO_BYTES: usize = 8 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 24;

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
    if png.len() < PNG_SIGNATURE.len() || png[..PNG_SIGNATURE.len()] != PNG_SIGNATURE {
        return Err("Surat PNG formatida emas.".to_string());
    }
    if png.len() > MAX_PHOTO_BYTES {
        return Err("Surat juda katta.".to_string());
    }
    fs::create_dir_all(dir).map_err(|e| format!("Albom papkasini yaratib bo‘lmadi: {e}"))?;
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = dir.join(format!("{}_{}_{}.png", date_ymd, millis, safe_file_stem(pet_name)));
    fs::write(&path, png).map_err(|e| format!("Suratni saqlab bo‘lmadi: {e}"))?;
    Ok(path)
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
    fn missing_album_counts_as_empty() {
        assert_eq!(count_photos(&temp_album("missing")), 0);
    }
}
