//! Sends one provider call. Blocking: run it off the async runtime (`spawn_blocking`).

use std::sync::OnceLock;
use std::time::Duration;

use serde_json::Value;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
use ureq::Agent;

use super::providers::{classify_failure, error_kind, parse_reply, HttpCall};
use super::AiProvider;

/// Whole exchange budget, connect to last byte.
const TIMEOUT: Duration = Duration::from_secs(45);
/// Replies are a few sentences; anything bigger is not a reply we want.
const MAX_RESPONSE_BYTES: u64 = 1024 * 1024;

fn agent() -> &'static Agent {
    static AGENT: OnceLock<Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        Agent::config_builder()
            .tls_config(
                TlsConfig::builder()
                    .provider(TlsProvider::NativeTls)
                    .root_certs(RootCerts::PlatformVerifier)
                    .build(),
            )
            .https_only(true)
            .max_redirects(0)
            .timeout_global(Some(TIMEOUT))
            .http_status_as_error(false)
            .user_agent(concat!("DeskSpiderPet/", env!("CARGO_PKG_VERSION")))
            .build()
            .into()
    })
}

/// Strictly loopback-only HTTP agent used solely for `AiProvider::Ollama` (never external hosts).
fn local_agent() -> &'static Agent {
    static LOCAL_AGENT: OnceLock<Agent> = OnceLock::new();
    LOCAL_AGENT.get_or_init(|| {
        Agent::config_builder()
            .https_only(false)
            .max_redirects(0)
            .timeout_global(Some(TIMEOUT))
            .http_status_as_error(false)
            .user_agent(concat!("DeskSpiderPet/", env!("CARGO_PKG_VERSION")))
            .build()
            .into()
    })
}

/// Only plain loopback endpoints (`http://127.0.0.1:...` or `http://localhost:...`) are permitted
/// for local AI providers; non-loopback HTTP is rejected before opening any socket.
pub fn is_loopback_http_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else {
        return false;
    };
    let host_port = rest.split('/').next().unwrap_or("");
    let host = host_port.split(':').next().unwrap_or("");
    matches!(host, "127.0.0.1" | "localhost")
}

fn log_failure(provider: AiProvider, event: &str, status: u16, kind: &str) {
    eprintln!(
        "{{\"level\":\"warn\",\"event\":\"{event}\",\"provider\":\"{}\",\"status\":{status},\"kind\":\"{kind}\"}}",
        provider.slug()
    );
}

/// Makes the call and returns the reply text, or an `err.*` code.
pub fn send(provider: AiProvider, call: HttpCall) -> Result<String, String> {
    let client = if provider == AiProvider::Ollama {
        if !is_loopback_http_url(&call.url) {
            return Err("err.ai_bad_request".to_string());
        }
        local_agent()
    } else {
        if !call.url.starts_with("https://") {
            return Err("err.ai_bad_request".to_string());
        }
        agent()
    };
    let body = serde_json::to_vec(&call.body).map_err(|_| "err.ai_bad_request".to_string())?;
    let mut request = client.post(&call.url).header("content-type", "application/json");
    for (name, value) in &call.headers {
        request = request.header(*name, value);
    }
    let mut response = request.send(&body[..]).map_err(|e| {
        let kind = match e {
            ureq::Error::Timeout(_) => "timeout",
            ureq::Error::Io(_) | ureq::Error::HostNotFound | ureq::Error::ConnectionFailed => "network",
            _ => "transport",
        };
        log_failure(provider, "ai_request_failed", 0, kind);
        if provider == AiProvider::Ollama {
            "err.ai_local_offline".to_string()
        } else {
            "err.ai_network".to_string()
        }
    })?;

    let status = response.status().as_u16();
    let ok = (200..300).contains(&status);
    // An unreadable or non-JSON body still gets classified by its status below.
    let json: Value = match response.body_mut().with_config().limit(MAX_RESPONSE_BYTES).read_to_string() {
        Ok(text) => serde_json::from_str(&text).unwrap_or(Value::Null),
        Err(_) => {
            log_failure(provider, "ai_response_unreadable", status, "body");
            if ok {
                return Err("err.ai_unavailable".to_string());
            }
            Value::Null
        }
    };

    if !ok {
        let code = classify_failure(provider, status, &json);
        log_failure(provider, "ai_provider_error", status, &error_kind(&json));
        return Err(code.to_string());
    }
    if json.is_null() {
        log_failure(provider, "ai_response_not_json", status, "body");
        return Err("err.ai_unavailable".to_string());
    }
    parse_reply(provider, &json)
}

#[cfg(test)]
mod tests {
    use super::is_loopback_http_url;

    #[test]
    fn only_loopback_http_is_allowed_for_local_ai() {
        assert!(is_loopback_http_url("http://127.0.0.1:11434/v1/chat/completions"));
        assert!(is_loopback_http_url("http://localhost:11434/v1/chat/completions"));
        assert!(!is_loopback_http_url("http://192.168.1.10:11434/v1/chat/completions"));
        assert!(!is_loopback_http_url("http://evil.com/127.0.0.1"));
        assert!(!is_loopback_http_url("https://api.openai.com/v1/responses"));
    }
}
