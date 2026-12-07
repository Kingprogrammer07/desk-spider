//! Tauri commands for the AI chat. Thin: checks, then the pure/IO parts in the sibling
//! modules. Keys go in (set/clear) but never come back out; status reports only a state.
//! Only the Terrarium (control window) may use them: the overlay has no business with keys.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State, WebviewWindow};

use super::keystore::{self, KeyState};
use super::{bubble_excerpt, clip_reply, effective_model, http, persona_prompt, providers, validate_turns, AiProvider, ChatTurn};
use crate::settings::SettingsState;

/// Least time between two chat requests: a runaway UI loop cannot burn the user's quota.
const MIN_INTERVAL: Duration = Duration::from_millis(1500);
const CONTROL_WINDOW: &str = "control";

/// One chat request at a time, and not faster than `MIN_INTERVAL`.
#[derive(Default)]
pub struct AiState {
    busy: AtomicBool,
    last_start: Mutex<Option<Instant>>,
}

/// Clears the busy flag however the request ends.
struct BusyGuard<'a>(&'a AtomicBool);

impl<'a> BusyGuard<'a> {
    fn acquire(flag: &'a AtomicBool) -> Result<Self, String> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| BusyGuard(flag))
            .map_err(|_| "err.ai_busy".to_string())
    }
}

impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// Starts a request slot: fails while one is running or the last one started too recently.
fn start_request<'a>(state: &'a AiState, now: Instant) -> Result<BusyGuard<'a>, String> {
    let guard = BusyGuard::acquire(&state.busy)?;
    let mut last = state.last_start.lock().unwrap();
    if last.is_some_and(|t| now.duration_since(t) < MIN_INTERVAL) {
        return Err("err.ai_busy".to_string());
    }
    *last = Some(now);
    Ok(guard)
}

fn require_control(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == CONTROL_WINDOW {
        Ok(())
    } else {
        Err("err.ai_bad_request".to_string())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderStatus {
    provider: AiProvider,
    key: KeyState,
    default_model: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetSay {
    pet_id: String,
    text: String,
}

#[tauri::command(async)]
pub fn ai_status(window: WebviewWindow, settings: State<'_, SettingsState>) -> Result<Vec<AiProviderStatus>, String> {
    require_control(&window)?;
    let dir = keystore::key_dir(&settings.path);
    Ok(AiProvider::ALL
        .iter()
        .map(|&provider| AiProviderStatus {
            provider,
            key: keystore::key_state(&dir, provider),
            default_model: provider.default_model(),
        })
        .collect())
}

#[tauri::command(async)]
pub fn ai_set_key(
    window: WebviewWindow,
    settings: State<'_, SettingsState>,
    provider: AiProvider,
    key: String,
) -> Result<(), String> {
    require_control(&window)?;
    keystore::save_key(&keystore::key_dir(&settings.path), provider, &key)
}

#[tauri::command(async)]
pub fn ai_clear_key(window: WebviewWindow, settings: State<'_, SettingsState>, provider: AiProvider) -> Result<(), String> {
    require_control(&window)?;
    keystore::clear_key(&keystore::key_dir(&settings.path), provider)
}

/// Sends the conversation to `provider` as the given spider and returns its reply. The
/// provider and model come with the request (what the card shows right now), so a
/// settings save still in flight cannot send the message to the previous choice.
/// The reply also appears, shortened, in that spider's speech bubble on the desktop.
#[tauri::command]
#[allow(clippy::too_many_arguments)] // a Tauri command: each argument is one IPC field
pub async fn ai_chat(
    app: AppHandle,
    window: WebviewWindow,
    settings: State<'_, SettingsState>,
    ai: State<'_, AiState>,
    pet_id: String,
    provider: AiProvider,
    model: String,
    turns: Vec<ChatTurn>,
) -> Result<String, String> {
    require_control(&window)?;
    let turns = validate_turns(turns)?;
    let model = effective_model(provider, &model);
    let system = {
        let cfg = settings.config.lock().unwrap();
        let pet = cfg
            .pets
            .iter()
            .find(|p| p.id == pet_id)
            .ok_or_else(|| "err.pet_not_found".to_string())?;
        persona_prompt(pet, cfg.language)
    };
    let _busy = start_request(&ai, Instant::now())?;

    // Key decryption, the HTTP exchange and parsing all block: keep them off the runtime.
    let key_dir = keystore::key_dir(&settings.path);
    let reply = tauri::async_runtime::spawn_blocking(move || {
        let key = keystore::load_key(&key_dir, provider)?.ok_or_else(|| "err.ai_no_key".to_string())?;
        let call = providers::build_call(provider, &model, &key, &system, &turns);
        drop(key);
        http::send(provider, call)
    })
    .await
    .map_err(|_| "err.ai_unavailable".to_string())??;
    let reply = clip_reply(&reply);

    let say = PetSay {
        pet_id,
        text: bubble_excerpt(&reply),
    };
    if let Err(e) = app.emit_to("overlay", "pet-say", say) {
        eprintln!("{{\"level\":\"warn\",\"event\":\"ai_bubble_emit_failed\",\"error\":{:?}}}", e.to_string());
    }
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_request_runs_at_a_time_and_not_too_often() {
        let state = AiState::default();
        let t0 = Instant::now();
        let first = start_request(&state, t0).unwrap();
        assert_eq!(start_request(&state, t0).err().as_deref(), Some("err.ai_busy"));
        drop(first);
        assert_eq!(
            start_request(&state, t0 + Duration::from_millis(500)).err().as_deref(),
            Some("err.ai_busy")
        );
        assert!(start_request(&state, t0 + MIN_INTERVAL).is_ok());
    }
}
