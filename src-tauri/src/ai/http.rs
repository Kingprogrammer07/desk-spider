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

fn log_failure(provider: AiProvider, event: &str, status: u16, kind: &str) {
    eprintln!(
        "{{\"level\":\"warn\",\"event\":\"{event}\",\"provider\":\"{}\",\"status\":{status},\"kind\":\"{kind}\"}}",
        provider.slug()
    );
}

/// Makes the call and returns the reply text, or an `err.*` code.
pub fn send(provider: AiProvider, call: HttpCall) -> Result<String, String> {
    let body = serde_json::to_vec(&call.body).map_err(|_| "err.ai_bad_request".to_string())?;
    let mut request = agent().post(&call.url).header("content-type", "application/json");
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
        "err.ai_network".to_string()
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
