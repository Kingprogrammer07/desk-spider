import { describe, expect, it } from 'vitest';
import {
  AssistantTimers,
  BREAK_MINUTES,
  FOCUS_MINUTES,
  MAX_REMINDERS,
  parseAssistantCommand,
} from '../src/engine/assistantTimers';

const MIN = 60_000;

describe('assistant commands from the Terrarium', () => {
  it('accepts well-formed commands and rejects anything else', () => {
    expect(parseAssistantCommand('{"op":"pomodoro_start"}')).toEqual({ op: 'pomodoro_start' });
    expect(parseAssistantCommand('{"op":"reminder_add","text":"  Suv ich  ","minutes":10}')).toEqual({
      op: 'reminder_add',
      text: 'Suv ich',
      minutes: 10,
    });
    expect(parseAssistantCommand('not json')).toBeNull();
    expect(parseAssistantCommand('{"op":"reminder_add","text":"","minutes":10}')).toBeNull();
    expect(parseAssistantCommand('{"op":"reminder_add","text":"x","minutes":0}')).toBeNull();
    expect(parseAssistantCommand('{"op":"reminder_add","text":"x","minutes":100000}')).toBeNull();
    expect(parseAssistantCommand('{"op":"reminder_remove","id":"1"}')).toBeNull();
    expect(parseAssistantCommand('{"op":"format_disk"}')).toBeNull();
    expect(parseAssistantCommand('null')).toBeNull();
  });

  it('cuts overlong reminder text', () => {
    const cmd = parseAssistantCommand(JSON.stringify({ op: 'reminder_add', text: 'a'.repeat(500), minutes: 5 }));
    expect(cmd && cmd.op === 'reminder_add' && cmd.text.length).toBe(120);
  });
});

describe('AssistantTimers', () => {
  it('runs pomodoro focus and break blocks in rounds until stopped', () => {
    const a = new AssistantTimers();
    a.apply({ op: 'pomodoro_start' }, 0);
    expect(a.inFocusBlock).toBe(true);
    expect(a.tick(FOCUS_MINUTES * MIN - 1)).toEqual([]);
    expect(a.tick(FOCUS_MINUTES * MIN)).toEqual([{ kind: 'break_start', round: 1 }]);
    expect(a.inFocusBlock).toBe(false);
    expect(a.tick((FOCUS_MINUTES + BREAK_MINUTES) * MIN)).toEqual([{ kind: 'focus_start', round: 2 }]);
    a.apply({ op: 'pomodoro_stop' }, 0);
    expect(a.snapshot(0).phase).toBe('idle');
    expect(a.tick(10 * 60 * MIN)).toEqual([]);
  });

  it('fires reminders in due order and lets the user cancel them', () => {
    const a = new AssistantTimers();
    a.apply({ op: 'reminder_add', text: 'Later', minutes: 10 }, 0);
    a.apply({ op: 'reminder_add', text: 'Sooner', minutes: 5 }, 0);
    a.apply({ op: 'reminder_add', text: 'Cancelled', minutes: 7 }, 0);
    const cancelled = a.snapshot(0).reminders.find((r) => r.text === 'Cancelled')!;
    expect(a.snapshot(0).reminders.map((r) => r.text)).toEqual(['Sooner', 'Cancelled', 'Later']);
    expect(a.apply({ op: 'reminder_remove', id: cancelled.id }, 0)).toBe(true);
    expect(a.tick(20 * MIN)).toEqual([
      { kind: 'reminder', text: 'Sooner' },
      { kind: 'reminder', text: 'Later' },
    ]);
    expect(a.snapshot(20 * MIN).reminders).toEqual([]);
  });

  it('caps the reminder list', () => {
    const a = new AssistantTimers();
    for (let i = 0; i < MAX_REMINDERS; i++) expect(a.apply({ op: 'reminder_add', text: `r${i}`, minutes: 5 }, 0)).toBe(true);
    expect(a.apply({ op: 'reminder_add', text: 'one too many', minutes: 5 }, 0)).toBe(false);
  });

  it('reports remaining time for the Terrarium', () => {
    const a = new AssistantTimers();
    a.apply({ op: 'pomodoro_start' }, 0);
    expect(a.snapshot(60_000).remainingSec).toBe((FOCUS_MINUTES - 1) * 60);
  });

  it('supports custom pomodoro durations and exports/restores across restarts', () => {
    const a = new AssistantTimers();
    a.setDurations(50, 10);
    a.apply({ op: 'pomodoro_start' }, 1000);
    a.apply({ op: 'reminder_add', text: 'Stand up', minutes: 15 }, 1000);
    const saved = a.exportState(1000, 1_700_000_000_000);
    expect(saved.activePhase).toBe('focus');
    expect(saved.reminders).toHaveLength(1);

    const b = new AssistantTimers();
    b.restoreState(
      {
        ...saved,
        reminders: [
          ...saved.reminders,
          { id: 99, text: 'Already expired', dueAtEpochMs: 1_699_999_000_000 },
        ],
      },
      5000,
      1_700_000_060_000,
    );
    const snap = b.snapshot(5000);
    expect(snap.phase).toBe('focus');
    expect(snap.remainingSec).toBe(49 * 60);
    expect(snap.reminders.map((r) => r.text)).toEqual(['Stand up']);
  });
});

describe('formatClock', () => {
  it('shows minutes:seconds, adding hours when needed', async () => {
    const { formatClock } = await import('../src/control/assistantPanel');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(1499)).toBe('24:59');
    expect(formatClock(3909)).toBe('1:05:09');
    expect(formatClock(-5)).toBe('0:00');
  });
});
