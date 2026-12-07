//! Local persistence for the offline assistant (reminders and active Pomodoro timer).
//! Bounded, validated, written only when state changes, never per frame.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const MAX_REMINDERS: usize = 10;
pub const MAX_REMINDER_CHARS: usize = 120;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredReminder {
    pub id: u32,
    pub text: String,
    pub due_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredAssistantState {
    #[serde(default)]
    pub reminders: Vec<StoredReminder>,
    #[serde(default = "default_idle")]
    pub active_phase: String,
    #[serde(default)]
    pub phase_ends_at_epoch_ms: Option<u64>,
    #[serde(default)]
    pub round: u32,
}

fn default_idle() -> String {
    "idle".to_string()
}

impl Default for StoredAssistantState {
    fn default() -> Self {
        Self {
            reminders: Vec::new(),
            active_phase: default_idle(),
            phase_ends_at_epoch_ms: None,
            round: 0,
        }
    }
}

pub fn assistant_path(config_path: &Path) -> PathBuf {
    config_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("assistant.json")
}

pub fn sanitize(mut state: StoredAssistantState) -> StoredAssistantState {
    state.reminders.retain(|r| !r.text.trim().is_empty() && r.due_at_epoch_ms > 0);
    for r in &mut state.reminders {
        r.text = r.text.trim().chars().take(MAX_REMINDER_CHARS).collect();
    }
    state.reminders.sort_by_key(|r| r.due_at_epoch_ms);
    state.reminders.truncate(MAX_REMINDERS);

    if state.active_phase != "focus" && state.active_phase != "break" {
        state.active_phase = default_idle();
        state.phase_ends_at_epoch_ms = None;
        state.round = 0;
    } else if state.phase_ends_at_epoch_ms.is_none() {
        state.active_phase = default_idle();
        state.round = 0;
    }
    state
}

pub fn load_state(path: &Path) -> StoredAssistantState {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<StoredAssistantState>(&raw)
            .map(sanitize)
            .unwrap_or_default(),
        Err(_) => StoredAssistantState::default(),
    }
}

pub fn save_state(path: &Path, state: StoredAssistantState) -> Result<StoredAssistantState, String> {
    let clean = sanitize(state);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "err.assistant_io".to_string())?;
    }
    let json = serde_json::to_string_pretty(&clean).map_err(|_| "err.assistant_io".to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|_| {
        let _ = fs::remove_file(&tmp);
        "err.assistant_io".to_string()
    })?;
    fs::rename(&tmp, path).map_err(|_| {
        let _ = fs::remove_file(&tmp);
        "err.assistant_io".to_string()
    })?;
    Ok(clean)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_caps_reminders_and_invalid_phases() {
        let mut s = StoredAssistantState {
            reminders: (0..15)
                .map(|i| StoredReminder {
                    id: i + 1,
                    text: format!("  note {i}  "),
                    due_at_epoch_ms: 1_000 + u64::from(15 - i),
                })
                .collect(),
            active_phase: "hacked".to_string(),
            phase_ends_at_epoch_ms: Some(9999),
            round: 3,
        };
        s.reminders.push(StoredReminder {
            id: 99,
            text: "   ".to_string(),
            due_at_epoch_ms: 500,
        });
        let clean = sanitize(s);
        assert_eq!(clean.reminders.len(), MAX_REMINDERS);
        assert_eq!(clean.active_phase, "idle");
        assert_eq!(clean.phase_ends_at_epoch_ms, None);
        assert_eq!(clean.round, 0);
    }

    #[test]
    fn save_and_load_round_trip() {
        let mut dir = std::env::temp_dir();
        dir.push(format!("desk_spider_assist_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = assistant_path(&dir.join("config.json"));
        let saved = save_state(
            &path,
            StoredAssistantState {
                reminders: vec![StoredReminder {
                    id: 1,
                    text: "Drink water".to_string(),
                    due_at_epoch_ms: 1_900_000_000_000,
                }],
                active_phase: "focus".to_string(),
                phase_ends_at_epoch_ms: Some(1_900_000_500_000),
                round: 2,
            },
        )
        .unwrap();
        assert_eq!(load_state(&path), saved);
        let _ = fs::remove_dir_all(&dir);
    }
}
