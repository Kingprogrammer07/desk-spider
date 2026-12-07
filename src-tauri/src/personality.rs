//! Per-spider character: five traits in [TRAIT_MIN, TRAIT_MAX], born from a stable seed,
//! inherited (half from the mother) and nudged a little by how the user treats the spider.
//! Mirrors `Personality` in src/shared/types.ts (camelCase fields).

use serde::{Deserialize, Serialize};

pub const TRAIT_MIN: f64 = 0.05;
pub const TRAIT_MAX: f64 = 0.95;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Personality {
    /// Tolerates a nearby cursor; high = flees later.
    pub boldness: f64,
    /// Watches the user and explores windows.
    pub curiosity: f64,
    /// Gets hungry sooner and hunts more.
    pub appetite: f64,
    /// Longer happy dances, random zoomies.
    pub playfulness: f64,
    /// Longer rests and naps, slower strolls.
    pub laziness: f64,
}

impl Default for Personality {
    /// Missing traits in a partial or older record read as neutral.
    fn default() -> Self {
        Self::NEUTRAL
    }
}

impl Personality {
    pub const NEUTRAL: Personality = Personality {
        boldness: 0.5,
        curiosity: 0.5,
        appetite: 0.5,
        playfulness: 0.5,
        laziness: 0.5,
    };

    /// Deterministic traits from any seed text (e.g. pet id + name), spread over [0.15, 0.85].
    pub fn from_seed(seed: &str) -> Self {
        let mut state = fnv1a(seed);
        let mut next = || 0.15 + 0.7 * unit_from(splitmix64(&mut state));
        Self {
            boldness: next(),
            curiosity: next(),
            appetite: next(),
            playfulness: next(),
            laziness: next(),
        }
    }

    /// A hatchling takes half of each trait from its mother and half from its own seed.
    pub fn inherit(mother: &Personality, seed: &str) -> Self {
        let own = Self::from_seed(seed);
        let mix = |m: f64, o: f64| (m * 0.5 + o * 0.5).clamp(TRAIT_MIN, TRAIT_MAX);
        Self {
            boldness: mix(mother.boldness, own.boldness),
            curiosity: mix(mother.curiosity, own.curiosity),
            appetite: mix(mother.appetite, own.appetite),
            playfulness: mix(mother.playfulness, own.playfulness),
            laziness: mix(mother.laziness, own.laziness),
        }
    }

    pub fn clamped(self) -> Self {
        let c = |v: f64| if v.is_finite() { v.clamp(TRAIT_MIN, TRAIT_MAX) } else { 0.5 };
        Self {
            boldness: c(self.boldness),
            curiosity: c(self.curiosity),
            appetite: c(self.appetite),
            playfulness: c(self.playfulness),
            laziness: c(self.laziness),
        }
    }
}

/// How a care event shapes character over many repetitions (small steps, bounded).
#[derive(Debug, Clone, Copy)]
pub enum Upbringing {
    Fed,
    Petted,
    Played,
    Scared,
}

pub fn nudge(p: &mut Personality, event: Upbringing) {
    match event {
        Upbringing::Fed => p.appetite += 0.002,
        Upbringing::Petted => p.boldness += 0.004,
        Upbringing::Played => p.playfulness += 0.004,
        Upbringing::Scared => p.boldness -= 0.006,
    }
    *p = p.clamped();
}

fn fnv1a(text: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.bytes() {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn splitmix64(state: &mut u64) -> u64 {
    *state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *state;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

fn unit_from(bits: u64) -> f64 {
    (bits >> 11) as f64 / (1u64 << 53) as f64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all(p: &Personality) -> [f64; 5] {
        [p.boldness, p.curiosity, p.appetite, p.playfulness, p.laziness]
    }

    #[test]
    fn seeded_traits_are_stable_bounded_and_varied() {
        let a = Personality::from_seed("pet-1:Vesper");
        assert_eq!(a, Personality::from_seed("pet-1:Vesper"));
        assert!(all(&a).iter().all(|v| (0.15..=0.85).contains(v)));
        assert_ne!(a, Personality::from_seed("pet-2:Regius"));
    }

    #[test]
    fn hatchling_sits_between_mother_and_own_seed() {
        let mother = Personality { boldness: 0.9, ..Personality::NEUTRAL };
        let own = Personality::from_seed("pet-3-g2");
        let child = Personality::inherit(&mother, "pet-3-g2");
        assert!((child.boldness - (0.9 + own.boldness) / 2.0).abs() < 1e-9);
    }

    #[test]
    fn upbringing_moves_traits_slowly_and_stays_bounded() {
        let mut p = Personality::NEUTRAL;
        nudge(&mut p, Upbringing::Scared);
        assert!(p.boldness < 0.5 && p.boldness > 0.49);
        for _ in 0..10_000 {
            nudge(&mut p, Upbringing::Petted);
        }
        assert_eq!(p.boldness, TRAIT_MAX);
        let broken = Personality { laziness: f64::NAN, ..Personality::NEUTRAL }.clamped();
        assert_eq!(broken.laziness, 0.5);
    }
}
