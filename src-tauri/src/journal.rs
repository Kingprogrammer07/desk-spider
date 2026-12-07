//! A spider's diary: dated milestones the Terrarium shows as its life story.
//! Stores only a kind + number (the UI renders the words), never user activity.
//! Mirrors `JournalEntry` / `JournalKind` in src/shared/types.ts.

use serde::{Deserialize, Serialize};

/// Oldest entries are dropped beyond this many per spider.
pub const MAX_JOURNAL_ENTRIES: usize = 80;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum JournalKind {
    /// First day together (value: unused).
    Met,
    /// Hatched from an egg sac (value: generation).
    Hatched,
    /// First bug ever eaten.
    FirstMeal,
    /// Molted into a new level (value: level).
    LevelUp,
    /// Reached a new life stage (value: 0 spiderling .. 3 matriarch).
    StageReached,
    /// Trust climbed into a new tier (value: 1 wary .. 4 bonded).
    TrustTier,
    /// Laid an egg sac.
    EggLaid,
    /// Care streak milestone (value: days).
    CareStreak,
    /// A kind written by a newer app version; dropped on load instead of rejecting the config.
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub date_ymd: String,
    pub kind: JournalKind,
    #[serde(default)]
    pub value: u32,
}

pub fn record(journal: &mut Vec<JournalEntry>, date_ymd: &str, kind: JournalKind, value: u32) {
    journal.push(JournalEntry {
        date_ymd: date_ymd.to_string(),
        kind,
        value,
    });
    if journal.len() > MAX_JOURNAL_ENTRIES {
        let excess = journal.len() - MAX_JOURNAL_ENTRIES;
        journal.drain(..excess);
    }
}

/// Trust tiers shared with src/shared/trust.ts (thresholds 20 / 40 / 60 / 80).
pub fn trust_tier_index(trust: f64) -> u32 {
    match trust {
        t if t >= 80.0 => 4,
        t if t >= 60.0 => 3,
        t if t >= 40.0 => 2,
        t if t >= 20.0 => 1,
        _ => 0,
    }
}

/// Streak lengths worth a diary line.
pub fn is_streak_milestone(days: u32) -> bool {
    matches!(days, 3 | 7 | 14 | 30 | 60 | 100 | 365)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn journal_keeps_only_the_newest_entries() {
        let mut j = Vec::new();
        for lvl in 0..(MAX_JOURNAL_ENTRIES as u32 + 5) {
            record(&mut j, "2026-12-07", JournalKind::LevelUp, lvl);
        }
        assert_eq!(j.len(), MAX_JOURNAL_ENTRIES);
        assert_eq!(j[0].value, 5);
        assert_eq!(j.last().unwrap().value, MAX_JOURNAL_ENTRIES as u32 + 4);
    }

    #[test]
    fn trust_tiers_match_the_frontend_thresholds() {
        assert_eq!(trust_tier_index(0.0), 0);
        assert_eq!(trust_tier_index(19.9), 0);
        assert_eq!(trust_tier_index(20.0), 1);
        assert_eq!(trust_tier_index(40.0), 2);
        assert_eq!(trust_tier_index(60.0), 3);
        assert_eq!(trust_tier_index(80.0), 4);
    }

    #[test]
    fn kinds_serialize_as_snake_case() {
        assert_eq!(serde_json::to_string(&JournalKind::FirstMeal).unwrap(), "\"first_meal\"");
    }
}
