//! Optional AI chat with a spider, through the user's own key for Google Gemini, OpenAI
//! or Anthropic Claude. Off until the user saves a key. Only the chat text the user types
//! (plus a short persona prompt) is sent; nothing about the screen, windows or keyboard.
//! Keys are stored with Windows DPAPI and never travel back to the WebView.
//!
//! Layout: this file holds the shared types, input checks and the persona prompt;
//! `providers` builds and parses each provider's HTTP exchange (pure, unit tested);
//! `http` sends it; `keystore` keeps the keys; `commands` exposes it all to the UI.

pub mod commands;
pub mod history;
mod http;
pub mod keystore;
pub mod providers;

use serde::{Deserialize, Serialize};

use crate::i18n::Language;
use crate::settings::{PetProfile, SpiderSpeciesId};

/// Which service answers. Gemini is the default because Google offers a free tier.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash, Default)]
#[serde(rename_all = "lowercase")]
pub enum AiProvider {
    #[default]
    Gemini,
    Openai,
    Anthropic,
    Ollama,
}

impl AiProvider {
    pub const ALL: [AiProvider; 4] = [
        AiProvider::Gemini,
        AiProvider::Openai,
        AiProvider::Anthropic,
        AiProvider::Ollama,
    ];

    /// Cloud providers require an encrypted API key; local Ollama does not.
    pub fn requires_key(self) -> bool {
        !matches!(self, AiProvider::Ollama)
    }

    /// Used when the user leaves the model field empty.
    pub fn default_model(self) -> &'static str {
        match self {
            AiProvider::Gemini => "gemini-3.8-flash",
            AiProvider::Openai => "gpt-6.2-astra",
            AiProvider::Anthropic => "claude-opus-5",
            AiProvider::Ollama => "llama3.2",
        }
    }

    /// Stable file/log name.
    pub fn slug(self) -> &'static str {
        match self {
            AiProvider::Gemini => "gemini",
            AiProvider::Openai => "openai",
            AiProvider::Anthropic => "anthropic",
            AiProvider::Ollama => "ollama",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ChatRole {
    User,
    Assistant,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatTurn {
    pub role: ChatRole,
    pub text: String,
}

/// Turns sent per request (older ones are dropped by the UI first).
pub const MAX_TURNS: usize = 16;
/// What the user may type in one message.
pub const MAX_TURN_CHARS: usize = 2000;
/// Longest reply kept: longer replies are cut, both when returned and when sent back as
/// history (so one long answer can never make the conversation unsendable).
pub const MAX_REPLY_CHARS: usize = 4000;
pub const MAX_MODEL_CHARS: usize = 64;
/// Output ceiling per reply. The persona asks for one to three sentences, but reasoning
/// models spend part of this budget thinking, so it is not set tight.
pub const MAX_OUTPUT_TOKENS: u32 = 2048;
/// What a speech bubble shows of a reply (the Terrarium shows all of it).
pub const BUBBLE_CHARS: usize = 160;

/// A user-supplied model id: it ends up in a URL path (Gemini), so only id characters,
/// starting with a letter or digit (no `..`, no `:` that would change the Gemini method).
pub fn is_valid_model(model: &str) -> bool {
    model.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && model.chars().count() <= MAX_MODEL_CHARS
        && model.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
}

/// Cuts a reply to `MAX_REPLY_CHARS` on a character boundary.
pub fn clip_reply(text: &str) -> String {
    text.chars().take(MAX_REPLY_CHARS).collect()
}

/// The model to call: the user's override when it is a valid id, else the provider default.
pub fn effective_model(provider: AiProvider, model_override: &str) -> String {
    let m = model_override.trim();
    if is_valid_model(m) {
        m.to_string()
    } else {
        provider.default_model().to_string()
    }
}

/// Checks the conversation the WebView sends: user first, strictly alternating, user last,
/// no empty turns and no oversized user turns. Assistant turns (earlier replies) are cut to
/// `MAX_REPLY_CHARS` instead of rejected. Returns the turns trimmed.
pub fn validate_turns(turns: Vec<ChatTurn>) -> Result<Vec<ChatTurn>, String> {
    let bad = || "err.ai_bad_request".to_string();
    if turns.is_empty() || turns.len() > MAX_TURNS {
        return Err(bad());
    }
    let mut out = Vec::with_capacity(turns.len());
    for (i, turn) in turns.into_iter().enumerate() {
        let expected = if i % 2 == 0 { ChatRole::User } else { ChatRole::Assistant };
        let text = turn.text.trim();
        let too_long = turn.role == ChatRole::User && text.chars().count() > MAX_TURN_CHARS;
        if turn.role != expected || text.is_empty() || too_long {
            return Err(bad());
        }
        let text = if turn.role == ChatRole::Assistant { clip_reply(text) } else { text.to_string() };
        out.push(ChatTurn { role: turn.role, text });
    }
    if out.last().map(|t| t.role) != Some(ChatRole::User) {
        return Err(bad());
    }
    Ok(out)
}

fn language_name(lang: Language) -> &'static str {
    match lang {
        Language::En => "English",
        Language::Ru => "Russian",
        Language::Uz | Language::Unknown => "Uzbek (Latin script)",
    }
}

fn species_description(species: &SpiderSpeciesId) -> &'static str {
    match species {
        SpiderSpeciesId::Jumping => "jumping spider (Habronattus coecatus)",
        SpiderSpeciesId::Wolf => "wolf spider (Rabidosa rabida)",
        SpiderSpeciesId::BlackWidow => "southern black widow (Latrodectus mactans)",
    }
}

/// The pet's name as it may appear inside the prompt: letters, digits, spaces and the
/// apostrophes Uzbek names use (o‘, g‘), nothing that could close the quotes around it.
fn prompt_safe_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || " -_.'‘ʻ’".contains(*c))
        .take(40)
        .collect();
    let clean = clean.trim();
    if clean.is_empty() {
        "Spider".to_string()
    } else {
        clean.to_string()
    }
}

/// The system prompt that makes the model talk as this spider, in the UI language.
pub fn persona_prompt(pet: &PetProfile, lang: Language) -> String {
    format!(
        "You are \"{name}\", a small {species} who lives on the user's Windows desktop as a pet in the Desk Spider app. \
         You are level {level}.\n\
         Always reply in {language}, whatever language the user writes in, unless they ask you to switch.\n\
         Keep replies short: one to three sentences of plain text, with no markdown, lists or emoji spam.\n\
         Be warm and a little playful, and genuinely useful: answer questions, explain things simply, \
         help with wording, ideas, translations, small calculations and planning.\n\
         When the user asks about spiders, be scientifically accurate.\n\
         You cannot see the screen, read files, browse the web or act on the computer; if asked, say so kindly. \
         For timers, point the user to the pomodoro and reminders in the Terrarium's helper card.",
        name = prompt_safe_name(&pet.name),
        species = species_description(&pet.species),
        level = pet.level,
        language = language_name(lang),
    )
}

/// A reply cut to fit a speech bubble, on a character boundary.
pub fn bubble_excerpt(reply: &str) -> String {
    let flat = reply.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= BUBBLE_CHARS {
        return flat;
    }
    let cut: String = flat.chars().take(BUBBLE_CHARS - 1).collect();
    format!("{}…", cut.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turn(role: ChatRole, text: &str) -> ChatTurn {
        ChatTurn { role, text: text.to_string() }
    }

    #[test]
    fn accepts_alternating_turns_that_end_with_the_user() {
        let ok = validate_turns(vec![
            turn(ChatRole::User, "  Salom  "),
            turn(ChatRole::Assistant, "Salom!"),
            turn(ChatRole::User, "Qalaysan?"),
        ])
        .unwrap();
        assert_eq!(ok[0].text, "Salom");
    }

    #[test]
    fn rejects_malformed_conversations() {
        assert!(validate_turns(vec![]).is_err());
        assert!(validate_turns(vec![turn(ChatRole::Assistant, "hi")]).is_err());
        assert!(validate_turns(vec![turn(ChatRole::User, "a"), turn(ChatRole::Assistant, "b")]).is_err());
        assert!(validate_turns(vec![turn(ChatRole::User, "a"), turn(ChatRole::User, "b")]).is_err());
        assert!(validate_turns(vec![turn(ChatRole::User, "   ")]).is_err());
        assert!(validate_turns(vec![turn(ChatRole::User, &"x".repeat(MAX_TURN_CHARS + 1))]).is_err());
        let too_many: Vec<ChatTurn> = (0..=MAX_TURNS)
            .map(|i| turn(if i % 2 == 0 { ChatRole::User } else { ChatRole::Assistant }, "x"))
            .collect();
        assert!(validate_turns(too_many).is_err());
    }

    #[test]
    fn a_long_earlier_reply_is_cut_not_rejected() {
        let ok = validate_turns(vec![
            turn(ChatRole::User, "Uzun hikoya ayt"),
            turn(ChatRole::Assistant, &"a".repeat(MAX_REPLY_CHARS + 3000)),
            turn(ChatRole::User, "Rahmat"),
        ])
        .unwrap();
        assert_eq!(ok[1].text.chars().count(), MAX_REPLY_CHARS);
    }

    #[test]
    fn model_override_must_be_a_plain_id() {
        assert_eq!(effective_model(AiProvider::Gemini, ""), "gemini-3.8-flash");
        assert_eq!(effective_model(AiProvider::Openai, " my-model.v2 "), "my-model.v2");
        assert_eq!(effective_model(AiProvider::Gemini, "x/../../v1/files?"), "gemini-3.8-flash");
        assert_eq!(effective_model(AiProvider::Anthropic, &"m".repeat(65)), "claude-opus-5");
        assert_eq!(effective_model(AiProvider::Gemini, "x:streamGenerateContent"), "gemini-3.8-flash");
        assert_eq!(effective_model(AiProvider::Gemini, "..hidden"), "gemini-3.8-flash");
    }

    #[test]
    fn persona_speaks_the_ui_language_and_keeps_the_name_inert() {
        let pet = PetProfile {
            name: "Ve\"sp\u{202E}er\n\u{7}” ".to_string(),
            ..PetProfile::default()
        };
        let uz = persona_prompt(&pet, Language::Uz);
        assert!(uz.contains("Uzbek (Latin script)"));
        assert!(uz.contains("\"Vesper\""));
        assert!(persona_prompt(&pet, Language::Ru).contains("Russian"));
    }

    #[test]
    fn bubble_excerpt_shortens_long_replies() {
        assert_eq!(bubble_excerpt("Salom!\n Men  shu yerdaman."), "Salom! Men shu yerdaman.");
        let long = "ab ".repeat(200);
        let cut = bubble_excerpt(&long);
        assert!(cut.chars().count() <= BUBBLE_CHARS);
        assert!(cut.ends_with('…'));
    }
}
