//! Backend-side UI text: the tray menu. Everything else is translated in the WebView
//! (src/shared/locales); the backend reports errors as `err.*` codes for it to render.

use serde::{Deserialize, Serialize};

/// UI language. Mirrors `Lang` in src/shared/i18n.ts; Uzbek is the default.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    Uz,
    En,
    Ru,
    /// A language written by a newer version: treated as Uzbek instead of rejecting the config.
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy)]
pub enum TrayText {
    OpenTerrarium,
    ToggleOverlay,
    Laser,
    Pet,
    DrawZone,
    ClearZone,
    Call,
    SpawnBug,
    Weave,
    ClearWebs,
    Mute,
    Quit,
}

pub fn tray_text(lang: Language, item: TrayText) -> &'static str {
    use TrayText::*;
    match lang {
        Language::En => match item {
            OpenTerrarium => "Open Terrarium",
            ToggleOverlay => "Show / hide spiders (Ctrl+Alt+S)",
            Laser => "Laser toy (Ctrl+Alt+L)",
            Pet => "Petting mode (Ctrl+Alt+P)",
            DrawZone => "Set play boundary",
            ClearZone => "Clear boundary (full screen)",
            Call => "Call the spiders (Ctrl+Alt+C)",
            SpawnBug => "Drop a bug (Ctrl+Alt+F)",
            Weave => "Weave a web",
            ClearWebs => "Clear webs",
            Mute => "Sound on / off",
            Quit => "Quit",
        },
        Language::Ru => match item {
            OpenTerrarium => "Открыть террариум",
            ToggleOverlay => "Показать / скрыть пауков (Ctrl+Alt+S)",
            Laser => "Лазерная игрушка (Ctrl+Alt+L)",
            Pet => "Режим ласки (Ctrl+Alt+P)",
            DrawZone => "Задать границу",
            ClearZone => "Убрать границу (весь экран)",
            Call => "Позвать пауков (Ctrl+Alt+C)",
            SpawnBug => "Выпустить насекомое (Ctrl+Alt+F)",
            Weave => "Сплести сеть",
            ClearWebs => "Убрать паутину",
            Mute => "Звук вкл. / выкл.",
            Quit => "Выход",
        },
        Language::Uz | Language::Unknown => match item {
            OpenTerrarium => "Terrarium panelini ochish",
            ToggleOverlay => "O‘rgimchaklarni ko‘rsatish / yashirish (Ctrl+Alt+S)",
            Laser => "Lazer o‘yinchoq (Ctrl+Alt+L)",
            Pet => "Erkalash rejimi (Ctrl+Alt+P)",
            DrawZone => "Chegara belgilash",
            ClearZone => "Chegarani olib tashlash",
            Call => "O‘rgimchaklarni chaqirish (Ctrl+Alt+C)",
            SpawnBug => "Hasharot tashlash (Ctrl+Alt+F)",
            Weave => "To‘r to‘qish",
            ClearWebs => "To‘rlarni tozalash",
            Mute => "Tovushni yoqish / o‘chirish",
            Quit => "Chiqish",
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages_round_trip_and_unknown_falls_back() {
        assert_eq!(serde_json::to_string(&Language::Ru).unwrap(), "\"ru\"");
        assert_eq!(serde_json::from_str::<Language>("\"en\"").unwrap(), Language::En);
        assert_eq!(serde_json::from_str::<Language>("\"de\"").unwrap(), Language::Unknown);
        assert_eq!(tray_text(Language::Unknown, TrayText::Quit), tray_text(Language::Uz, TrayText::Quit));
        assert_eq!(Language::default(), Language::Uz);
    }
}
