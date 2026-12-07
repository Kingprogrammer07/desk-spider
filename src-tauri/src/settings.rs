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
fn default_one_u32() -> u32 {
    1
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
    #[serde(default = "default_one_u32")]
    pub age_days: u32,
    #[serde(default = "default_one_u32")]
    pub care_streak_days: u32,
    #[serde(default = "default_today_ymd")]
    pub last_active_date: String,
    #[serde(default)]
    pub daily: DailyCareState,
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
            age_days: 1,
            care_streak_days: 1,
            last_active_date: today.clone(),
            daily: DailyCareState::fresh(&today),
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
        }
    }
}

pub struct SettingsState {
    pub path: PathBuf,
    pub config: Mutex<AppConfig>,
}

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

pub fn sanitize_config(mut cfg: AppConfig) -> AppConfig {
    let today = current_local_ymd();
    if cfg.pets.is_empty() {
        cfg.pets.push(PetProfile::default());
    }
    for pet in &mut cfg.pets {
        pet.scale = pet.scale.clamp(0.55, 2.2);
        pet.level = pet.level.max(1);
        pet.generation = pet.generation.max(1);
        pet.age_days = pet.age_days.max(1);
        pet.hunger = pet.hunger.clamp(0.0, 100.0);
        pet.affection = pet.affection.clamp(0.0, 100.0);
        pet.trust = pet.trust.clamp(0.0, 100.0);
        pet.energy = pet.energy.clamp(0.0, 100.0);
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
    cfg
}

pub fn load_config(path: &Path) -> AppConfig {
    let mut cfg = match fs::read_to_string(path) {
        Ok(raw) => match serde_json::from_str::<AppConfig>(&raw) {
            Ok(parsed) => sanitize_config(parsed),
            Err(_) => AppConfig::default(),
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

    recompute_mood(pet);
    CareStepResult {
        molted,
        unlocked_daily_growth,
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
    if cfg.pets.len() + cfg.eggs.len() >= 6 {
        return Err("Terrarium to‘la (maksimal 6 ta o‘rgimchak va tuxum).".to_string());
    }
    let idx = cfg
        .pets
        .iter()
        .position(|p| p.id == mother_pet_id)
        .ok_or_else(|| "O‘rgimchak topilmadi.".to_string())?;
    let mother = &cfg.pets[idx];
    if !cfg.sandbox_growth
        && mother.stage != LifeStage::Adult
        && mother.stage != LifeStage::Matriarch
    {
        return Err("Tuxum qo‘yish uchun o‘rgimchak Voyaga yetgan (Adult, 6-daraja) bo‘lishi kerak.".to_string());
    }
    if !cfg.sandbox_growth && mother.affection < 70.0 {
        return Err("Tuxum qo‘yish uchun mehr darajasi kamida 70% bo‘lishi kerak.".to_string());
    }
    if cfg.eggs.iter().any(|e| e.mother_pet_id == mother_pet_id) {
        return Err("Bu o‘rgimchakning faol tuxum xaltasi allaqachon bor.".to_string());
    }

    let egg_seq = cfg.eggs.len() + cfg.pets.len() + 100;
    let mother = &mut cfg.pets[idx];
    mother.energy = (mother.energy - 18.0).clamp(20.0, 100.0);
    mother.affection = (mother.affection + 8.0).clamp(0.0, 100.0);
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
        .ok_or_else(|| "Tuxum xaltasi topilmadi.".to_string())?;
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
        .ok_or_else(|| "Tuxum topilmadi.".to_string())?;
    if !cfg.sandbox_growth && cfg.eggs[pos].incubation < 0.999 {
        return Err("Tuxum xaltasi hali 100% yetilmagan.".to_string());
    }
    let egg = cfg.eggs.remove(pos);
    let default_child = format!("{} II", egg.mother_name);
    let final_name = child_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(default_child);

    let child = PetProfile {
        id: format!("pet-{}-g{}", cfg.pets.len() + 1, egg.generation),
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
}
