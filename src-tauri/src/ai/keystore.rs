//! API keys at rest: one file per provider under `<config dir>/ai/`, each encrypted with
//! Windows DPAPI for the current user (another account, or a copy of the file on another
//! PC, cannot decrypt it). Keys are read only by the backend when it calls the provider.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::AiProvider;

/// What the Terrarium shows about a provider's key (never the key itself).
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum KeyState {
    Missing,
    Saved,
    /// A file exists but does not decrypt for this Windows user (copied from another PC
    /// or account): the user has to enter the key again.
    Unreadable,
}

const MIN_KEY_CHARS: usize = 20;
const MAX_KEY_CHARS: usize = 256;

/// `<config dir>/ai`, next to config.json.
pub fn key_dir(config_path: &Path) -> PathBuf {
    config_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("ai")
}

fn key_file(dir: &Path, provider: AiProvider) -> PathBuf {
    dir.join(format!("{}.key", provider.slug()))
}

/// A pasted key: printable ASCII without spaces, of a plausible length.
pub fn normalize_key(raw: &str) -> Result<String, String> {
    let key = raw.trim();
    let len = key.chars().count();
    if !(MIN_KEY_CHARS..=MAX_KEY_CHARS).contains(&len) || !key.chars().all(|c| c.is_ascii_graphic()) {
        return Err("err.ai_key_invalid".to_string());
    }
    Ok(key.to_string())
}

fn store_error(event: &str, e: &std::io::Error) -> String {
    eprintln!("{{\"level\":\"error\",\"event\":\"{event}\",\"kind\":\"{:?}\"}}", e.kind());
    "err.ai_key_store".to_string()
}

pub fn save_key(dir: &Path, provider: AiProvider, raw_key: &str) -> Result<(), String> {
    let key = normalize_key(raw_key)?;
    let sealed = dpapi::protect(key.as_bytes())?;
    fs::create_dir_all(dir).map_err(|e| store_error("ai_key_dir_failed", &e))?;
    let path = key_file(dir, provider);
    let tmp = path.with_extension("key.tmp");
    fs::write(&tmp, &sealed).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        store_error("ai_key_write_failed", &e)
    })?;
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        store_error("ai_key_write_failed", &e)
    })
}

/// The saved key, or `None` when there is none. A file that no longer decrypts (copied
/// from another account or PC) counts as no key.
pub fn load_key(dir: &Path, provider: AiProvider) -> Result<Option<String>, String> {
    let sealed = match fs::read(key_file(dir, provider)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(store_error("ai_key_read_failed", &e)),
    };
    match dpapi::unprotect(&sealed) {
        Ok(plain) => Ok(String::from_utf8(plain).ok().and_then(|k| normalize_key(&k).ok())),
        // Logged inside `unprotect` (HRESULT only); for the caller it is simply no key.
        Err(_) => Ok(None),
    }
}

pub fn key_state(dir: &Path, provider: AiProvider) -> KeyState {
    if !key_file(dir, provider).is_file() {
        return KeyState::Missing;
    }
    match load_key(dir, provider) {
        Ok(Some(_)) => KeyState::Saved,
        _ => KeyState::Unreadable,
    }
}

pub fn clear_key(dir: &Path, provider: AiProvider) -> Result<(), String> {
    match fs::remove_file(key_file(dir, provider)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(store_error("ai_key_remove_failed", &e)),
    }
}

#[cfg(windows)]
mod dpapi {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    /// Ties the ciphertext to this app as well as to the Windows user.
    const ENTROPY: &[u8] = b"DeskSpiderPet.ai-key.v1";

    fn blob(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: bytes.len() as u32,
            pbData: bytes.as_ptr() as *mut u8,
        }
    }

    /// Copies a DPAPI output blob, wipes it (it may hold the plain key) and frees it.
    fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        if out.pbData.is_null() {
            return Vec::new();
        }
        let len = out.cbData as usize;
        // SAFETY: DPAPI returned `cbData` valid bytes at `pbData`, allocated with LocalAlloc.
        let bytes = unsafe { std::slice::from_raw_parts(out.pbData, len) }.to_vec();
        // SAFETY: same buffer, still owned by us; volatile writes so the wipe is not elided.
        unsafe {
            for i in 0..len {
                std::ptr::write_volatile(out.pbData.add(i), 0);
            }
        }
        // SAFETY: the buffer came from DPAPI and is freed exactly once.
        unsafe {
            let _ = LocalFree(Some(HLOCAL(out.pbData.cast())));
        }
        bytes
    }

    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(plain);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB::default();
        // SAFETY: the input blobs point at live slices for the duration of the call.
        unsafe {
            CryptProtectData(&input, None, Some(&entropy), None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        }
        .map_err(|e| {
            eprintln!("{{\"level\":\"error\",\"event\":\"ai_key_protect_failed\",\"code\":{}}}", e.code().0);
            "err.ai_key_store".to_string()
        })?;
        Ok(take(out))
    }

    pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(sealed);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB::default();
        // SAFETY: as in `protect`.
        unsafe {
            CryptUnprotectData(&input, None, Some(&entropy), None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        }
        .map_err(|e| {
            eprintln!("{{\"level\":\"warn\",\"event\":\"ai_key_unreadable\",\"code\":{}}}", e.code().0);
            "err.ai_key_store".to_string()
        })?;
        Ok(take(out))
    }
}

#[cfg(not(windows))]
mod dpapi {
    pub fn protect(_plain: &[u8]) -> Result<Vec<u8>, String> {
        Err("err.ai_unsupported".to_string())
    }

    pub fn unprotect(_sealed: &[u8]) -> Result<Vec<u8>, String> {
        Err("err.ai_unsupported".to_string())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("desk-spider-ai-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn keys_round_trip_encrypted_per_provider() {
        let dir = temp_dir("roundtrip");
        let key = "AIzaTestKey_0123456789abcdef";
        save_key(&dir, AiProvider::Gemini, &format!("  {key}\n")).unwrap();
        assert_eq!(key_state(&dir, AiProvider::Gemini), KeyState::Saved);
        assert_eq!(key_state(&dir, AiProvider::Openai), KeyState::Missing);
        let on_disk = fs::read(dir.join("gemini.key")).unwrap();
        assert!(!on_disk.windows(key.len()).any(|w| w == key.as_bytes()), "key must not be stored in plain text");
        assert_eq!(load_key(&dir, AiProvider::Gemini).unwrap().as_deref(), Some(key));
        assert_eq!(load_key(&dir, AiProvider::Openai).unwrap(), None);
        clear_key(&dir, AiProvider::Gemini).unwrap();
        clear_key(&dir, AiProvider::Gemini).unwrap();
        assert_eq!(load_key(&dir, AiProvider::Gemini).unwrap(), None);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_file_that_does_not_decrypt_counts_as_no_key() {
        let dir = temp_dir("garbage");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("openai.key"), b"not a dpapi blob").unwrap();
        assert_eq!(load_key(&dir, AiProvider::Openai).unwrap(), None);
        assert_eq!(key_state(&dir, AiProvider::Openai), KeyState::Unreadable);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_implausible_keys() {
        assert!(normalize_key("short").is_err());
        assert!(normalize_key("has spaces in the middle of it").is_err());
        assert!(normalize_key(&"k".repeat(MAX_KEY_CHARS + 1)).is_err());
        assert!(normalize_key("kalit-ўзбекча-0123456789").is_err());
        assert_eq!(normalize_key(" sk-proj-0123456789abcdefgh ").unwrap(), "sk-proj-0123456789abcdefgh");
    }
}
