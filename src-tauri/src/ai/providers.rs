//! Request building and response parsing for each provider. Pure functions over JSON, so
//! every wire shape is unit tested without the network.
//!
//! - Gemini: `POST /v1beta/models/{model}:generateContent`, key in `x-goog-api-key`.
//! - OpenAI: `POST /v1/responses` (Responses API), key as a Bearer token, `store: false`.
//! - Anthropic: `POST /v1/messages`, adaptive thinking at low effort, with server-side
//!   refusal fallbacks (`fallbacks: "default"` + its beta header).
//!
//! The tuning fields (Gemini `thinkingLevel`, Claude thinking/effort/fallbacks) are sent
//! only with the provider's default model, which is known to accept them; a model the
//! user typed in gets a plain request so older models do not answer 400.

use std::fmt;

use serde_json::{json, Value};

use super::{AiProvider, ChatRole, ChatTurn, MAX_OUTPUT_TOKENS};

const ANTHROPIC_VERSION: &str = "2023-06-01";
const ANTHROPIC_FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";

/// One HTTP exchange to make. Header values may hold the API key, so `Debug` hides them.
pub struct HttpCall {
    pub url: String,
    pub headers: Vec<(&'static str, String)>,
    pub body: Value,
}

impl fmt::Debug for HttpCall {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let names: Vec<&str> = self.headers.iter().map(|(name, _)| *name).collect();
        f.debug_struct("HttpCall")
            .field("url", &self.url)
            .field("headers", &names)
            .finish_non_exhaustive()
    }
}

pub fn build_call(provider: AiProvider, model: &str, key: &str, system: &str, turns: &[ChatTurn]) -> HttpCall {
    let tuned = model == provider.default_model();
    match provider {
        AiProvider::Gemini => {
            let mut generation = json!({ "maxOutputTokens": MAX_OUTPUT_TOKENS });
            if tuned {
                // Thinking tokens count toward maxOutputTokens: keep them low for chat.
                generation["thinkingConfig"] = json!({ "thinkingLevel": "low" });
            }
            HttpCall {
                url: format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"),
                headers: vec![("x-goog-api-key", key.to_string())],
                body: json!({
                    "system_instruction": { "parts": [{ "text": system }] },
                    "contents": turns.iter().map(|t| json!({
                        "role": if t.role == ChatRole::User { "user" } else { "model" },
                        "parts": [{ "text": t.text }],
                    })).collect::<Vec<_>>(),
                    "generationConfig": generation,
                }),
            }
        }
        AiProvider::Openai => HttpCall {
            url: "https://api.openai.com/v1/responses".to_string(),
            headers: vec![("authorization", format!("Bearer {key}"))],
            body: json!({
                "model": model,
                "instructions": system,
                "input": turns.iter().map(|t| json!({
                    "role": if t.role == ChatRole::User { "user" } else { "assistant" },
                    "content": t.text,
                })).collect::<Vec<_>>(),
                "max_output_tokens": MAX_OUTPUT_TOKENS,
                // A pet chat is not worth keeping on OpenAI's side.
                "store": false,
            }),
        },
        AiProvider::Anthropic => {
            let mut headers = vec![
                ("x-api-key", key.to_string()),
                ("anthropic-version", ANTHROPIC_VERSION.to_string()),
            ];
            let mut body = json!({
                "model": model,
                "max_tokens": MAX_OUTPUT_TOKENS,
                "system": system,
                "messages": turns.iter().map(|t| json!({
                    "role": if t.role == ChatRole::User { "user" } else { "assistant" },
                    "content": t.text,
                })).collect::<Vec<_>>(),
            });
            if tuned {
                headers.push(("anthropic-beta", ANTHROPIC_FALLBACK_BETA.to_string()));
                body["thinking"] = json!({ "type": "adaptive" });
                body["output_config"] = json!({ "effort": "low" });
                body["fallbacks"] = json!("default");
            }
            HttpCall {
                url: "https://api.anthropic.com/v1/messages".to_string(),
                headers,
                body,
            }
        }
        AiProvider::Ollama => {
            let mut messages = vec![json!({ "role": "system", "content": system })];
            for t in turns {
                messages.push(json!({
                    "role": if t.role == ChatRole::User { "user" } else { "assistant" },
                    "content": t.text,
                }));
            }
            HttpCall {
                url: "http://127.0.0.1:11434/v1/chat/completions".to_string(),
                headers: Vec::new(),
                body: json!({
                    "model": model,
                    "messages": messages,
                    "max_tokens": MAX_OUTPUT_TOKENS,
                    "stream": false,
                }),
            }
        }
    }
}

/// Reads the reply text out of a successful (2xx) response body.
pub fn parse_reply(provider: AiProvider, body: &Value) -> Result<String, String> {
    let text = match provider {
        AiProvider::Gemini => parse_gemini(body)?,
        AiProvider::Openai => parse_openai(body)?,
        AiProvider::Anthropic => parse_anthropic(body)?,
        AiProvider::Ollama => parse_ollama(body)?,
    };
    let text = text.trim().to_string();
    if !text.is_empty() {
        Ok(text)
    } else if hit_output_limit(provider, body) {
        Err("err.ai_cut_off".to_string())
    } else {
        Err("err.ai_empty".to_string())
    }
}

/// True when the reply stopped at the output-token ceiling (all of it went to thinking).
fn hit_output_limit(provider: AiProvider, body: &Value) -> bool {
    match provider {
        AiProvider::Gemini => body.pointer("/candidates/0/finishReason").and_then(Value::as_str) == Some("MAX_TOKENS"),
        AiProvider::Openai => body.get("status").and_then(Value::as_str) == Some("incomplete"),
        AiProvider::Anthropic => body.get("stop_reason").and_then(Value::as_str) == Some("max_tokens"),
        AiProvider::Ollama => {
            body.pointer("/choices/0/finish_reason").and_then(Value::as_str) == Some("length")
        }
    }
}

fn refused() -> String {
    "err.ai_refused".to_string()
}

fn parse_gemini(body: &Value) -> Result<String, String> {
    if body.pointer("/promptFeedback/blockReason").is_some() {
        return Err(refused());
    }
    let candidate = body.pointer("/candidates/0").ok_or_else(|| "err.ai_empty".to_string())?;
    let parts = candidate.pointer("/content/parts").and_then(Value::as_array);
    let text: String = parts
        .into_iter()
        .flatten()
        .filter(|p| !p.get("thought").and_then(Value::as_bool).unwrap_or(false))
        .filter_map(|p| p.get("text").and_then(Value::as_str))
        .collect();
    let finish = candidate.get("finishReason").and_then(Value::as_str).unwrap_or("");
    if text.trim().is_empty()
        && matches!(finish, "SAFETY" | "PROHIBITED_CONTENT" | "BLOCKLIST" | "SPII" | "RECITATION")
    {
        return Err(refused());
    }
    Ok(text)
}

fn parse_openai(body: &Value) -> Result<String, String> {
    let mut text = String::new();
    let mut refusal = false;
    for item in body.get("output").and_then(Value::as_array).into_iter().flatten() {
        if item.get("type").and_then(Value::as_str) != Some("message") {
            continue; // reasoning items and the like
        }
        for part in item.get("content").and_then(Value::as_array).into_iter().flatten() {
            match part.get("type").and_then(Value::as_str) {
                Some("output_text") => text.push_str(part.get("text").and_then(Value::as_str).unwrap_or("")),
                Some("refusal") => refusal = true,
                _ => {}
            }
        }
    }
    if text.trim().is_empty() && refusal {
        return Err(refused());
    }
    Ok(text)
}

fn parse_anthropic(body: &Value) -> Result<String, String> {
    // Check the stop reason before reading content: a refusal may carry partial text.
    if body.get("stop_reason").and_then(Value::as_str) == Some("refusal") {
        return Err(refused());
    }
    Ok(body
        .get("content")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|block| block.get("type").and_then(Value::as_str) == Some("text"))
        .filter_map(|block| block.get("text").and_then(Value::as_str))
        .collect())
}

fn parse_ollama(body: &Value) -> Result<String, String> {
    Ok(body
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string())
}

/// Maps a non-2xx response to an `err.*` code the WebView translates.
pub fn classify_failure(provider: AiProvider, status: u16, body: &Value) -> &'static str {
    match status {
        401 | 403 => "err.ai_bad_key",
        // Gemini answers a wrong key with 400 INVALID_ARGUMENT / API_KEY_INVALID.
        400 if provider == AiProvider::Gemini && gemini_key_invalid(body) => "err.ai_bad_key",
        402 => "err.ai_quota",
        // OpenAI: an empty balance is a 429 too, but waiting does not help.
        429 if body.pointer("/error/code").and_then(Value::as_str) == Some("insufficient_quota") => "err.ai_quota",
        // Anthropic: an empty credit balance is a 400 invalid_request_error.
        400 if provider == AiProvider::Anthropic && anthropic_out_of_credit(body) => "err.ai_quota",
        429 => "err.ai_rate_limited",
        400 | 404 | 413 | 422 => "err.ai_bad_request",
        _ => "err.ai_unavailable",
    }
}

fn anthropic_out_of_credit(body: &Value) -> bool {
    body.pointer("/error/message")
        .and_then(Value::as_str)
        .is_some_and(|m| m.to_ascii_lowercase().contains("credit balance"))
}

fn gemini_key_invalid(body: &Value) -> bool {
    let details = body.pointer("/error/details").and_then(Value::as_array);
    details
        .into_iter()
        .flatten()
        .any(|d| d.get("reason").and_then(Value::as_str) == Some("API_KEY_INVALID"))
}

/// A short, key-free description of a provider error for the log: only the error's type
/// or code, never its message (some providers echo part of the key in the message).
pub fn error_kind(body: &Value) -> String {
    let kind = body
        .pointer("/error/type")
        .or_else(|| body.pointer("/error/status"))
        .or_else(|| body.pointer("/error/code"))
        .map(|v| match v {
            Value::String(s) => s.clone(),
            other => other.to_string(),
        })
        .unwrap_or_default();
    kind.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .take(48)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "test-key-0000000000000000";

    fn convo() -> Vec<ChatTurn> {
        vec![
            ChatTurn { role: ChatRole::User, text: "Salom".into() },
            ChatTurn { role: ChatRole::Assistant, text: "Salom!".into() },
            ChatTurn { role: ChatRole::User, text: "2+2?".into() },
        ]
    }

    #[test]
    fn gemini_request_uses_header_key_and_model_role() {
        let call = build_call(AiProvider::Gemini, "gemini-3.8-flash", KEY, "SYS", &convo());
        assert_eq!(
            call.url,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent"
        );
        assert!(!call.url.contains(KEY));
        assert_eq!(call.headers, vec![("x-goog-api-key", KEY.to_string())]);
        assert_eq!(call.body["system_instruction"]["parts"][0]["text"], "SYS");
        assert_eq!(call.body["generationConfig"]["thinkingConfig"]["thinkingLevel"], "low");
        let custom = build_call(AiProvider::Gemini, "gemini-old", KEY, "SYS", &convo());
        assert!(custom.body["generationConfig"].get("thinkingConfig").is_none());
        assert_eq!(call.body["contents"][1]["role"], "model");
        assert_eq!(call.body["contents"][2]["parts"][0]["text"], "2+2?");
    }

    #[test]
    fn openai_request_is_a_stateless_responses_call() {
        let call = build_call(AiProvider::Openai, "gpt-6.2-astra", KEY, "SYS", &convo());
        assert_eq!(call.url, "https://api.openai.com/v1/responses");
        assert_eq!(call.headers[0], ("authorization", format!("Bearer {KEY}")));
        assert_eq!(call.body["instructions"], "SYS");
        assert_eq!(call.body["store"], false);
        assert_eq!(call.body["input"][1]["role"], "assistant");
    }

    #[test]
    fn anthropic_request_uses_adaptive_thinking_and_refusal_fallbacks() {
        let call = build_call(AiProvider::Anthropic, "claude-opus-5", KEY, "SYS", &convo());
        assert_eq!(call.url, "https://api.anthropic.com/v1/messages");
        assert!(call.headers.contains(&("anthropic-beta", "server-side-fallback-2026-07-01".to_string())));
        assert!(call.headers.contains(&("anthropic-version", "2023-06-01".to_string())));
        assert_eq!(call.body["thinking"]["type"], "adaptive");
        assert_eq!(call.body["output_config"]["effort"], "low");
        assert_eq!(call.body["fallbacks"], "default");
        assert_eq!(call.body["system"], "SYS");
        assert_eq!(call.body["messages"][2]["role"], "user");
        let custom = build_call(AiProvider::Anthropic, "claude-sonnet-4-5", KEY, "SYS", &convo());
        assert!(custom.body.get("thinking").is_none() && custom.body.get("fallbacks").is_none());
        assert!(!custom.headers.iter().any(|(name, _)| *name == "anthropic-beta"));
    }

    #[test]
    fn ollama_request_targets_loopback_without_key() {
        let call = build_call(AiProvider::Ollama, "llama3.2", "", "SYS", &convo());
        assert_eq!(call.url, "http://127.0.0.1:11434/v1/chat/completions");
        assert!(call.headers.is_empty());
        assert_eq!(call.body["messages"][0]["role"], "system");
        assert_eq!(call.body["messages"][1]["content"], "Salom");
        assert_eq!(call.body["stream"], false);
        let reply = json!({"choices":[{"finish_reason":"stop","message":{"content":"Salom!"}}]});
        assert_eq!(parse_reply(AiProvider::Ollama, &reply).unwrap(), "Salom!");
        let cut = json!({"choices":[{"finish_reason":"length","message":{"content":""}}]});
        assert_eq!(parse_reply(AiProvider::Ollama, &cut).unwrap_err(), "err.ai_cut_off");
    }

    #[test]
    fn debug_output_never_shows_the_key() {
        for p in AiProvider::ALL {
            let call = build_call(p, p.default_model(), KEY, "SYS", &convo());
            assert!(!format!("{call:?}").contains(KEY));
        }
    }

    #[test]
    fn parses_gemini_text_and_skips_thoughts() {
        let body = json!({"candidates":[{"content":{"parts":[
            {"text":"thinking...","thought":true},{"text":"To'rt."}]},"finishReason":"STOP"}]});
        assert_eq!(parse_reply(AiProvider::Gemini, &body).unwrap(), "To'rt.");
        let blocked = json!({"promptFeedback":{"blockReason":"SAFETY"}});
        assert_eq!(parse_reply(AiProvider::Gemini, &blocked).unwrap_err(), "err.ai_refused");
        let safety = json!({"candidates":[{"finishReason":"SAFETY"}]});
        assert_eq!(parse_reply(AiProvider::Gemini, &safety).unwrap_err(), "err.ai_refused");
    }

    #[test]
    fn parses_openai_message_output_and_refusals() {
        let body = json!({"status":"completed","output":[
            {"type":"reasoning","summary":[]},
            {"type":"message","role":"assistant","content":[{"type":"output_text","text":"Four.","annotations":[]}]}]});
        assert_eq!(parse_reply(AiProvider::Openai, &body).unwrap(), "Four.");
        let refusal = json!({"output":[{"type":"message","content":[{"type":"refusal","refusal":"No."}]}]});
        assert_eq!(parse_reply(AiProvider::Openai, &refusal).unwrap_err(), "err.ai_refused");
        let cut = json!({"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"output":[]});
        assert_eq!(parse_reply(AiProvider::Openai, &cut).unwrap_err(), "err.ai_cut_off");
        let empty = json!({"status":"completed","output":[]});
        assert_eq!(parse_reply(AiProvider::Openai, &empty).unwrap_err(), "err.ai_empty");
        let thought_only = json!({"candidates":[{"content":{"parts":[{"text":"hmm","thought":true}]},"finishReason":"MAX_TOKENS"}]});
        assert_eq!(parse_reply(AiProvider::Gemini, &thought_only).unwrap_err(), "err.ai_cut_off");
    }

    #[test]
    fn parses_anthropic_text_blocks_and_checks_stop_reason_first() {
        let body = json!({"stop_reason":"end_turn","content":[
            {"type":"thinking","thinking":""},{"type":"text","text":"Четыре."}]});
        assert_eq!(parse_reply(AiProvider::Anthropic, &body).unwrap(), "Четыре.");
        let refusal = json!({"stop_reason":"refusal","content":[{"type":"text","text":"partial"}]});
        assert_eq!(parse_reply(AiProvider::Anthropic, &refusal).unwrap_err(), "err.ai_refused");
    }

    #[test]
    fn classifies_failures_into_user_facing_codes() {
        let none = json!({});
        assert_eq!(classify_failure(AiProvider::Openai, 401, &none), "err.ai_bad_key");
        assert_eq!(classify_failure(AiProvider::Anthropic, 429, &none), "err.ai_rate_limited");
        assert_eq!(classify_failure(AiProvider::Anthropic, 529, &none), "err.ai_unavailable");
        assert_eq!(classify_failure(AiProvider::Openai, 404, &none), "err.ai_bad_request");
        let bad_key = json!({"error":{"code":400,"status":"INVALID_ARGUMENT",
            "details":[{"reason":"API_KEY_INVALID"}]}});
        assert_eq!(classify_failure(AiProvider::Gemini, 400, &bad_key), "err.ai_bad_key");
        assert_eq!(classify_failure(AiProvider::Gemini, 400, &none), "err.ai_bad_request");
        let no_money = json!({"error":{"code":"insufficient_quota","type":"insufficient_quota"}});
        assert_eq!(classify_failure(AiProvider::Openai, 429, &no_money), "err.ai_quota");
        let no_credit = json!({"type":"error","error":{"type":"invalid_request_error",
            "message":"Your credit balance is too low to access the Anthropic API."}});
        assert_eq!(classify_failure(AiProvider::Anthropic, 400, &no_credit), "err.ai_quota");
    }

    #[test]
    fn error_kind_keeps_only_the_type_never_the_message() {
        let body = json!({"error":{"type":"invalid_request_error","message":"Incorrect API key provided: sk-abc***xyz"}});
        assert_eq!(error_kind(&body), "invalid_request_error");
        assert_eq!(error_kind(&json!({"error":{"code":400,"status":"INVALID_ARGUMENT"}})), "INVALID_ARGUMENT");
        assert_eq!(error_kind(&json!("oops")), "");
    }
}
