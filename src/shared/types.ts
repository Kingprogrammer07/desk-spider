import type { Lang } from './i18n';

export type SpiderSpeciesId = 'jumping' | 'wolf' | 'black_widow';

export type InteractiveMode = 'passive' | 'laser' | 'bait' | 'pet' | 'zone';

/** Normalized playpen rectangle in +Y-up overlay space (origin at bottom-left, values in 0..1). */
export interface PlayZone {
  xNorm: number;
  yNorm: number;
  wNorm: number;
  hNorm: number;
}

export type InsectKind = 'fruit_fly' | 'mosquito' | 'moth' | 'firefly';

export type LifeStage = 'spiderling' | 'juvenile' | 'adult' | 'matriarch';

export type PetMood = 'ecstatic' | 'happy' | 'curious' | 'hungry' | 'lonely' | 'sleepy';

export type CareActionKind = 'feed' | 'pet' | 'play' | 'greet' | 'scare';

export interface DailyCareState {
  dateYmd: string;
  feedsToday: number;
  petsToday: number;
  playsToday: number;
  grewToday: boolean;
  greetedToday: boolean;
}

export interface EggSacRecord {
  id: string;
  motherPetId: string;
  motherName: string;
  species: SpiderSpeciesId;
  tintHex: string;
  generation: number;
  xNorm: number;
  yNorm: number;
  incubation: number;
  warmChecksToday: number;
  lastWarmDate: string;
  laidDate: string;
}

/** Mirrors src-tauri/src/personality.rs. Each trait is in [0.05, 0.95]; 0.5 is neutral. */
export interface Personality {
  boldness: number;
  curiosity: number;
  appetite: number;
  playfulness: number;
  laziness: number;
}

/** Mirrors src-tauri/src/journal.rs `JournalKind` (snake_case). */
export type JournalKind =
  | 'met'
  | 'hatched'
  | 'first_meal'
  | 'level_up'
  | 'stage_reached'
  | 'trust_tier'
  | 'egg_laid'
  | 'care_streak';

export interface JournalEntry {
  dateYmd: string;
  kind: JournalKind;
  value: number;
}

export interface PetProfile {
  id: string;
  name: string;
  species: SpiderSpeciesId;
  scale: number;
  tintHex: string;
  xp: number;
  level: number;
  bugsEaten: number;
  moltsCount: number;
  stage: LifeStage;
  mood: PetMood;
  hunger: number;
  affection: number;
  trust: number;
  energy: number;
  generation: number;
  parentName?: string | null;
  /** Mother's pet id (family tree); null for founders and older configs. */
  parentId?: string | null;
  /** Last settled home position (normalized 0.04..0.96); null before first home is claimed. */
  homeXNorm?: number | null;
  homeYNorm?: number | null;
  ageDays: number;
  careStreakDays: number;
  lastActiveDate: string;
  daily: DailyCareState;
  /** null only before the backend's first sanitize; filled from id + name afterwards. */
  personality: Personality | null;
  journal: JournalEntry[];
}

export interface AppConfig {
  pets: PetProfile[];
  eggs: EggSacRecord[];
  paused: boolean;
  sandboxGrowth: boolean;
  windowClimbing: boolean;
  windowPeeking: boolean;
  webWeaving: boolean;
  webDensity: number;
  insectsEnabled: boolean;
  insectSpawnRate: number;
  vibrationReaction: boolean;
  screenFlashReaction: boolean;
  hideOnFullscreen: boolean;
  multiMonitor: boolean;
  audioMuted: boolean;
  audioVolume: number;
  autostart: boolean;
  aggression: number;
  /** Spiders keep out of the way while the user types/clicks intensively. */
  focusMode: boolean;
  /** UI language (uz default, en, ru); tray menu and app text follow it. */
  language: Lang;
  /** Spiders "say" short lines in bubbles (with chatter blips). */
  speechBubbles: boolean;
  /** Service for the optional AI chat; its key is kept encrypted by the backend. */
  aiProvider: AiProvider;
  /** Model id override for the AI chat; empty means the provider's default. */
  aiModel: string;
  /** Gently lower sound output during night quiet hours (22:00-08:00). */
  quietHours: boolean;
  /** Customizable Pomodoro durations (minutes). */
  focusMinutes: number;
  breakMinutes: number;
  /** Show a tiny lightweight desktop pill while Pomodoro is active. */
  assistantOverlay: boolean;
  /** Save per-spider AI chat turns locally on disk (clearable, control window only). */
  aiSaveHistory: boolean;
  /** Optional user-drawn playpen boundary; null/undefined means full desktop. */
  playZone?: PlayZone | null;
}

/** Mirrors `AiProvider` in src-tauri/src/ai/mod.rs. */
export type AiProvider = 'gemini' | 'openai' | 'anthropic' | 'ollama';

export interface StoredReminder {
  id: number;
  text: string;
  dueAtEpochMs: number;
}

export interface StoredAssistantState {
  reminders: StoredReminder[];
  activePhase: 'idle' | 'focus' | 'break';
  phaseEndsAtEpochMs: number | null;
  round: number;
}

export interface DesktopWindow {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  isForeground: boolean;
  zIndex: number;
}

export interface ScreenFlash {
  strength: number;
  x: number;
  y: number;
}

export interface DesktopSnapshot {
  cursorX: number;
  cursorY: number;
  cursorVx: number;
  cursorVy: number;
  mouseDown: boolean;
  inputImpulse: number;
  screenFlash: ScreenFlash | null;
  fullscreenActive: boolean;
  screenW: number;
  screenH: number;
  windows: DesktopWindow[];
  /** Text cursor of the focused app (its rectangle only), when it shows one. */
  caret: CaretRect | null;
  timestampMs: number;
}

/** Top-down overlay px, like the mouse cursor. Mirrors `CaretRect` in win32_tracker.rs. */
export interface CaretRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpeciesSpec {
  id: SpiderSpeciesId;
  scientificName: string;
  bodyLengthPx: number;
  prosomaRatio: number;
  abdomenRatio: [number, number, number];
  legLengthFactor: number;
  legThickness: number;
  walkSpeed: number;
  runSpeed: number;
  stepHeight: number;
  gaitCadence: number;
  pounceRange: number;
  pouncePower: number;
  webAffinity: number;
  hairDensity: number;
  hairLength: number;
  baseColorHex: string;
  secondaryColorHex: string;
  accentColorHex: string;
  eyeColorHex: string;
  chitinRoughness: number;
  chitinClearcoat: number;
}
