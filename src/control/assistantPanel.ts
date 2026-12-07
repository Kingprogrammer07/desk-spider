import { invoke } from '@tauri-apps/api/core';
import type { AssistantCommand, AssistantSnapshot } from '../engine/assistantTimers';
import { MAX_REMINDER_TEXT } from '../engine/assistantTimers';
import type { AppConfig } from '../shared/types';
import { t } from '../shared/i18n';
import { logWarn } from '../shared/log';

const MINUTE_CHOICES = [5, 10, 15, 30, 60, 120];
export const POMODORO_PRESETS: ReadonlyArray<readonly [number, number]> = [
  [15, 3],
  [25, 5],
  [50, 10],
];

export interface AssistantCardDeps {
  getConfig(): AppConfig | null;
  saveConfig(next: AppConfig): void;
}

/** "1:05:09" / "24:59" */
export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

function send(cmd: AssistantCommand): void {
  void invoke('dispatch_overlay_action', { action: 'assistant', payload: JSON.stringify(cmd) }).catch((err: unknown) =>
    logWarn('assistant_dispatch_failed', { error: String(err) }),
  );
}

/** Static markup of the helper card (built once per language). */
export function assistantCardHtml(): string {
  const options = MINUTE_CHOICES.map((n) => `<option value="${n}">${t('assist.minutes', { n })}</option>`).join('');
  const presets = POMODORO_PRESETS.map(
    ([f, b]) => `<option value="${f}/${b}">${f} / ${b}</option>`,
  ).join('');
  return `
    <p class="brand-sub" style="margin:0 0 8px;">${t('assist.pomodoroHint')}</p>
    <div class="assist-row">
      <span id="assist-phase" class="assist-phase"></span>
      <div class="assist-controls">
        <select id="sel-pomodoro-preset" aria-label="${t('assist.presetLabel')}">${presets}</select>
        <button id="btn-pomodoro" type="button"></button>
      </div>
    </div>
    <div class="assist-form">
      <input id="inp-reminder" type="text" maxlength="${MAX_REMINDER_TEXT}" placeholder="${t('assist.reminderPlaceholder')}" />
      <select id="sel-reminder-min">${options}</select>
      <button id="btn-reminder-add" type="button">${t('assist.add')}</button>
    </div>
    <ul id="reminder-list" class="reminder-list"></ul>
  `;
}

export function wireAssistantCard(
  getState: () => AssistantSnapshot | null,
  deps?: AssistantCardDeps,
): void {
  document.getElementById('btn-pomodoro')!.onclick = () => {
    send({ op: getState()?.phase === 'idle' || !getState() ? 'pomodoro_start' : 'pomodoro_stop' });
  };
  const preset = document.getElementById('sel-pomodoro-preset') as HTMLSelectElement | null;
  if (preset && deps) {
    preset.onchange = () => {
      const cfg = deps.getConfig();
      if (!cfg) return;
      const [f, b] = preset.value.split('/').map(Number);
      if (!Number.isFinite(f) || !Number.isFinite(b)) return;
      deps.saveConfig({ ...cfg, focusMinutes: f, breakMinutes: b });
    };
  }
  const input = document.getElementById('inp-reminder') as HTMLInputElement;
  const add = () => {
    const text = input.value.trim();
    if (!text) {
      input.focus();
      return;
    }
    const minutes = Number((document.getElementById('sel-reminder-min') as HTMLSelectElement).value);
    send({ op: 'reminder_add', text, minutes });
    input.value = '';
  };
  document.getElementById('btn-reminder-add')!.onclick = add;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') add();
  });
}

/** Updates the live parts of the card from the overlay's latest snapshot. */
export function renderAssistantState(
  state: AssistantSnapshot | null,
  focusMinutes = 25,
  breakMinutes = 5,
): void {
  const phaseEl = document.getElementById('assist-phase');
  const btn = document.getElementById('btn-pomodoro');
  const list = document.getElementById('reminder-list');
  const preset = document.getElementById('sel-pomodoro-preset') as HTMLSelectElement | null;
  if (preset && document.activeElement !== preset) {
    const key = `${focusMinutes}/${breakMinutes}`;
    if (POMODORO_PRESETS.some(([f, b]) => `${f}/${b}` === key)) {
      preset.value = key;
    }
  }
  if (!phaseEl || !btn || !list) return;
  const phase = state?.phase ?? 'idle';
  phaseEl.textContent =
    phase === 'idle'
      ? t('assist.phase.idle')
      : t(phase === 'focus' ? 'assist.phase.focus' : 'assist.phase.break', {
          round: state?.round ?? 1,
          time: formatClock(state?.remainingSec ?? 0),
        });
  phaseEl.dataset.phase = phase;
  btn.textContent = phase === 'idle' ? t('assist.pomodoroStart') : t('assist.pomodoroStop');

  const reminders = state?.reminders ?? [];
  if (reminders.length === 0) {
    const li = document.createElement('li');
    li.className = 'diary-empty';
    li.textContent = t('assist.none');
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(
    ...reminders.map((r) => {
      const li = document.createElement('li');
      const text = document.createElement('span');
      text.className = 'reminder-text';
      text.textContent = r.text; // user-provided: textContent only
      const when = document.createElement('span');
      when.className = 'reminder-when';
      when.textContent = t('assist.inTime', { time: formatClock(r.remainingSec) });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'reminder-del';
      del.textContent = '×';
      del.title = t('assist.remove');
      del.setAttribute('aria-label', `${t('assist.remove')}: ${r.text}`);
      del.onclick = () => send({ op: 'reminder_remove', id: r.id });
      li.append(text, when, del);
      return li;
    }),
  );
}
