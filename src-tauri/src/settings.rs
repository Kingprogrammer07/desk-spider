use crate::ai::AiProvider;
use crate::i18n::Language;
use crate::journal::{self, JournalEntry, JournalKind};
use crate::personality::{self, Personality, Upbringing};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SpiderSpeciesId {
    Jumping,
    Wolf,
    BlackWidow,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LifeStage {
    Spiderling,
    Juvenile,
    Adult,
    Matriarch,
}

impl Default for LifeStage {
    fn default() -> Self {
        Self::Spiderling
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PetMood {
    Ecstatic,
    Happy,
    Curious,
    Hungry,
    Lonely,
    Sleepy,
}

impl Default for PetMood {
    fn default() -> Self {
        Self::Curious
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CareActionKind {
    Feed,
    Pet,
    Play,
    Greet,
    /// The user chased the spider with the cursor: it grows a little warier.
    Scare,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DailyCareState {
    pub date_ymd: String,
    pub feeds_today: u8,
    pub pets_today: u8,
    pub plays_today: u8,
    pub grew_today: bool,
    pub greeted_today: bool,
}

impl DailyCareState {
    pub fn fresh(date_ymd: &str) -> Self {
        Self {
            date_ymd: date_ymd.to_string(),
            feeds_today: 0,
            pets_today: 0,
            plays_today: 0,
            grew_today: false,
            greeted_today: false,
        }
    }

    pub fn rituals_completed(&self) -> u8 {
        let mut count = 0;
        if self.feeds_today > 0 {
            count += 1;
        }
        if self.pets_today > 0 || self.greeted_today {
            count += 1;
        }
        if self.plays_today > 0 {
            count += 1;
        }
        count
    }
}

impl Default for DailyCareState {
    fn default() -> Self {
        Self::fresh(&current_local_ymd())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EggSacRecord {
    pub id: String,
    pub mother_pet_id: String,
    pub mother_name: String,
    pub species: SpiderSpeciesId,
    pub tint_hex: String,
    pub generation: u32,
    pub x_norm: f64,
    pub y_norm: f64,
    pub incubation: f64,
    #[serde(default)]
    pub warm_checks_today: u8,
    #[serde(default)]
    pub last_warm_date: String,
    #[serde(default)]
    pub laid_date: String,
}

fn default_hunger() -> f64 {
    78.0
}
fn default_affection() -> f64 {
    40.0
}
fn default_trust() -> f64 {
    28.0
}
fn default_energy() -> f64 {
    88.0
}
fn default_true() -> bool {
    true
}
fn default_one_u32() -> u32 {
    1
}
fn default_focus_min() -> u8 {
    25
}
fn default_break_min() -> u8 {
    5
}
fn default_today_ymd() -> String {
    current_local_ymd()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PetProfile {
    pub id: String,
    pub name: String,
    pub species: SpiderSpeciesId,
    pub scale: f64,
    pub tint_hex: String,
    pub xp: u32,
    pub level: u32,
    pub bugs_eaten: u32,
    pub molts_count: u32,
    #[serde(default)]
    pub stage: LifeStage,
    #[serde(default)]
    pub mood: PetMood,
    #[serde(default = "default_hunger")]
    pub hunger: f64,
    #[serde(default = "default_affection")]
    pub affection: f64,
    #[serde(default = "default_trust")]
    pub trust: f64,
    #[serde(default = "default_energy")]
    pub energy: f64,
    #[serde(default = "default_one_u32")]
    pub generation: u32,
    #[serde(default)]
    pub parent_name: Option<String>,
    /// Mother's pet id, for the family tree (None for founders and older configs).
    #[serde(default)]
    pub parent_id: Option<String>,
    /// Claimed desktop home corner/nook (normalized 0.04..0.96).
    #[serde(default)]
    pub home_x_norm: Option<f64>,
    #[serde(default)]
    pub home_y_norm: Option<f64>,
    #[serde(default = "default_one_u32")]
    pub age_days: u32,
    #[serde(default = "default_one_u32")]
    pub care_streak_days: u32,
    #[serde(default = "default_today_ymd")]
    pub last_active_date: String,
    #[serde(default)]
    pub daily: DailyCareState,
    /// Filled by `sanitize_config` (seeded from id + name) when missing in older configs.
    #[serde(default)]
    pub personality: Option<Personality>,
    #[serde(default)]
    pub journal: Vec<JournalEntry>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlayZone {
    pub x_norm: f64,
    pub y_norm: f64,
    pub w_norm: f64,
    pub h_norm: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub pets: Vec<PetProfile>,
    #[serde(default)]
    pub eggs: Vec<EggSacRecord>,
    pub paused: bool,
    #[serde(default)]
    pub sandbox_growth: bool,
    pub window_climbing: bool,
    pub window_peeking: bool,
    pub web_weaving: bool,
    pub web_density: f64,
    pub insects_enabled: bool,
    pub insect_spawn_rate: f64,
    pub vibration_reaction: bool,
    pub screen_flash_reaction: bool,
    pub hide_on_fullscreen: bool,
    pub multi_monitor: bool,
    pub audio_muted: bool,
    pub audio_volume: f64,
    pub autostart: bool,
    pub aggression: f64,
    /// Spiders keep out of the way while the user types/clicks intensively.
    #[serde(default = "default_true")]
    pub focus_mode: bool,
    /// UI language (uz default, en, ru).
    #[serde(default)]
    pub language: Language,
    /// Spiders "say" short lines in bubbles (with chatter blips).
    #[serde(default = "default_true")]
    pub speech_bubbles: bool,
    /// Service for the optional AI chat (its key is stored apart, encrypted; see ai::keystore).
    #[serde(default)]
    pub ai_provider: AiProvider,
    /// Model id override for the AI chat; empty means the provider's default.
    #[serde(default)]
    pub ai_model: String,
    /// Automatically soften audio during night quiet hours (22:00-08:00).
    #[serde(default = "default_true")]
    pub quiet_hours: bool,
    /// Customizable Pomodoro focus duration (minutes).
    #[serde(default = "default_focus_min")]
    pub focus_minutes: u8,
    /// Customizable Pomodoro break duration (minutes).
    #[serde(default = "default_break_min")]
    pub break_minutes: u8,
    /// Show lightweight desktop corner pill while Pomodoro is active.
    #[serde(default = "default_true")]
    pub assistant_overlay: bool,
    /// Persist per-spider AI chat turns locally on disk (clearable).
    #[serde(default = "default_true")]
    pub ai_save_history: bool,
    /// Optional user-drawn boundary enclosure (normalized +Y-up coords in 0..1).
    #[serde(default)]
    pub play_zone: Option<PlayZone>,
}

impl Default for PetProfile {
    fn default() -> Self {
        let today = current_local_ymd();
        Self {
            id: "pet-1".to_string(),
            name: "Vesper".to_string(),
            species: SpiderSpeciesId::BlackWidow,
            scale: 0.72,
            tint_hex: "#151314".to_string(),
            xp: 0,
            level: 1,
            bugs_eaten: 0,
            molts_count: 0,
            stage: LifeStage::Spiderling,
            mood: PetMood::Curious,
            hunger: 78.0,
            affection: 40.0,
            trust: 28.0,
            energy: 88.0,
            generation: 1,
            parent_name: None,
            parent_id: None,
            home_x_norm: None,
            home_y_norm: None,
            age_days: 1,
            care_streak_days: 1,
            last_active_date: today.clone(),
            daily: DailyCareState::fresh(&today),
            personality: None,
            journal: Vec::new(),
        }
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            pets: vec![PetProfile::default()],
            eggs: Vec::new(),
            paused: false,
            sandbox_growth: false,
            window_climbing: true,
            window_peeking: true,
            web_weaving: true,
            web_density: 0.65,
            insects_enabled: true,
            insect_spawn_rate: 1.0,
            vibration_reaction: true,
            screen_flash_reaction: true,
            hide_on_fullscreen: true,
            multi_monitor: true,
            audio_muted: false,
            audio_volume: 0.75,
            autostart: false,
            aggression: 0.65,
            focus_mode: true,
            language: Language::Uz,
            speech_bubbles: true,
            ai_provider: AiProvider::default(),
            ai_model: String::new(),
            quiet_hours: true,
            focus_minutes: default_focus_min(),
            break_minutes: default_break_min(),
            assistant_overlay: true,
            ai_save_history: true,
            play_zone: None,
        }
    }
}

pub struct SettingsState {
    pub path: PathBuf,
    pub config: Mutex<AppConfig>,
    /// Last accepted `scare` per pet, so a misbehaving caller cannot drain trust in a loop.
    pub last_scare: Mutex<std::collections::HashMap<String, std::time::Instant>>,
}

/// Matches the overlay's own throttle; the backend enforces it too.
pub const SCARE_COOLDOWN: std::time::Duration = std::time::Duration::from_secs(15);

/// Returns local calendar YYYY-MM-DD using Win32 GetLocalTime on Windows.
pub fn current_local_ymd() -> String {
    #[cfg(target_os = "windows")]
    unsafe {
        use windows::Win32::System::SystemInformation::GetLocalTime;
        let st = GetLocalTime();
        return format!("{:04}-{:02}-{:02}", st.wYear, st.wMonth, st.wDay);
    }
    #[cfg(not(target_os = "windows"))]
    {
        "2026-12-07".to_string()
    }
}

/// Howard Hinnant civil-from/to days conversion for exact calendar day differences.
pub fn parse_ymd_days(ymd: &str) -> Option<i64> {
    let mut parts = ymd.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let y_adj = if m <= 2 { y - 1 } else { y };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = y_adj - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146097 + doe - 719468)
}

pub fn days_between_ymd(prev_ymd: &str, next_ymd: &str) -> i64 {
    match (parse_ymd_days(prev_ymd), parse_ymd_days(next_ymd)) {
        (Some(a), Some(b)) => b - a,
        _ => 0,
    }
}

pub fn life_stage_for_level(level: u32) -> LifeStage {
    match level {
        0..=2 => LifeStage::Spiderling,
        3..=5 => LifeStage::Juvenile,
        6..=9 => LifeStage::Adult,
        _ => LifeStage::Matriarch,
    }
}

pub fn recompute_mood(pet: &mut PetProfile) {
    pet.mood = if pet.hunger < 30.0 {
        PetMood::Hungry
    } else if pet.affection < 28.0 {
        PetMood::Lonely
    } else if pet.energy < 24.0 {
        PetMood::Sleepy
    } else if pet.hunger >= 75.0 && pet.affection >= 75.0 {
        PetMood::Ecstatic
    } else if pet.affection >= 52.0 {
        PetMood::Happy
    } else {
        PetMood::Curious
    };
}

pub fn rollover_calendar_day(cfg: &mut AppConfig, today_ymd: &str) -> bool {
    let mut changed = false;

    for pet in &mut cfg.pets {
        if pet.daily.date_ymd != today_ymd {
            let gap = days_between_ymd(&pet.last_active_date, today_ymd);
            if gap > 0 {
                let u_gap = (gap as u32).min(30);
                pet.age_days = pet.age_days.saturating_add(u_gap);
                let cared_prev = pet.daily.feeds_today > 0
                    || pet.daily.pets_today > 0
                    || pet.daily.plays_today > 0;
                if gap == 1 && cared_prev {
                    pet.care_streak_days = pet.care_streak_days.saturating_add(1);
                    if journal::is_streak_milestone(pet.care_streak_days) {
                        journal::record(&mut pet.journal, today_ymd, JournalKind::CareStreak, pet.care_streak_days);
                    }
                } else if gap > 1 {
                    pet.care_streak_days = 0;
                    pet.hunger = (pet.hunger - (gap as f64) * 24.0).clamp(5.0, 100.0);
                    pet.affection = (pet.affection - (gap as f64) * 16.0).clamp(10.0, 100.0);
                }
                pet.energy = 95.0;
                pet.last_active_date = today_ymd.to_string();
            }
            pet.daily = DailyCareState::fresh(today_ymd);
            recompute_mood(pet);
            changed = true;
        }
    }

    for egg in &mut cfg.eggs {
        if egg.last_warm_date != today_ymd {
            let gap = days_between_ymd(&egg.last_warm_date, today_ymd).clamp(0, 4);
            if gap > 0 {
                egg.incubation = (egg.incubation + (gap as f64) * 0.28).clamp(0.0, 1.0);
            }
            egg.warm_checks_today = 0;
            egg.last_warm_date = today_ymd.to_string();
            changed = true;
        }
    }

    changed
}

pub fn default_config_path() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata)
            .join("DeskSpiderPet")
            .join("config.json");
    }
    PathBuf::from("DeskSpiderPet_config.json")
}

/// At most this many spiders live at once; an unhatched egg sac holds a place too.
/// Mirrors MAX_SPIDERS in src/shared/limits.ts.
pub const MAX_SPIDERS: usize = 5;

/// The Terrarium input allows 20; older or hand-edited configs are cut here.
pub const MAX_PET_NAME_CHARS: usize = 40;

/// Smallest play zone side as a share of the screen.
pub const MIN_PLAY_ZONE_NORM: f64 = 0.05;

pub fn sanitize_play_zone(zone: Option<PlayZone>) -> Option<PlayZone> {
    let z = zone?;
    if !z.x_norm.is_finite()
        || !z.y_norm.is_finite()
        || !z.w_norm.is_finite()
        || !z.h_norm.is_finite()
    {
        return None;
    }
    // The overlay accepts any drawn box from 140x120 px, i.e. a few % of a screen: keep
    // small boxes as drawn (a 15 % floor used to grow and shift them).
    let x = z.x_norm.clamp(0.0, 1.0 - MIN_PLAY_ZONE_NORM);
    let y = z.y_norm.clamp(0.0, 1.0 - MIN_PLAY_ZONE_NORM);
    let w = z.w_norm.clamp(MIN_PLAY_ZONE_NORM, 1.0 - x);
    let h = z.h_norm.clamp(MIN_PLAY_ZONE_NORM, 1.0 - y);
    Some(PlayZone {
        x_norm: x,
        y_norm: y,
        w_norm: w.min(1.0 - x),
        h_norm: h.min(1.0 - y),
    })
}

pub fn sanitize_config(mut cfg: AppConfig) -> AppConfig {
    let today = current_local_ymd();
    cfg.ai_model = cfg.ai_model.trim().to_string();
    if !cfg.ai_model.is_empty() && !crate::ai::is_valid_model(&cfg.ai_model) {
        cfg.ai_model.clear();
    }
    if cfg.pets.is_empty() {
        cfg.pets.push(PetProfile::default());
    }
    // Ids key care actions, eggs, lineage and deletion: two pets must never share one.
    for i in 1..cfg.pets.len() {
        let (before, rest) = cfg.pets.split_at_mut(i);
        if before.iter().any(|p| p.id == rest[0].id) {
            rest[0].id = unique_pet_id(before, &rest[0].id);
        }
    }
    for pet in &mut cfg.pets {
        pet.journal.retain(|e| e.kind != JournalKind::Unknown);
        pet.scale = pet.scale.clamp(0.55, 2.2);
        pet.level = pet.level.max(1);
        pet.generation = pet.generation.max(1);
        pet.age_days = pet.age_days.max(1);
        pet.hunger = pet.hunger.clamp(0.0, 100.0);
        pet.affection = pet.affection.clamp(0.0, 100.0);
        pet.trust = pet.trust.clamp(0.0, 100.0);
        pet.energy = pet.energy.clamp(0.0, 100.0);
        pet.home_x_norm = pet.home_x_norm.filter(|v| v.is_finite()).map(|v| v.clamp(0.04, 0.96));
        pet.home_y_norm = pet.home_y_norm.filter(|v| v.is_finite()).map(|v| v.clamp(0.04, 0.96));
        if pet.last_active_date.trim().is_empty() {
            pet.last_active_date = today.clone();
        }
        if pet.daily.date_ymd.trim().is_empty() {
            pet.daily = DailyCareState::fresh(&today);
        }
        pet.stage = life_stage_for_level(pet.level);
        recompute_mood(pet);
        if pet.name.trim().is_empty() {
            pet.name = "Spider".to_string();
        }
        if pet.name.chars().count() > MAX_PET_NAME_CHARS {
            pet.name = pet.name.chars().take(MAX_PET_NAME_CHARS).collect();
        }
        pet.personality = Some(match pet.personality {
            Some(p) => p.clamped(),
            None => Personality::from_seed(&format!("{}:{}", pet.id, pet.name)),
        });
        if pet.journal.is_empty() {
            let since = pet.last_active_date.clone();
            journal::record(&mut pet.journal, &since, JournalKind::Met, 0);
        } else if pet.journal.len() > journal::MAX_JOURNAL_ENTRIES {
            let excess = pet.journal.len() - journal::MAX_JOURNAL_ENTRIES;
            pet.journal.drain(..excess);
        }
    }
    for egg in &mut cfg.eggs {
        egg.incubation = egg.incubation.clamp(0.0, 1.0);
        egg.x_norm = egg.x_norm.clamp(0.08, 0.92);
        egg.y_norm = egg.y_norm.clamp(0.08, 0.92);
        egg.generation = egg.generation.max(2);
    }
    cfg.web_density = cfg.web_density.clamp(0.0, 1.0);
    cfg.insect_spawn_rate = cfg.insect_spawn_rate.clamp(0.1, 3.0);
    cfg.audio_volume = cfg.audio_volume.clamp(0.0, 1.0);
    cfg.aggression = cfg.aggression.clamp(0.0, 1.0);
    cfg.focus_minutes = cfg.focus_minutes.clamp(5, 90);
    cfg.break_minutes = cfg.break_minutes.clamp(1, 30);
    if cfg.language == Language::Unknown {
        cfg.language = Language::Uz;
    }
    cfg.play_zone = sanitize_play_zone(cfg.play_zone);
    cfg
}

/// Applies a config sent by the Terrarium without letting it roll back progress.
///
/// The UI may only change settings and each spider's look (name, species, scale, tint),
/// add pets or remove them. Everything the backend computes (stats, XP, trust, traits,
/// diary, lineage, eggs) is taken from `current`, so a stale UI copy can never undo a
/// level-up that happened in the meantime. New pets start from fresh defaults.
pub fn merge_client_config(current: &AppConfig, incoming: AppConfig) -> AppConfig {
    let mut merged = incoming;
    merged.eggs = current.eggs.clone();
    // New pets may only fill free places; spiders that already live here are never dropped.
    let mut room = MAX_SPIDERS.saturating_sub(current.pets.len() + current.eggs.len());
    merged.pets.retain(|p| {
        if current.pets.iter().any(|c| c.id == p.id) {
            return true;
        }
        if room == 0 {
            return false;
        }
        room -= 1;
        true
    });
    merged.pets = merged
        .pets
        .into_iter()
        .map(|client| {
            let mut pet = match current.pets.iter().find(|p| p.id == client.id) {
                Some(existing) => existing.clone(),
                None => PetProfile {
                    id: client.id.clone(),
                    ..PetProfile::default()
                },
            };
            pet.name = client.name;
            if pet.species != client.species {
                pet.home_x_norm = None;
                pet.home_y_norm = None;
            }
            pet.species = client.species;
            pet.scale = client.scale;
            pet.tint_hex = client.tint_hex;
            pet
        })
        .collect();
    merged
}

pub fn load_config(path: &Path) -> AppConfig {
    let mut cfg = match fs::read_to_string(path) {
        Ok(raw) => match serde_json::from_str::<AppConfig>(&raw) {
            Ok(parsed) => sanitize_config(parsed),
            Err(err) => {
                // Keep the unreadable file: the next save would otherwise overwrite the user's spiders.
                let backup = path.with_extension("json.corrupt");
                let kept = fs::write(&backup, &raw).is_ok();
                eprintln!(
                    "{{\"level\":\"error\",\"event\":\"config_parse_failed\",\"line\":{},\"backup_saved\":{}}}",
                    err.line(),
                    kept
                );
                AppConfig::default()
            }
        },
        Err(_) => AppConfig::default(),
    };
    let today = current_local_ymd();
    rollover_calendar_day(&mut cfg, &today);
    cfg
}

pub fn save_config(path: &Path, cfg: &AppConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
    }
    let clean = sanitize_config(cfg.clone());
    let json = serde_json::to_string_pretty(&clean)
        .map_err(|e| format!("serialize failed: {e}"))?;
    fs::write(path, json).map_err(|e| format!("write failed: {e}"))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CareStepResult {
    pub molted: bool,
    pub unlocked_daily_growth: bool,
}

/// The richest real event (a firefly) is worth 5 XP; anything above this is not a real event.
pub const MAX_XP_PER_ACTION: u32 = 10;

pub fn apply_care_action(
    pet: &mut PetProfile,
    kind: CareActionKind,
    xp_gain: u32,
    today_ymd: &str,
    sandbox_growth: bool,
) -> CareStepResult {
    if pet.daily.date_ymd != today_ymd {
        pet.daily = DailyCareState::fresh(today_ymd);
        pet.last_active_date = today_ymd.to_string();
    }

    let xp_gain = xp_gain.min(MAX_XP_PER_ACTION);
    let level_before = pet.level;
    let stage_before = pet.stage;
    let tier_before = journal::trust_tier_index(pet.trust);
    let bugs_before = pet.bugs_eaten;

    let mut earned_xp = 0u32;
    match kind {
        CareActionKind::Feed => {
            pet.bugs_eaten = pet.bugs_eaten.saturating_add(1);
            pet.hunger = (pet.hunger + 26.0).clamp(0.0, 100.0);
            pet.energy = (pet.energy + 10.0).clamp(0.0, 100.0);
            pet.affection = (pet.affection + 5.0).clamp(0.0, 100.0);
            pet.trust = (pet.trust + 2.5).clamp(0.0, 100.0);
            pet.daily.feeds_today = pet.daily.feeds_today.saturating_add(1);
            if sandbox_growth || pet.daily.feeds_today <= 2 {
                earned_xp = xp_gain.max(1);
            }
        }
        CareActionKind::Pet => {
            pet.affection = (pet.affection + 13.0).clamp(0.0, 100.0);
            pet.trust = (pet.trust + 6.0).clamp(0.0, 100.0);
            pet.daily.pets_today = pet.daily.pets_today.saturating_add(1);
            if sandbox_growth {
                earned_xp = 2;
            }
        }
        CareActionKind::Play => {
            pet.affection = (pet.affection + 9.0).clamp(0.0, 100.0);
            pet.trust = (pet.trust + 4.0).clamp(0.0, 100.0);
            pet.energy = (pet.energy - 3.0).clamp(15.0, 100.0);
            pet.daily.plays_today = pet.daily.plays_today.saturating_add(1);
            if sandbox_growth {
                earned_xp = 2;
            }
        }
        CareActionKind::Greet => {
            pet.daily.greeted_today = true;
            pet.affection = (pet.affection + 7.0).clamp(0.0, 100.0);
            pet.trust = (pet.trust + 3.5).clamp(0.0, 100.0);
        }
        CareActionKind::Scare => {
            pet.trust = (pet.trust - 1.5).clamp(0.0, 100.0);
            pet.affection = (pet.affection - 1.0).clamp(0.0, 100.0);
        }
    }

    // Unlock daily growth bonus once 2 distinct daily ritual categories are completed
    let mut unlocked_daily_growth = false;
    if !pet.daily.grew_today && pet.daily.rituals_completed() >= 2 {
        pet.daily.grew_today = true;
        unlocked_daily_growth = true;
        earned_xp = earned_xp.saturating_add(pet.level.saturating_mul(3).max(4));
        pet.affection = (pet.affection + 8.0).clamp(0.0, 100.0);
    }

    let mut molted = false;
    if earned_xp > 0 {
        pet.xp = pet.xp.saturating_add(earned_xp);
        let xp_threshold = pet.level.saturating_mul(5);
        if pet.xp >= xp_threshold {
            pet.xp -= xp_threshold;
            pet.level = pet.level.saturating_add(1);
            pet.molts_count = pet.molts_count.saturating_add(1);
            pet.scale = (pet.scale + 0.08).clamp(0.55, 1.55);
            pet.stage = life_stage_for_level(pet.level);
            molted = true;
        }
    }

    let upbringing = match kind {
        CareActionKind::Feed => Some(Upbringing::Fed),
        CareActionKind::Pet | CareActionKind::Greet => Some(Upbringing::Petted),
        CareActionKind::Play => Some(Upbringing::Played),
        CareActionKind::Scare => Some(Upbringing::Scared),
    };
    if let Some(event) = upbringing {
        let mut traits = pet.personality.unwrap_or(Personality::NEUTRAL);
        personality::nudge(&mut traits, event);
        pet.personality = Some(traits);
    }

    if bugs_before == 0 && pet.bugs_eaten > 0 {
        journal::record(&mut pet.journal, today_ymd, JournalKind::FirstMeal, 0);
    }
    if pet.level > level_before {
        journal::record(&mut pet.journal, today_ymd, JournalKind::LevelUp, pet.level);
    }
    if pet.stage != stage_before {
        journal::record(&mut pet.journal, today_ymd, JournalKind::StageReached, stage_index(pet.stage));
    }
    let tier_after = journal::trust_tier_index(pet.trust);
    if tier_after > tier_before {
        journal::record(&mut pet.journal, today_ymd, JournalKind::TrustTier, tier_after);
    }

    recompute_mood(pet);
    CareStepResult {
        molted,
        unlocked_daily_growth,
    }
}

/// `preferred`, or `preferred-2`, `-3`, ... if another pet already uses it.
fn unique_pet_id(pets: &[PetProfile], preferred: &str) -> String {
    if !pets.iter().any(|p| p.id == preferred) {
        return preferred.to_string();
    }
    (2u32..)
        .map(|n| format!("{preferred}-{n}"))
        .find(|candidate| !pets.iter().any(|p| &p.id == candidate))
        .expect("an unused id always exists")
}

fn stage_index(stage: LifeStage) -> u32 {
    match stage {
        LifeStage::Spiderling => 0,
        LifeStage::Juvenile => 1,
        LifeStage::Adult => 2,
        LifeStage::Matriarch => 3,
    }
}

pub fn apply_pet_feed(pet: &mut PetProfile, xp_gain: u32) -> bool {
    let today = current_local_ymd();
    apply_care_action(pet, CareActionKind::Feed, xp_gain, &today, true).molted
}

pub fn lay_egg_sac(
    cfg: &mut AppConfig,
    mother_pet_id: &str,
    x_norm: f64,
    y_norm: f64,
    today_ymd: &str,
) -> Result<EggSacRecord, String> {
    if cfg.pets.len() + cfg.eggs.len() >= MAX_SPIDERS {
        return Err("err.terrarium_full".to_string());
    }
    let idx = cfg
        .pets
        .iter()
        .position(|p| p.id == mother_pet_id)
        .ok_or_else(|| "err.pet_not_found".to_string())?;
    let mother = &cfg.pets[idx];
    if !cfg.sandbox_growth
        && mother.stage != LifeStage::Adult
        && mother.stage != LifeStage::Matriarch
    {
        return Err("err.egg_needs_adult".to_string());
    }
    if !cfg.sandbox_growth && mother.affection < 70.0 {
        return Err("err.egg_needs_affection".to_string());
    }
    if cfg.eggs.iter().any(|e| e.mother_pet_id == mother_pet_id) {
        return Err("err.egg_already".to_string());
    }

    let egg_seq = cfg.eggs.len() + cfg.pets.len() + 100;
    let mother = &mut cfg.pets[idx];
    mother.energy = (mother.energy - 18.0).clamp(20.0, 100.0);
    mother.affection = (mother.affection + 8.0).clamp(0.0, 100.0);
    journal::record(&mut mother.journal, today_ymd, JournalKind::EggLaid, 0);
    recompute_mood(mother);

    let egg = EggSacRecord {
        id: format!("egg-{}", egg_seq),
        mother_pet_id: mother.id.clone(),
        mother_name: mother.name.clone(),
        species: mother.species.clone(),
        tint_hex: mother.tint_hex.clone(),
        generation: mother.generation.saturating_add(1),
        x_norm: x_norm.clamp(0.12, 0.88),
        y_norm: y_norm.clamp(0.12, 0.88),
        incubation: 0.25,
        warm_checks_today: 1,
        last_warm_date: today_ymd.to_string(),
        laid_date: today_ymd.to_string(),
    };
    cfg.eggs.push(egg.clone());
    Ok(egg)
}

pub fn warm_egg_sac(
    cfg: &mut AppConfig,
    egg_id: &str,
    today_ymd: &str,
) -> Result<(f64, bool), String> {
    let egg = cfg
        .eggs
        .iter_mut()
        .find(|e| e.id == egg_id)
        .ok_or_else(|| "err.egg_not_found".to_string())?;
    if egg.last_warm_date != today_ymd {
        egg.warm_checks_today = 0;
        egg.last_warm_date = today_ymd.to_string();
    }
    if !cfg.sandbox_growth && egg.warm_checks_today >= 2 {
        return Ok((egg.incubation, egg.incubation >= 0.999));
    }
    let step = if cfg.sandbox_growth { 0.42 } else { 0.28 };
    egg.incubation = (egg.incubation + step).clamp(0.0, 1.0);
    egg.warm_checks_today = egg.warm_checks_today.saturating_add(1);
    Ok((egg.incubation, egg.incubation >= 0.999))
}

pub fn hatch_egg_sac(
    cfg: &mut AppConfig,
    egg_id: &str,
    child_name: Option<String>,
    today_ymd: &str,
) -> Result<PetProfile, String> {
    let pos = cfg
        .eggs
        .iter()
        .position(|e| e.id == egg_id)
        .ok_or_else(|| "err.egg_not_found".to_string())?;
    if !cfg.sandbox_growth && cfg.eggs[pos].incubation < 0.999 {
        return Err("err.egg_not_ready".to_string());
    }
    let egg = cfg.eggs.remove(pos);
    let mother_traits = cfg
        .pets
        .iter()
        .find(|p| p.id == egg.mother_pet_id)
        .and_then(|p| p.personality)
        .unwrap_or(Personality::NEUTRAL);
    let default_child = format!("{} II", egg.mother_name);
    let final_name = child_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(default_child);

    let child_id = unique_pet_id(&cfg.pets, &format!("pet-{}-g{}", cfg.pets.len() + 1, egg.generation));
    let mut child_journal = Vec::new();
    journal::record(&mut child_journal, today_ymd, JournalKind::Hatched, egg.generation);
    let child = PetProfile {
        personality: Some(Personality::inherit(&mother_traits, &format!("{}:{}", child_id, egg.id))),
        journal: child_journal,
        id: child_id,
        name: final_name,
        species: egg.species,
        scale: 0.68,
        tint_hex: egg.tint_hex,
        xp: 0,
        level: 1,
        bugs_eaten: 0,
        molts_count: 0,
        stage: LifeStage::Spiderling,
        mood: PetMood::Happy,
        hunger: 88.0,
        affection: 72.0,
        trust: 45.0,
        energy: 95.0,
        generation: egg.generation,
        parent_name: Some(egg.mother_name),
        parent_id: Some(egg.mother_pet_id),
        home_x_norm: None,
        home_y_norm: None,
        age_days: 1,
        care_streak_days: 1,
        last_active_date: today_ymd.to_string(),
        daily: DailyCareState::fresh(today_ymd),
    };
    cfg.pets.push(child.clone());
    Ok(child)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str) -> PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("desk_spider_test_{}_{}.json", std::process::id(), name));
        p
    }

    #[test]
    fn sanitize_gives_legacy_pets_a_stable_personality_and_first_diary_line() {
        let mut cfg = AppConfig::default();
        cfg.pets[0].personality = None;
        cfg.pets[0].journal.clear();
        let once = sanitize_config(cfg);
        let twice = sanitize_config(once.clone());
        let pet = &once.pets[0];
        assert!(pet.personality.is_some());
        assert_eq!(pet.personality, twice.pets[0].personality);
        assert_eq!(pet.journal.len(), 1);
        assert_eq!(pet.journal[0].kind, JournalKind::Met);
        assert_eq!(twice.pets[0].journal.len(), 1);
    }

    #[test]
    fn care_milestones_are_written_to_the_diary() {
        let today = "2026-12-07";
        let mut pet = PetProfile::default();
        pet.daily = DailyCareState::fresh(today);
        pet.trust = 38.0;
        pet.xp = 4; // one more XP levels up (threshold = level * 5 = 5)

        apply_care_action(&mut pet, CareActionKind::Feed, 2, today, true);
        let kinds: Vec<JournalKind> = pet.journal.iter().map(|e| e.kind).collect();
        assert!(kinds.contains(&JournalKind::FirstMeal));
        assert!(kinds.contains(&JournalKind::LevelUp));
        assert!(kinds.contains(&JournalKind::TrustTier)); // 38 + 2.5 crosses into tier 2
        let tier = pet.journal.iter().find(|e| e.kind == JournalKind::TrustTier).unwrap();
        assert_eq!(tier.value, 2);

        // A second meal is not "first" again
        let before = pet.journal.len();
        apply_care_action(&mut pet, CareActionKind::Feed, 0, today, true);
        assert!(pet.journal[before..].iter().all(|e| e.kind != JournalKind::FirstMeal));
    }

    #[test]
    fn hatchling_inherits_from_its_mother_and_starts_its_own_diary() {
        let today = "2026-12-07";
        let mut cfg = AppConfig::default();
        cfg.sandbox_growth = true;
        cfg.pets[0].personality = Some(Personality { boldness: 0.95, ..Personality::NEUTRAL });
        let mother_id = cfg.pets[0].id.clone();
        let egg = lay_egg_sac(&mut cfg, &mother_id, 0.5, 0.5, today).expect("egg");
        assert!(cfg.pets[0].journal.iter().any(|e| e.kind == JournalKind::EggLaid));

        let child = hatch_egg_sac(&mut cfg, &egg.id, None, today).expect("hatch");
        let traits = child.personality.expect("child traits");
        assert!(traits.boldness > 0.5, "inherits the mother's boldness");
        assert_eq!(child.journal[0].kind, JournalKind::Hatched);
        assert_eq!(child.parent_id.as_deref(), Some(mother_id.as_str()));
        assert_eq!(child.journal[0].value, child.generation);
    }

    #[test]
    fn hatch_ids_stay_unique_after_a_sibling_is_removed() {
        let today = "2026-12-07";
        let mut cfg = AppConfig::default();
        cfg.sandbox_growth = true;
        let mother = cfg.pets[0].id.clone();
        let hatch = |cfg: &mut AppConfig| {
            let egg = lay_egg_sac(cfg, &mother, 0.5, 0.5, today).expect("egg");
            hatch_egg_sac(cfg, &egg.id, None, today).expect("hatch").id
        };
        let first = hatch(&mut cfg);
        let _second = hatch(&mut cfg);
        cfg.pets.retain(|p| p.id != first);
        let third = hatch(&mut cfg);
        let mut ids: Vec<&str> = cfg.pets.iter().map(|p| p.id.as_str()).collect();
        let total = ids.len();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), total, "duplicate pet id after hatching {third}");
    }

    #[test]
    fn duplicate_ids_in_a_saved_config_are_repaired() {
        let mut cfg = AppConfig::default();
        let mut twin = cfg.pets[0].clone();
        twin.name = "Twin".to_string();
        cfg.pets.push(twin);
        let clean = sanitize_config(cfg);
        assert_ne!(clean.pets[0].id, clean.pets[1].id);
    }

    #[test]
    fn unknown_diary_kinds_or_partial_traits_do_not_wipe_the_config() {
        let path = temp_file("lenient_contract");
        let mut value = serde_json::to_value(AppConfig::default()).unwrap();
        let pet = &mut value["pets"][0];
        pet["name"] = serde_json::json!("Keeper");
        pet["level"] = serde_json::json!(9);
        pet["journal"] = serde_json::json!([
            { "dateYmd": "2026-12-01", "kind": "from_the_future", "value": 1 },
            { "dateYmd": "2026-12-02", "kind": "level_up", "value": 9 }
        ]);
        pet["personality"] = serde_json::json!({ "boldness": 0.9 });
        fs::write(&path, serde_json::to_string(&value).unwrap()).unwrap();

        let loaded = load_config(&path);
        assert_eq!(loaded.pets[0].name, "Keeper");
        assert_eq!(loaded.pets[0].level, 9);
        assert_eq!(loaded.pets[0].journal.len(), 1, "unknown kinds are dropped, known ones kept");
        let traits = loaded.pets[0].personality.unwrap();
        assert!((traits.boldness - 0.9).abs() < 1e-9);
        assert!((traits.laziness - 0.5).abs() < 1e-9);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn unreadable_config_is_backed_up_before_defaults_are_used() {
        let path = temp_file("corrupt_backup");
        fs::write(&path, "{ not json").unwrap();
        let loaded = load_config(&path);
        assert_eq!(loaded.pets.len(), 1);
        let backup = path.with_extension("json.corrupt");
        assert_eq!(fs::read_to_string(&backup).unwrap(), "{ not json");
        let _ = fs::remove_file(&path);
        let _ = fs::remove_file(&backup);
    }

    #[test]
    fn client_save_keeps_backend_owned_progress() {
        let today = "2026-12-07";
        let mut current = AppConfig::default();
        current.pets[0].daily = DailyCareState::fresh(today);
        apply_care_action(&mut current.pets[0], CareActionKind::Feed, 6, today, true);
        let progressed = current.pets[0].clone();

        // A stale Terrarium copy renames the spider and toggles a setting, but also carries old stats
        let mut incoming = AppConfig::default();
        incoming.pets[0].id = progressed.id.clone();
        incoming.pets[0].name = "Renamed".to_string();
        incoming.pets[0].xp = 999;
        incoming.pets[0].trust = 100.0;
        incoming.pets[0].journal.clear();
        incoming.window_climbing = false;

        let merged = merge_client_config(&current, incoming);
        let pet = &merged.pets[0];
        assert_eq!(pet.name, "Renamed");
        assert!(!merged.window_climbing);
        assert_eq!(pet.xp, progressed.xp);
        assert_eq!(pet.level, progressed.level);
        assert_eq!(pet.trust, progressed.trust);
        assert_eq!(pet.journal, progressed.journal);
        assert_eq!(merged.eggs, current.eggs);
    }

    #[test]
    fn a_new_pet_from_the_client_starts_fresh() {
        let current = AppConfig::default();
        let mut incoming = current.clone();
        let mut newcomer = PetProfile::default();
        newcomer.id = "pet-new".to_string();
        newcomer.level = 50;
        newcomer.trust = 100.0;
        newcomer.parent_id = Some("pet-1".to_string());
        incoming.pets.push(newcomer);
        let merged = sanitize_config(merge_client_config(&current, incoming));
        let pet = merged.pets.iter().find(|p| p.id == "pet-new").unwrap();
        assert_eq!(pet.level, 1);
        assert!(pet.trust < 50.0);
        assert_eq!(pet.parent_id, None);
    }

    #[test]
    fn the_terrarium_holds_at_most_five_spiders_without_dropping_existing_ones() {
        let mut current = AppConfig::default();
        for i in 2..=MAX_SPIDERS {
            let mut p = PetProfile::default();
            p.id = format!("pet-{i}");
            current.pets.push(p);
        }
        let mut incoming = current.clone();
        let mut extra = PetProfile::default();
        extra.id = "pet-extra".to_string();
        incoming.pets.push(extra);
        let merged = merge_client_config(&current, incoming);
        assert_eq!(merged.pets.len(), MAX_SPIDERS);
        assert!(merged.pets.iter().all(|p| p.id != "pet-extra"));

        // A config that already had six (older limit) keeps all six
        let mut legacy = current.clone();
        let mut sixth = PetProfile::default();
        sixth.id = "pet-6".to_string();
        legacy.pets.push(sixth);
        assert_eq!(merge_client_config(&legacy, legacy.clone()).pets.len(), 6);
        let mother = legacy.pets[0].id.clone();
        let mut full = legacy.clone();
        full.sandbox_growth = true;
        assert!(lay_egg_sac(&mut full, &mother, 0.5, 0.5, "2026-12-07").is_err());
    }

    #[test]
    fn overlong_names_are_cut() {
        let mut cfg = AppConfig::default();
        cfg.pets[0].name = "x".repeat(500);
        assert_eq!(sanitize_config(cfg).pets[0].name.chars().count(), MAX_PET_NAME_CHARS);
    }

    #[test]
    fn xp_per_care_action_is_capped() {
        let today = "2026-12-07";
        let mut pet = PetProfile::default();
        pet.daily = DailyCareState::fresh(today);
        apply_care_action(&mut pet, CareActionKind::Feed, u32::MAX, today, true);
        assert!(pet.level <= 2, "one action cannot skip levels (level {})", pet.level);
        assert!(pet.xp <= MAX_XP_PER_ACTION, "no banked XP left over (xp {})", pet.xp);
    }

    #[test]
    fn configs_without_focus_mode_default_it_on() {
        let mut value = serde_json::to_value(AppConfig::default()).unwrap();
        value.as_object_mut().unwrap().remove("focusMode");
        value.as_object_mut().unwrap().remove("language");
        value.as_object_mut().unwrap().remove("speechBubbles");
        let parsed: AppConfig = serde_json::from_value(value).expect("legacy config parses");
        assert!(parsed.focus_mode);
        assert_eq!(parsed.language, Language::Uz);
        assert!(parsed.speech_bubbles);
    }

    #[test]
    fn scare_lowers_trust_without_xp_or_ritual_credit() {
        let today = "2026-12-07";
        let mut pet = PetProfile::default();
        pet.trust = 1.0;
        pet.affection = 50.0;
        pet.daily = DailyCareState::fresh(today);
        let xp_before = pet.xp;

        let step = apply_care_action(&mut pet, CareActionKind::Scare, 5, today, true);
        assert!(!step.molted);
        assert_eq!(pet.xp, xp_before);
        assert_eq!(pet.trust, 0.0); // clamped, never negative
        assert!((pet.affection - 49.0).abs() < 1e-9);
        assert_eq!(pet.daily.rituals_completed(), 0);
        assert_eq!(
            serde_json::from_str::<CareActionKind>("\"scare\"").unwrap(),
            CareActionKind::Scare
        );
    }

    #[test]
    fn default_config_has_one_widow_spider() {
        let cfg = AppConfig::default();
        assert_eq!(cfg.pets.len(), 1);
        assert_eq!(cfg.pets[0].species, SpiderSpeciesId::BlackWidow);
        assert_eq!(cfg.pets[0].stage, LifeStage::Spiderling);
        assert!(cfg.window_climbing);
        assert!(cfg.hide_on_fullscreen);
    }

    #[test]
    fn save_and_load_roundtrip_preserves_pets_and_clamps() {
        let path = temp_file("roundtrip");
        let _ = fs::remove_file(&path);

        let mut cfg = AppConfig::default();
        cfg.pets[0].name = "Shadow".to_string();
        cfg.pets[0].species = SpiderSpeciesId::BlackWidow;
        cfg.pets[0].scale = 5.0; // should clamp to 2.2
        cfg.pets[0].bugs_eaten = 12;
        cfg.pets[0].molts_count = 2;
        cfg.audio_volume = 0.8;

        save_config(&path, &cfg).expect("save succeeds");
        let loaded = load_config(&path);

        assert_eq!(loaded.pets[0].name, "Shadow");
        assert_eq!(loaded.pets[0].species, SpiderSpeciesId::BlackWidow);
        assert!((loaded.pets[0].scale - 2.2).abs() < 1e-6);
        assert_eq!(loaded.pets[0].bugs_eaten, 12);
        assert_eq!(loaded.pets[0].molts_count, 2);
        assert!((loaded.audio_volume - 0.8).abs() < 1e-6);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn legacy_config_without_tamagotchi_fields_migrates_cleanly() {
        let path = temp_file("legacy_migration");
        let legacy_json = r##"{
          "pets": [{
            "id": "pet-1",
            "name": "Regius",
            "species": "jumping",
            "scale": 1.25,
            "tintHex": "#d97706",
            "xp": 2,
            "level": 6,
            "bugsEaten": 31,
            "moltsCount": 5
          }],
          "paused": false,
          "windowClimbing": true,
          "windowPeeking": true,
          "webWeaving": true,
          "webDensity": 0.65,
          "insectsEnabled": true,
          "insectSpawnRate": 1.0,
          "vibrationReaction": true,
          "screenFlashReaction": true,
          "hideOnFullscreen": true,
          "multiMonitor": true,
          "audioMuted": false,
          "audioVolume": 0.75,
          "autostart": false,
          "aggression": 0.65
        }"##;
        fs::write(&path, legacy_json).unwrap();
        let loaded = load_config(&path);
        assert_eq!(loaded.pets[0].name, "Regius");
        assert_eq!(loaded.pets[0].stage, LifeStage::Adult);
        assert_eq!(loaded.pets[0].generation, 1);
        assert!(loaded.eggs.is_empty());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn corrupted_json_falls_back_to_default() {
        let path = temp_file("corrupt");
        fs::write(&path, "{ invalid json !!!").unwrap();
        let loaded = load_config(&path);
        assert_eq!(loaded, AppConfig::default());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn daily_care_gates_same_day_spam_and_rollover_tracks_streak() {
        let mut cfg = AppConfig::default();
        cfg.pets[0].last_active_date = "2026-12-07".to_string();
        cfg.pets[0].daily = DailyCareState::fresh("2026-12-07");

        // Feed + Pet completes daily growth ritual once
        let r1 = apply_care_action(&mut cfg.pets[0], CareActionKind::Feed, 2, "2026-12-07", false);
        assert!(!r1.unlocked_daily_growth);
        let r2 = apply_care_action(&mut cfg.pets[0], CareActionKind::Pet, 0, "2026-12-07", false);
        assert!(r2.unlocked_daily_growth);
        assert!(r2.molted);
        assert_eq!(cfg.pets[0].level, 2);

        // Next day streak advances + daily resets
        assert!(rollover_calendar_day(&mut cfg, "2026-12-08"));
        assert_eq!(cfg.pets[0].age_days, 2);
        assert_eq!(cfg.pets[0].care_streak_days, 2);
        assert!(!cfg.pets[0].daily.grew_today);

        // Skipping 3 days drops streak & decays hunger
        assert!(rollover_calendar_day(&mut cfg, "2026-12-11"));
        assert_eq!(cfg.pets[0].care_streak_days, 0);
        assert_eq!(cfg.pets[0].mood, PetMood::Hungry);
    }

    #[test]
    fn egg_lifecycle_enforces_maturity_warms_and_hatches_next_gen() {
        let mut cfg = AppConfig::default();
        // Spiderling cannot lay eggs in realistic mode
        assert!(lay_egg_sac(&mut cfg, "pet-1", 0.25, 0.25, "2026-12-07").is_err());

        cfg.pets[0].level = 6;
        cfg.pets[0].stage = LifeStage::Adult;
        cfg.pets[0].affection = 82.0;

        let egg = lay_egg_sac(&mut cfg, "pet-1", 0.25, 0.25, "2026-12-07").expect("egg laid");
        assert_eq!(egg.generation, 2);
        assert_eq!(cfg.eggs.len(), 1);

        // Day rollover advances incubation naturally + user warms
        rollover_calendar_day(&mut cfg, "2026-12-09");
        let (_, ready) = warm_egg_sac(&mut cfg, &egg.id, "2026-12-09").unwrap();
        assert!(ready);

        let baby = hatch_egg_sac(&mut cfg, &egg.id, Some("Pip".into()), "2026-12-09").unwrap();
        assert_eq!(baby.name, "Pip");
        assert_eq!(baby.generation, 2);
        assert_eq!(baby.stage, LifeStage::Spiderling);
        assert_eq!(baby.parent_name.as_deref(), Some("Vesper"));
        assert_eq!(cfg.eggs.len(), 0);
        assert_eq!(cfg.pets.len(), 2);
    }

    #[test]
    fn home_coordinates_and_pomodoro_bounds_are_sanitized_and_reset_on_species_change() {
        let mut cfg = AppConfig::default();
        cfg.pets[0].home_x_norm = Some(1.5);
        cfg.pets[0].home_y_norm = Some(f64::NAN);
        cfg.focus_minutes = 2;
        cfg.break_minutes = 99;
        let clean = sanitize_config(cfg.clone());
        assert_eq!(clean.pets[0].home_x_norm, Some(0.96));
        assert_eq!(clean.pets[0].home_y_norm, None);
        assert_eq!(clean.focus_minutes, 5);
        assert_eq!(clean.break_minutes, 30);

        let mut incoming = clean.clone();
        incoming.pets[0].species = SpiderSpeciesId::Jumping;
        let merged = merge_client_config(&clean, incoming);
        assert_eq!(merged.pets[0].home_x_norm, None);
        assert_eq!(merged.pets[0].home_y_norm, None);
    }

    #[test]
    fn play_zone_bounds_are_sanitized_and_invalid_ones_dropped() {
        let mut cfg = AppConfig::default();
        cfg.play_zone = Some(PlayZone {
            x_norm: 0.95,
            y_norm: -0.2,
            w_norm: 0.5,
            h_norm: 0.05,
        });
        let clean = sanitize_config(cfg.clone());
        let pz = clean.play_zone.unwrap();
        assert!((pz.x_norm - 0.95).abs() < 1e-6);
        assert!((pz.y_norm - 0.0).abs() < 1e-6);
        assert!((pz.w_norm - 0.05).abs() < 1e-6, "cut to what is left of the screen");
        assert!((pz.h_norm - 0.05).abs() < 1e-6);

        // A small box drawn mid-screen is kept exactly as drawn.
        cfg.play_zone = Some(PlayZone { x_norm: 0.3, y_norm: 0.4, w_norm: 0.1, h_norm: 0.14 });
        assert_eq!(sanitize_config(cfg.clone()).play_zone, cfg.play_zone);

        cfg.play_zone = Some(PlayZone {
            x_norm: f64::NAN,
            y_norm: 0.1,
            w_norm: 0.5,
            h_norm: 0.5,
        });
        assert_eq!(sanitize_config(cfg).play_zone, None);
    }
}
