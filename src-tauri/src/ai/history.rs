//! Per-spider optional AI conversation history stored locally under `<config dir>/ai/`.
//! Accessible only from the Terrarium (`control` window via commands.rs). Never logs or stores
//! user desktop telemetry, only explicit chat turns clipped to safe bounds.

use std::fs;
use std::path::{Path, PathBuf};

use crate::album::safe_file_stem;

use super::{clip_reply, ChatRole, ChatTurn, MAX_TURN_CHARS};

pub const MAX_SAVED_TURNS: usize = 30;

fn history_file(dir: &Path, pet_id: &str) -> PathBuf {
    dir.join(format!("history_{}.json", safe_file_stem(pet_id)))
}

fn sanitize_history(turns: Vec<ChatTurn>) -> Vec<ChatTurn> {
    let mut clean: Vec<ChatTurn> = turns
        .into_iter()
        .filter_map(|t| {
            let trimmed = t.text.trim();
            if trimmed.is_empty() {
                return None;
            }
            let text = match t.role {
                ChatRole::User => trimmed.chars().take(MAX_TURN_CHARS).collect(),
                ChatRole::Assistant => clip_reply(trimmed),
            };
            Some(ChatTurn { role: t.role, text })
        })
        .collect();
    // Ensure alternating sequence starting with User.
    while clean.first().is_some_and(|t| t.role != ChatRole::User) {
        clean.remove(0);
    }
    if clean.len() > MAX_SAVED_TURNS {
        let excess = clean.len() - MAX_SAVED_TURNS;
        clean.drain(..excess);
        while clean.first().is_some_and(|t| t.role != ChatRole::User) {
            clean.remove(0);
        }
    }
    clean
}

pub fn load_history(dir: &Path, pet_id: &str) -> Vec<ChatTurn> {
    let Ok(raw) = fs::read_to_string(history_file(dir, pet_id)) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<ChatTurn>>(&raw)
        .map(sanitize_history)
        .unwrap_or_default()
}

pub fn save_history(dir: &Path, pet_id: &str, turns: Vec<ChatTurn>) -> Result<(), String> {
    let clean = sanitize_history(turns);
    fs::create_dir_all(dir).map_err(|_| "err.ai_key_store".to_string())?;
    let path = history_file(dir, pet_id);
    let tmp = path.with_extension("json.tmp");
    let json = serde_json::to_string(&clean).map_err(|_| "err.ai_key_store".to_string())?;
    fs::write(&tmp, json).map_err(|_| {
        let _ = fs::remove_file(&tmp);
        "err.ai_key_store".to_string()
    })?;
    fs::rename(&tmp, &path).map_err(|_| {
        let _ = fs::remove_file(&tmp);
        "err.ai_key_store".to_string()
    })?;
    Ok(())
}

pub fn clear_history(dir: &Path, pet_id: &str) -> Result<(), String> {
    match fs::remove_file(history_file(dir, pet_id)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("err.ai_key_store".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_round_trip_and_safe_pet_id() {
        let mut dir = std::env::temp_dir();
        dir.push(format!("desk_spider_ai_hist_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let turns: Vec<ChatTurn> = (0..40)
            .map(|i| ChatTurn {
                role: if i % 2 == 0 { ChatRole::User } else { ChatRole::Assistant },
                text: format!("msg {i}"),
            })
            .collect();
        save_history(&dir, "../../evil/pet", turns).unwrap();
        let loaded = load_history(&dir, "../../evil/pet");
        assert!(loaded.len() <= MAX_SAVED_TURNS);
        assert_eq!(loaded.first().unwrap().role, ChatRole::User);
        clear_history(&dir, "../../evil/pet").unwrap();
        assert!(load_history(&dir, "../../evil/pet").is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
