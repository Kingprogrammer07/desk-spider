/**
 * Offline helper the spider runs for the user: a pomodoro timer and simple reminders.
 * RAM-only (cleared on restart), clock-injected for tests; the overlay turns its events
 * into speech bubbles.
 */
export type PomodoroPhase = 'idle' | 'focus' | 'break';

export interface Reminder {
  id: number;
  text: string;
  dueAtMs: number;
}

export type AssistantEvent =
  | { kind: 'focus_start'; round: number }
  | { kind: 'break_start'; round: number }
  | { kind: 'reminder'; text: string };

/** What the Terrarium shows. */
export interface AssistantSnapshot {
  phase: PomodoroPhase;
  round: number;
  remainingSec: number;
  reminders: Array<{ id: number; text: string; remainingSec: number }>;
}

/** Commands the Terrarium sends (validated before use; payloads arrive as JSON text). */
export type AssistantCommand =
  | { op: 'pomodoro_start' }
  | { op: 'pomodoro_stop' }
  | { op: 'reminder_add'; text: string; minutes: number }
  | { op: 'reminder_remove'; id: number };

export const FOCUS_MINUTES = 25;
export const BREAK_MINUTES = 5;
export const MAX_REMINDERS = 10;
export const MAX_REMINDER_TEXT = 120;
export const MAX_REMINDER_MINUTES = 12 * 60;

/** Parses an untrusted command payload; returns null when it is malformed. */
export function parseAssistantCommand(raw: string): AssistantCommand | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  switch (v.op) {
    case 'pomodoro_start':
    case 'pomodoro_stop':
      return { op: v.op };
    case 'reminder_add': {
      const text = typeof v.text === 'string' ? v.text.trim().slice(0, MAX_REMINDER_TEXT) : '';
      const minutes = typeof v.minutes === 'number' ? Math.round(v.minutes) : NaN;
      if (!text || !Number.isFinite(minutes) || minutes < 1 || minutes > MAX_REMINDER_MINUTES) return null;
      return { op: 'reminder_add', text, minutes };
    }
    case 'reminder_remove':
      return typeof v.id === 'number' && Number.isInteger(v.id) ? { op: 'reminder_remove', id: v.id } : null;
    default:
      return null;
  }
}

import type { StoredAssistantState } from '../shared/types';

export class AssistantTimers {
  private phase: PomodoroPhase = 'idle';
  private round = 0;
  private phaseEndsAtMs = 0;
  private reminders: Reminder[] = [];
  private nextId = 1;
  private focusMinutes = FOCUS_MINUTES;
  private breakMinutes = BREAK_MINUTES;

  setDurations(focusMin: number, breakMin: number): void {
    if (Number.isFinite(focusMin)) this.focusMinutes = Math.max(5, Math.min(90, Math.round(focusMin)));
    if (Number.isFinite(breakMin)) this.breakMinutes = Math.max(1, Math.min(30, Math.round(breakMin)));
  }

  /** Applies a command; returns false when it could not be applied (e.g. reminder list full). */
  apply(cmd: AssistantCommand, nowMs: number): boolean {
    switch (cmd.op) {
      case 'pomodoro_start':
        this.round = 1;
        this.phase = 'focus';
        this.phaseEndsAtMs = nowMs + this.focusMinutes * 60_000;
        return true;
      case 'pomodoro_stop':
        this.phase = 'idle';
        this.round = 0;
        return true;
      case 'reminder_add':
        if (this.reminders.length >= MAX_REMINDERS) return false;
        this.reminders.push({ id: this.nextId++, text: cmd.text, dueAtMs: nowMs + cmd.minutes * 60_000 });
        this.reminders.sort((a, b) => a.dueAtMs - b.dueAtMs);
        return true;
      case 'reminder_remove': {
        const before = this.reminders.length;
        this.reminders = this.reminders.filter((r) => r.id !== cmd.id);
        return this.reminders.length < before;
      }
    }
  }

  /** True during a pomodoro focus block: spiders should keep quiet and out of the way. */
  get inFocusBlock(): boolean {
    return this.phase === 'focus';
  }

  /** Advances time; returns what happened since the last call, in order. */
  tick(nowMs: number): AssistantEvent[] {
    const events: AssistantEvent[] = [];
    while (this.reminders.length > 0 && this.reminders[0].dueAtMs <= nowMs) {
      events.push({ kind: 'reminder', text: this.reminders.shift()!.text });
    }
    if (this.phase !== 'idle' && nowMs >= this.phaseEndsAtMs) {
      if (this.phase === 'focus') {
        this.phase = 'break';
        this.phaseEndsAtMs = nowMs + this.breakMinutes * 60_000;
        events.push({ kind: 'break_start', round: this.round });
      } else {
        this.round += 1;
        this.phase = 'focus';
        this.phaseEndsAtMs = nowMs + this.focusMinutes * 60_000;
        events.push({ kind: 'focus_start', round: this.round });
      }
    }
    return events;
  }

  snapshot(nowMs: number): AssistantSnapshot {
    const secs = (ms: number) => Math.max(0, Math.ceil((ms - nowMs) / 1000));
    return {
      phase: this.phase,
      round: this.round,
      remainingSec: this.phase === 'idle' ? 0 : secs(this.phaseEndsAtMs),
      reminders: this.reminders.map((r) => ({ id: r.id, text: r.text, remainingSec: secs(r.dueAtMs) })),
    };
  }

  exportState(nowMs: number, epochNowMs: number): StoredAssistantState {
    const delta = epochNowMs - nowMs;
    return {
      reminders: this.reminders
        .filter((r) => r.dueAtMs > nowMs)
        .slice(0, MAX_REMINDERS)
        .map((r) => ({
          id: r.id,
          text: r.text,
          dueAtEpochMs: Math.round(r.dueAtMs + delta),
        })),
      activePhase: this.phase,
      phaseEndsAtEpochMs:
        this.phase !== 'idle' && this.phaseEndsAtMs > nowMs ? Math.round(this.phaseEndsAtMs + delta) : null,
      round: this.round,
    };
  }

  restoreState(stored: StoredAssistantState, nowMs: number, epochNowMs: number): void {
    this.reminders = [];
    let maxId = 0;
    for (const r of stored.reminders ?? []) {
      const text = (r.text ?? '').trim().slice(0, MAX_REMINDER_TEXT);
      if (!text || typeof r.dueAtEpochMs !== 'number' || r.dueAtEpochMs <= epochNowMs) continue;
      if (this.reminders.length >= MAX_REMINDERS) break;
      const id = Number.isInteger(r.id) && r.id > 0 ? r.id : ++maxId;
      maxId = Math.max(maxId, id);
      this.reminders.push({
        id,
        text,
        dueAtMs: nowMs + (r.dueAtEpochMs - epochNowMs),
      });
    }
    this.reminders.sort((a, b) => a.dueAtMs - b.dueAtMs);
    this.nextId = maxId + 1;

    if (
      (stored.activePhase === 'focus' || stored.activePhase === 'break') &&
      typeof stored.phaseEndsAtEpochMs === 'number' &&
      stored.phaseEndsAtEpochMs > epochNowMs
    ) {
      this.phase = stored.activePhase;
      this.round = Math.max(1, stored.round || 1);
      this.phaseEndsAtMs = nowMs + (stored.phaseEndsAtEpochMs - epochNowMs);
    } else {
      this.phase = 'idle';
      this.round = 0;
      this.phaseEndsAtMs = 0;
    }
  }
}
