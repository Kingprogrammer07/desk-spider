import { invoke } from '@tauri-apps/api/core';
import { t, translateError } from '../shared/i18n';
import { logWarn } from '../shared/log';
import type { AiProvider, AppConfig, PetProfile } from '../shared/types';

/** Mirrors `ChatTurn` in src-tauri/src/ai/mod.rs. */
export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** Mirrors `KeyState` / `AiProviderStatus` in src-tauri/src/ai. */
type KeyState = 'missing' | 'saved' | 'unreadable';
interface ProviderStatus {
  provider: AiProvider;
  key: KeyState;
  defaultModel: string;
}

export const PROVIDERS: readonly AiProvider[] = ['gemini', 'openai', 'anthropic', 'ollama'];
/** Same limits the backend enforces. */
export const MAX_SENT_TURNS = 16;
export const MAX_MESSAGE_CHARS = 2000;
/** Messages kept on screen per spider (RAM only, gone on restart). */
const MAX_SHOWN_TURNS = 60;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const REMOVE_CONFIRM_MS = 4000;
/** Within this many px of the bottom the list follows new messages. */
const STICK_TO_BOTTOM_PX = 40;

const KEY_PAGES: Record<Exclude<AiProvider, 'ollama'>, string> = {
  gemini: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://platform.claude.com/settings/keys',
};

/**
 * The tail of a conversation that one request may carry: at most MAX_SENT_TURNS turns,
 * starting with a user turn (the backend requires user-first, alternating, user-last).
 */
export function turnsToSend(history: readonly ChatTurn[]): ChatTurn[] {
  let tail = history.slice(-MAX_SENT_TURNS);
  while (tail.length > 0 && tail[0].role !== 'user') tail = tail.slice(1);
  return tail;
}

/** Same rule as `is_valid_model` in src-tauri/src/ai/mod.rs; empty means "default". */
export function isValidModel(model: string): boolean {
  return model === '' || MODEL_RE.test(model);
}

export interface AiCardDeps {
  getConfig(): AppConfig | null;
  getPet(): PetProfile;
  saveConfig(next: AppConfig): void;
}

/** Per-spider chat state; RAM only. */
interface PetChat {
  turns: ChatTurn[];
  /** Typed but not sent yet (survives switching spiders and layout rebuilds). */
  draft: string;
  /** The last send that failed, for "Try again", with its translated error. */
  failed: { text: string; error: string } | null;
}

let deps: AiCardDeps | null = null;
const chats = new Map<string, PetChat>();
let statuses: ProviderStatus[] = [];
let statusState: 'loading' | 'ready' | 'error' = 'loading';
let pendingPetId: string | null = null;
let keyNotice: { text: string; isError: boolean } | null = null;
let removeArmedUntil = 0;
/** Spider whose draft the message box currently holds. */
let shownPetId: string | null = null;
/** What the chat list was last built from, so unrelated re-renders leave it alone. */
let renderedListKey = '';
const loadedPets = new Set<string>();

async function ensureHistoryLoaded(petId: string): Promise<void> {
  if (loadedPets.has(petId) || !deps?.getConfig()?.aiSaveHistory) return;
  loadedPets.add(petId);
  try {
    const saved = await invoke<ChatTurn[]>('ai_load_history', { petId });
    const chat = chatFor(petId);
    if (chat.turns.length === 0 && Array.isArray(saved) && saved.length > 0) {
      chat.turns = saved;
      renderAiCard();
    }
  } catch (err: unknown) {
    logWarn('ai_history_load_failed', { error: String(err) });
  }
}

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;

function chatFor(petId: string): PetChat {
  let chat = chats.get(petId);
  if (!chat) {
    chat = { turns: [], draft: '', failed: null };
    chats.set(petId, chat);
  }
  return chat;
}

/** Static markup of the chat card (built once per language). */
export function aiCardHtml(): string {
  const options = PROVIDERS.map((p) => `<option value="${p}">${t(`ai.provider.${p}`)}</option>`).join('');
  return `
    <div class="ai-card">
      <p class="brand-sub ai-intro">${t('ai.intro')}</p>
      <div class="ai-settings">
        <div class="field">
          <label for="sel-ai-provider">${t('ai.provider')}</label>
          <select id="sel-ai-provider">${options}</select>
        </div>
        <div id="ai-key-field" class="field">
          <label for="inp-ai-key">${t('ai.key')}</label>
          <div class="ai-key-row">
            <input id="inp-ai-key" type="password" autocomplete="off" spellcheck="false" maxlength="256"
              placeholder="${t('ai.keyPlaceholder')}" />
            <button id="btn-ai-key-save" type="button" class="primary">${t('ai.keySave')}</button>
          </div>
        </div>
      </div>
      <div class="ai-key-status">
        <span id="ai-key-state" role="status"></span>
        <button id="btn-ai-get-key" type="button" class="link-button">${t('ai.getKey')}</button>
        <button id="btn-ai-key-remove" type="button" class="danger"></button>
      </div>
      <details class="ai-advanced">
        <summary>${t('ai.advanced')}</summary>
        <div class="field">
          <label for="inp-ai-model">${t('ai.model')}</label>
          <input id="inp-ai-model" type="text" maxlength="64" spellcheck="false" aria-describedby="ai-model-hint" />
          <small id="ai-model-hint" class="ai-hint"></small>
        </div>
      </details>
      <p class="ai-privacy">${t('ai.privacy')}</p>
      <ul id="ai-chat" class="ai-chat"></ul>
      <p id="ai-live" class="sr-only" aria-live="polite"></p>
      <div id="ai-error" class="ai-error" role="alert" hidden>
        <span id="ai-error-text"></span>
        <button id="btn-ai-retry" type="button">${t('ai.retry')}</button>
      </div>
      <div class="ai-compose">
        <input id="inp-ai-message" type="text" maxlength="${MAX_MESSAGE_CHARS}" aria-label="${t('ai.messageLabel')}" />
        <button id="btn-ai-send" type="button" class="primary">${t('ai.send')}</button>
        <button id="btn-ai-clear" type="button" title="${t('ai.clear')}" aria-label="${t('ai.clear')}">⟲</button>
      </div>
    </div>
  `;
}

function currentProvider(): AiProvider {
  return deps?.getConfig()?.aiProvider ?? 'gemini';
}

function statusOf(provider: AiProvider): ProviderStatus | undefined {
  return statuses.find((s) => s.provider === provider);
}

async function refreshStatus(): Promise<void> {
  try {
    statuses = await invoke<ProviderStatus[]>('ai_status');
    statusState = 'ready';
  } catch (err: unknown) {
    statusState = 'error';
    logWarn('ai_status_failed', { error: String(err) });
  }
  renderAiCard();
}

/** The model the card shows right now (a valid override or the provider default). */
function chosenModel(): string {
  const field = el<HTMLInputElement>('inp-ai-model');
  const typed = field?.value.trim() ?? '';
  return isValidModel(typed) ? typed : '';
}

async function send(textOverride?: string): Promise<void> {
  if (!deps || pendingPetId) return;
  const input = el<HTMLInputElement>('inp-ai-message');
  if (!input) return;
  const petId = deps.getPet().id;
  const chat = chatFor(petId);
  const text = (textOverride ?? input.value).trim();
  if (!text) {
    input.focus();
    return;
  }
  if (currentProvider() !== 'ollama' && statusOf(currentProvider())?.key !== 'saved') {
    chat.failed = { text, error: t('ai.needKey') };
    chat.draft = text;
    input.value = text;
    renderAiCard();
    el<HTMLInputElement>('inp-ai-key')?.focus();
    return;
  }
  chat.turns.push({ role: 'user', text });
  chat.draft = '';
  chat.failed = null;
  input.value = '';
  pendingPetId = petId;
  renderAiCard();
  try {
    const reply = await invoke<string>('ai_chat', {
      petId,
      provider: currentProvider(),
      model: chosenModel(),
      turns: turnsToSend(chat.turns),
    });
    chat.turns.push({ role: 'assistant', text: reply });
    if (chat.turns.length > MAX_SHOWN_TURNS) chat.turns.splice(0, chat.turns.length - MAX_SHOWN_TURNS);
    const live = el<HTMLParagraphElement>('ai-live');
    if (live && deps.getPet().id === petId) live.textContent = reply;
  } catch (err: unknown) {
    // Take the unanswered message back out, so the turns keep alternating; it waits in
    // the box (or behind "Try again") to be resent.
    chat.turns.pop();
    chat.failed = { text, error: translateError(err) };
    if (!chat.draft) chat.draft = text;
    const box = el<HTMLInputElement>('inp-ai-message');
    if (box && shownPetId === petId && !box.value) box.value = text;
  } finally {
    pendingPetId = null;
    renderAiCard();
    el<HTMLInputElement>('inp-ai-message')?.focus();
  }
}

async function saveKey(): Promise<void> {
  const input = el<HTMLInputElement>('inp-ai-key');
  if (!input) return;
  const key = input.value.trim();
  if (!key) {
    input.focus();
    return;
  }
  try {
    await invoke('ai_set_key', { provider: currentProvider(), key });
    input.value = '';
    keyNotice = { text: t('ai.keySavedNotice'), isError: false };
  } catch (err: unknown) {
    keyNotice = { text: translateError(err), isError: true };
  }
  await refreshStatus();
}

async function removeKey(): Promise<void> {
  const now = Date.now();
  if (now > removeArmedUntil) {
    removeArmedUntil = now + REMOVE_CONFIRM_MS;
    renderAiCard();
    window.setTimeout(renderAiCard, REMOVE_CONFIRM_MS + 50);
    return;
  }
  removeArmedUntil = 0;
  try {
    await invoke('ai_clear_key', { provider: currentProvider() });
    keyNotice = null;
  } catch (err: unknown) {
    keyNotice = { text: translateError(err), isError: true };
  }
  await refreshStatus();
}

export function wireAiCard(d: AiCardDeps): void {
  deps = d;
  shownPetId = null; // fresh layout: the box is empty, restore the draft on render
  renderedListKey = '';
  el<HTMLSelectElement>('sel-ai-provider')!.onchange = (e) => {
    const cfg = deps?.getConfig();
    if (!cfg) return;
    const provider = (e.target as HTMLSelectElement).value as AiProvider;
    if (!PROVIDERS.includes(provider)) return;
    keyNotice = null;
    removeArmedUntil = 0;
    el<HTMLInputElement>('inp-ai-key')!.value = '';
    el<HTMLInputElement>('inp-ai-model')!.value = '';
    // A model id belongs to one provider: switching resets it to the new default.
    deps?.saveConfig({ ...cfg, aiProvider: provider, aiModel: '' });
    renderAiCard();
  };
  const model = el<HTMLInputElement>('inp-ai-model')!;
  model.oninput = () => renderModelHint();
  model.onchange = () => {
    const cfg = deps?.getConfig();
    const value = model.value.trim();
    if (!cfg || !isValidModel(value)) return; // stays in the box, marked invalid
    deps?.saveConfig({ ...cfg, aiModel: value });
  };
  const keyInput = el<HTMLInputElement>('inp-ai-key')!;
  keyInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void saveKey();
  });
  keyInput.addEventListener('input', () => {
    if (keyNotice) {
      keyNotice = null;
      renderAiCard();
    }
  });
  el<HTMLButtonElement>('btn-ai-key-save')!.onclick = () => void saveKey();
  el<HTMLButtonElement>('btn-ai-key-remove')!.onclick = () => void removeKey();
  el<HTMLButtonElement>('btn-ai-get-key')!.onclick = () => {
    const prov = currentProvider();
    if (prov === 'ollama') return;
    void invoke('open_source_link', { url: KEY_PAGES[prov] }).catch((err: unknown) =>
      logWarn('open_key_page_failed', { error: String(err) }),
    );
  };
  const message = el<HTMLInputElement>('inp-ai-message')!;
  message.addEventListener('input', () => {
    if (deps) chatFor(deps.getPet().id).draft = message.value;
  });
  message.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) void send();
  });
  el<HTMLButtonElement>('btn-ai-send')!.onclick = () => void send();
  el<HTMLButtonElement>('btn-ai-retry')!.onclick = () => {
    const failed = deps ? chatFor(deps.getPet().id).failed : null;
    if (failed) void send(failed.text);
  };
  el<HTMLButtonElement>('btn-ai-clear')!.onclick = () => {
    if (!deps || pendingPetId) return;
    const petId = deps.getPet().id;
    const chat = chatFor(petId);
    chat.turns = [];
    chat.failed = null;
    void invoke('ai_clear_history', { petId }).catch((err: unknown) =>
      logWarn('ai_history_clear_failed', { error: String(err) }),
    );
    renderAiCard();
  };
  void refreshStatus();
}

function renderModelHint(): void {
  const model = el<HTMLInputElement>('inp-ai-model');
  const hint = el<HTMLElement>('ai-model-hint');
  if (!model || !hint) return;
  const ok = isValidModel(model.value.trim());
  model.setAttribute('aria-invalid', String(!ok));
  hint.dataset.error = String(!ok);
  hint.textContent = ok
    ? t('ai.modelHint', { model: statusOf(currentProvider())?.defaultModel ?? '' })
    : t('ai.modelInvalid');
}

function chatItem(turn: ChatTurn, petName: string): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `ai-msg ${turn.role}`;
  const who = document.createElement('span');
  who.className = 'ai-who';
  who.textContent = turn.role === 'user' ? t('ai.you') : petName;
  const body = document.createElement('span');
  body.className = 'ai-text';
  body.textContent = turn.text; // user and model text: textContent only, never HTML
  li.append(who, body);
  return li;
}

function keyStatusText(status: ProviderStatus | undefined, provider: AiProvider): string {
  if (provider === 'ollama') return t('ai.ollamaReady');
  if (statusState === 'loading') return '…';
  if (statusState === 'error') return t('ai.statusError');
  if (status?.key === 'saved') return t('ai.keySaved');
  if (status?.key === 'unreadable') return t('ai.keyUnreadable');
  return t('ai.keyMissing');
}

/** Rebuilds the message list only when its content changed; keeps the reader's scroll. */
function renderChatList(list: HTMLUListElement, pet: PetProfile, chat: PetChat, status: ProviderStatus | undefined): void {
  const pending = pendingPetId === pet.id;
  const last = chat.turns[chat.turns.length - 1];
  const key = [pet.id, pet.name, chat.turns.length, last?.text.length ?? 0, pending, statusState, status?.key].join('|');
  if (key === renderedListKey) return;
  renderedListKey = key;

  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < STICK_TO_BOTTOM_PX;
  const items = chat.turns.map((turn) => chatItem(turn, pet.name));
  if (pending) {
    const li = document.createElement('li');
    li.className = 'ai-msg assistant pending';
    li.textContent = t('ai.thinking', { name: pet.name });
    items.push(li);
  }
  if (items.length === 0) {
    const li = document.createElement('li');
    li.className = 'diary-empty';
    li.textContent = statusState === 'ready' && status?.key !== 'saved' ? t('ai.needKey') : t('ai.empty');
    items.push(li);
  }
  list.replaceChildren(...items);
  if (nearBottom || pending) list.scrollTop = list.scrollHeight;
}

/** Updates the live parts of the card (provider, key state, conversation). */
export function renderAiCard(): void {
  const cfg = deps?.getConfig();
  const list = el<HTMLUListElement>('ai-chat');
  if (!deps || !cfg || !list) return;
  const pet = deps.getPet();
  const chat = chatFor(pet.id);
  const provider = cfg.aiProvider;
  const status = statusOf(provider);

  const select = el<HTMLSelectElement>('sel-ai-provider')!;
  if (select.value !== provider) select.value = provider;
  const model = el<HTMLInputElement>('inp-ai-model')!;
  // Never overwrite what the user is typing, nor an invalid value they still have to fix.
  if (document.activeElement !== model && isValidModel(model.value.trim())) model.value = cfg.aiModel;
  model.placeholder = status?.defaultModel ?? '';
  renderModelHint();

  const keyNeeded = provider !== 'ollama';
  const keyField = el<HTMLDivElement>('ai-key-field');
  if (keyField) keyField.hidden = !keyNeeded;
  const getKeyBtn = el<HTMLButtonElement>('btn-ai-get-key');
  if (getKeyBtn) getKeyBtn.hidden = !keyNeeded;
  const keyState = el<HTMLSpanElement>('ai-key-state')!;
  keyState.textContent = keyNotice?.text ?? keyStatusText(status, provider);
  keyState.dataset.state = keyNotice
    ? keyNotice.isError
      ? 'error'
      : 'saved'
    : !keyNeeded
      ? 'saved'
      : (status?.key ?? 'missing');
  const remove = el<HTMLButtonElement>('btn-ai-key-remove')!;
  remove.hidden = !keyNeeded || !status || status.key === 'missing';
  remove.textContent = Date.now() < removeArmedUntil ? t('ai.keyRemoveConfirm') : t('ai.keyRemove');

  void ensureHistoryLoaded(pet.id);
  renderChatList(list, pet, chat, status);

  const errorBox = el<HTMLDivElement>('ai-error')!;
  errorBox.hidden = !chat.failed;
  el<HTMLSpanElement>('ai-error-text')!.textContent = chat.failed?.error ?? '';

  const input = el<HTMLInputElement>('inp-ai-message')!;
  if (shownPetId !== pet.id) {
    // Another spider (or a rebuilt layout): show that spider's own unsent draft.
    input.value = chat.draft;
    shownPetId = pet.id;
  }
  const busy = pendingPetId !== null;
  const waitingOn = busy ? (deps.getConfig()?.pets.find((p) => p.id === pendingPetId)?.name ?? '') : '';
  input.placeholder =
    busy && pendingPetId !== pet.id ? t('ai.waitingOther', { name: waitingOn }) : t('ai.inputPlaceholder', { name: pet.name });
  input.disabled = busy;
  el<HTMLButtonElement>('btn-ai-send')!.disabled = busy;
  el<HTMLButtonElement>('btn-ai-retry')!.disabled = busy;
  el<HTMLButtonElement>('btn-ai-clear')!.disabled = busy;
}
