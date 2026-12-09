import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { SPIDER_SPECIES, getSpeciesSpec } from '../shared/species';
import type { AppConfig, InteractiveMode, PetProfile, SpiderSpeciesId } from '../shared/types';
import { trustTier, trustTierLabel } from '../shared/trust';
import { LANGS, LANG_NAMES, getLang, isLang, setLang, t, translateError, type MessageKey } from '../shared/i18n';
import { renderLifeStory } from './lifeStory';
import { buildFamilyForest, renderFamilyForest } from './familyTree';
import { renderCreatorLine, renderCredits } from './credits';
import { MAX_SPIDERS } from '../shared/limits';
import { renderFact, renderSpeciesScience } from './sciencePanel';
import { assistantCardHtml, renderAssistantState, wireAssistantCard } from './assistantPanel';
import { CUTE_TINTS, isCuteTint } from '../shared/tints';
import { THEMES, applyTheme, bootTheme, isTheme } from './theme';
import { aiCardHtml, renderAiCard, wireAiCard } from './aiChatPanel';
import type { AssistantSnapshot } from '../engine/assistantTimers';
import { PreviewStudio } from './preview3d';

const appEl = document.getElementById('app')!;
applyTheme(bootTheme(window.localStorage), window.localStorage);

let config: AppConfig | null = null;
let selectedPetId = '';
let interactiveMode: InteractiveMode = 'passive';
let overlayHidden = false;
let studio: PreviewStudio | null = null;
let saveTimer: number | null = null;
let uiNotice = '';
let albumCount = 0;
let photoBusy = false;
let assistantState: AssistantSnapshot | null = null;


function todayYmdLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function queueSave(next: AppConfig): void {
  config = next;
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void invoke<AppConfig>('save_config_cmd', { config: next });
  }, 60);
}

function getSelectedPet(): PetProfile {
  const cfg = config!;
  const found = cfg.pets.find((p) => p.id === selectedPetId) ?? cfg.pets[0];
  selectedPetId = found.id;
  return found;
}

/**
 * The 3D studio (its own WebGL context, models and shadow map) is created only once the
 * Terrarium is actually on screen: most of the time the window waits hidden in the tray.
 */
function ensureStudio(): void {
  const stage = document.getElementById('preview-stage');
  if (studio || document.hidden || !stage) return;
  studio = new PreviewStudio(stage);
  if (config) studio.setPet(getSelectedPet());
}

document.addEventListener('visibilitychange', ensureStudio);
window.addEventListener('focus', ensureStudio);

/** Language the static layout was built in; a switch rebuilds it. */
let renderedLang = '';

function render(): void {
  if (!config) return;
  if (renderedLang && renderedLang !== getLang()) {
    // The layout carries translated text: rebuild it (and its 3D studio) in the new language.
    studio?.dispose();
    studio = null;
    appEl.innerHTML = '';
  }
  const pet = getSelectedPet();
  const spec = getSpeciesSpec(pet.species);
  const nextMoltXp = pet.level * 5;

  if (!appEl.querySelector('.layout')) {
    renderedLang = getLang();
    appEl.innerHTML = `
      <div class="layout">
        <div class="col-left">
          <div class="card header-bar">
            <div>
              <h1 class="brand-title">Desk Spider Pet</h1>
              <p class="brand-sub">${t('app.subtitle')}</p>
              <div id="creator-header"></div>
            </div>
            <span id="status-pill" class="status-pill"></span>
          </div>

          <div class="card preview-card">
            <div id="preview-stage" class="preview-stage">
              <span class="preview-hint">${t('preview.hint')}</span>
            </div>
            <div class="pet-meta-row">
              <h2 id="preview-name"></h2>
              <span id="preview-sci" class="sci-name"></span>
            </div>
            <div class="photo-row">
              <button id="btn-photo" type="button">${t('photo.take')}</button>
              <button id="btn-album" type="button">${t('photo.album')} (<span id="album-count">0</span>)</button>
            </div>
            <div class="stage-strip">
              <span id="badge-stage" class="badge-chip"></span>
              <span id="badge-mood" class="badge-chip mood"></span>
              <span id="badge-streak" class="badge-chip streak"></span>
              <span id="badge-trust" class="badge-chip trust"></span>
            </div>
            <p id="preview-desc" class="brand-sub"></p>

            <div class="meters-box">
              <div class="meter-row">
                <span>${t('meter.hunger')}</span>
                <div class="meter-track"><div id="fill-hunger" class="meter-fill hunger"></div></div>
                <span id="val-hunger"></span>
              </div>
              <div class="meter-row">
                <span>${t('meter.affection')}</span>
                <div class="meter-track"><div id="fill-affection" class="meter-fill affection"></div></div>
                <span id="val-affection"></span>
              </div>
              <div class="meter-row">
                <span>${t('meter.trust')}</span>
                <div class="meter-track"><div id="fill-trust" class="meter-fill trust"></div></div>
                <span id="val-trust"></span>
              </div>
            </div>

            <div class="ritual-box">
              <div class="ritual-pills" id="ritual-pills"></div>
              <span id="ritual-status" class="brand-sub" style="margin:0;"></span>
            </div>

            <div class="stats-grid">
              <div class="stat-box">
                <span id="stat-lvl" class="stat-val"></span>
                <span class="stat-lbl">${t('stat.level')}</span>
              </div>
              <div class="stat-box">
                <span id="stat-bugs" class="stat-val"></span>
                <span class="stat-lbl">${t('stat.bugs')}</span>
              </div>
              <div class="stat-box">
                <span id="stat-molts" class="stat-val"></span>
                <span class="stat-lbl">${t('stat.moltsAge')}</span>
              </div>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.quick')}</h3>
            <div class="actions-grid">
              <button id="btn-pet" class="primary"></button>
              <button id="btn-spawn-bug">${t('btn.spawnBug')}</button>
              <button id="btn-laser"></button>
              <button id="btn-bait"></button>
              <button id="btn-zone"></button>
              <button id="btn-clear-zone"></button>
              <button id="btn-lay-egg">${t('btn.layEgg')}</button>
              <button id="btn-weave">${t('btn.weave')}</button>
              <button id="btn-home">${t('btn.buildHome')}</button>
              <button id="btn-molt">${t('btn.molt')}</button>
              <button id="btn-clear-webs">${t('btn.clearWebs')}</button>
              <button id="btn-hide-overlay"></button>
              <button id="btn-pause"></button>
            </div>
            <p id="ui-notice" class="brand-sub" style="margin-top:8px;min-height:16px;color:var(--accent-text);"></p>
          </div>
        </div>

        <div class="col-right">
          <div class="card">
            <div class="header-bar" style="margin-bottom: 10px;">
              <h3 class="section-title" style="margin: 0;">${t('section.spiders')} (<span id="pet-count">1</span>/<span id="pet-max"></span>)</h3>
              <div style="display:flex;gap:6px;">
                <button id="btn-add-pet">${t('btn.addPet')}</button>
                <button id="btn-del-pet" class="danger">${t('btn.delPet')}</button>
              </div>
            </div>
            <div id="roster-tabs" class="roster-tabs"></div>

            <div class="field-grid">
              <div class="field">
                <label>${t('field.name')}</label>
                <input id="inp-name" type="text" maxlength="20" />
              </div>
              <div class="field">
                <label>${t('field.species')}</label>
                <select id="sel-species">
                  <option value="jumping">${t('species.jumping.name')} (Habronattus)</option>
                  <option value="wolf">${t('species.wolf.name')} (Rabidosa)</option>
                  <option value="black_widow">${t('species.black_widow.name')} (Latrodectus)</option>
                </select>
              </div>
              <div class="field">
                <label>${t('field.size')} <span id="lbl-scale">1.0x</span></label>
                <input id="rng-scale" type="range" min="0.6" max="2.0" step="0.05" />
              </div>
              <div class="field">
                <label>${t('field.tint')}</label>
                <div id="swatches" class="swatches"></div>
              </div>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.assistant')}</h3>
            ${assistantCardHtml()}
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.ai')}</h3>
            ${aiCardHtml()}
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.lifeStory')}</h3>
            <div id="trait-chips" class="stage-strip"></div>
            <ul id="diary-list" class="diary-list"></ul>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.science')}</h3>
            <div id="science-card"></div>
            <div class="fact-box">
              <div class="fact-head">
                <span class="fact-label">${t('fact.label')}</span>
                <button id="btn-next-fact" type="button">${t('btn.nextFact')}</button>
              </div>
              <p id="fact-text"></p>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.family')}</h3>
            <div id="family-tree"></div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.eggs')}</h3>
            <div id="eggs-panel"></div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.ecosystem')}</h3>
            <div class="field-grid">
              <div class="field">
                <label>${t('eco.aggression')} <span id="lbl-aggr"></span></label>
                <input id="rng-aggr" type="range" min="0" max="1" step="0.05" />
              </div>
              <div class="field">
                <label>${t('eco.webDensity')} <span id="lbl-web"></span></label>
                <input id="rng-web" type="range" min="0" max="1" step="0.05" />
              </div>
              <div class="field">
                <label>${t('eco.bugRate')} <span id="lbl-bugs"></span></label>
                <input id="rng-bugs" type="range" min="0.2" max="2.5" step="0.1" />
              </div>
              <div class="field">
                <label>${t('eco.volume')} <span id="lbl-vol"></span></label>
                <input id="rng-vol" type="range" min="0" max="1" step="0.05" />
              </div>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.language')}</h3>
            <select id="sel-language" aria-label="${t('section.language')}">
              ${LANGS.map((l) => `<option value="${l}">${LANG_NAMES[l]}</option>`).join('')}
            </select>
            <div class="field" style="margin-top:10px;">
              <label for="sel-theme">${t('theme.title')}</label>
              <select id="sel-theme">
                ${THEMES.map((th) => `<option value="${th}">${t(`theme.${th}`)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.windows')}</h3>
            <div class="toggle-list" id="toggles-list"></div>
          </div>

          <div class="card">
            <h3 class="section-title">${t('section.credits')}</h3>
            <div id="credits"></div>
          </div>

          <div class="hotkey-bar">
            <span><span class="kbd">Ctrl+Alt+O</span> ${t('hotkey.terrarium')}</span>
            <span><span class="kbd">Ctrl+Alt+P</span> ${t('hotkey.pet')}</span>
            <span><span class="kbd">Ctrl+Alt+C</span> ${t('hotkey.call')}</span>
            <span><span class="kbd">Ctrl+Alt+L</span> ${t('hotkey.laser')}</span>
            <span><span class="kbd">Ctrl+Alt+F</span> ${t('hotkey.bug')}</span>
            <span><span class="kbd">Ctrl+Alt+S</span> ${t('hotkey.hide')}</span>
            <span><span class="kbd">Esc</span> ${t('hotkey.esc')}</span>
          </div>
        </div>
      </div>
    `;

    ensureStudio();
    wireStaticEvents();
    renderCreatorLine(document.getElementById('creator-header')!);
    renderCredits(document.getElementById('credits')!);
    wireAssistantCard(() => assistantState, { getConfig: () => config, saveConfig: queueSave });
    wireAiCard({ getConfig: () => config, getPet: getSelectedPet, saveConfig: queueSave });
    const factEl = document.getElementById('fact-text')!;
    let factIdx = Math.floor(Math.random() * 1000);
    renderFact(factEl, factIdx);
    document.getElementById('btn-next-fact')!.onclick = () => renderFact(factEl, ++factIdx);
  }

  // Update dynamic values
  const pill = document.getElementById('status-pill')!;
  pill.textContent = overlayHidden
    ? t('status.hidden')
    : config.paused
      ? t('status.paused')
      : t('status.running');
  pill.className = `status-pill ${config.paused || overlayHidden ? 'paused' : ''}`;

  document.getElementById('preview-name')!.textContent = `${pet.name} — ${t(`species.${pet.species}.name`)}`;
  document.getElementById('preview-sci')!.textContent = spec.scientificName;
  document.getElementById('preview-desc')!.textContent = t(`species.${pet.species}.summary`);

  // Each chip says what it measures ("Age: …", "Mood: …") and explains itself on hover.
  const stageEl = document.getElementById('badge-stage')!;
  stageEl.textContent = `${t('badge.stageLabel', { v: t(`stage.${pet.stage}`) })} · ${t('badge.generation', { n: pet.generation })}`;
  stageEl.title = t(`hint.stage.${pet.stage}`);
  const moodEl = document.getElementById('badge-mood')!;
  moodEl.textContent = t('badge.moodLabel', { v: t(`mood.${pet.mood}`) });
  moodEl.title = t('hint.mood');
  document.getElementById('badge-streak')!.textContent = t('badge.streak', { n: pet.careStreakDays });

  const hunger = Math.round(pet.hunger ?? 75);
  const affection = Math.round(pet.affection ?? 40);
  const trust = Math.round(pet.trust ?? 28);
  (document.getElementById('fill-hunger') as HTMLElement).style.width = `${hunger}%`;
  (document.getElementById('fill-affection') as HTMLElement).style.width = `${affection}%`;
  (document.getElementById('fill-trust') as HTMLElement).style.width = `${trust}%`;
  document.getElementById('val-hunger')!.textContent = `${hunger}%`;
  document.getElementById('val-affection')!.textContent = `${affection}%`;
  document.getElementById('val-trust')!.textContent = `${trust}%`;
  const tier = trustTier(trust);
  const trustEl = document.getElementById('badge-trust')!;
  trustEl.textContent = t('badge.trustLabel', { v: trustTierLabel(tier) });
  trustEl.title = t(`hint.trust.${tier}`);

  const pillsEl = document.getElementById('ritual-pills')!;
  const daily = pet.daily ?? {
    feedsToday: 0,
    petsToday: 0,
    playsToday: 0,
    grewToday: false,
    greetedToday: false,
  };
  const fedDone = daily.feedsToday > 0;
  const petDone = daily.petsToday > 0 || daily.greetedToday;
  const playDone = daily.playsToday > 0;
  const pill_ = (done: boolean, label: string) => {
    const el = document.createElement('span');
    el.className = `ritual-pill ${done ? 'done' : ''}`;
    el.textContent = `${done ? '✓' : '○'} ${label}`;
    return el;
  };
  pillsEl.replaceChildren(
    pill_(fedDone, t('ritual.feed', { n: daily.feedsToday })),
    pill_(petDone, t('ritual.pet')),
    pill_(playDone, t('ritual.play')),
  );
  const doneCats = Number(fedDone) + Number(petDone) + Number(playDone);
  document.getElementById('ritual-status')!.textContent = config.sandboxGrowth
    ? t('ritual.sandbox')
    : daily.grewToday
      ? t('ritual.grewToday')
      : t('ritual.needMore', { n: Math.max(1, 2 - doneCats) });

  document.getElementById('stat-lvl')!.textContent = `${pet.level} (${pet.xp}/${nextMoltXp})`;
  document.getElementById('stat-bugs')!.textContent = String(pet.bugsEaten);
  document.getElementById('stat-molts')!.textContent = t('stat.moltsAgeValue', {
    molts: pet.moltsCount,
    age: pet.ageDays,
  });
  document.getElementById('pet-count')!.textContent = String(config.pets.length);

  renderSpeciesScience(document.getElementById('science-card')!, pet.species);
  renderFamilyForest(document.getElementById('family-tree')!, buildFamilyForest(config.pets), pet.id);
  document.getElementById('album-count')!.textContent = String(albumCount);

  renderLifeStory(
    document.getElementById('trait-chips')!,
    document.getElementById('diary-list')!,
    pet.personality ?? null,
    pet.journal ?? [],
  );

  studio?.setPet(pet);

  const btnPet = document.getElementById('btn-pet')!;
  btnPet.className = interactiveMode === 'pet' ? 'active-toy' : 'primary';
  btnPet.textContent = interactiveMode === 'pet' ? t('btn.petStop') : t('btn.pet');

  const btnLaser = document.getElementById('btn-laser')!;
  btnLaser.className = interactiveMode === 'laser' ? 'active-toy' : '';
  btnLaser.textContent = interactiveMode === 'laser' ? t('btn.laserStop') : t('btn.laser');

  const btnBait = document.getElementById('btn-bait')!;
  btnBait.className = interactiveMode === 'bait' ? 'active-toy' : '';
  btnBait.textContent = interactiveMode === 'bait' ? t('btn.baitStop') : t('btn.bait');

  const btnZone = document.getElementById('btn-zone')!;
  btnZone.className = interactiveMode === 'zone' ? 'active-toy' : '';
  btnZone.textContent = interactiveMode === 'zone' ? t('btn.zoneStop') : t('btn.zone');

  const btnClearZone = document.getElementById('btn-clear-zone') as HTMLButtonElement;
  const pz = config.playZone;
  btnClearZone.disabled = !pz;
  btnClearZone.textContent = pz
    ? t('btn.clearZoneActive', {
        w: String(Math.round(pz.wNorm * 100)),
        h: String(Math.round(pz.hNorm * 100)),
      })
    : t('btn.clearZone');

  const canLayEgg =
    config.pets.length + (config.eggs?.length ?? 0) < MAX_SPIDERS &&
    !(config.eggs ?? []).some((e) => e.motherPetId === pet.id) &&
    (config.sandboxGrowth || ((pet.stage === 'adult' || pet.stage === 'matriarch') && affection >= 70));
  const btnLayEgg = document.getElementById('btn-lay-egg') as HTMLButtonElement;
  btnLayEgg.disabled = !canLayEgg;
  btnLayEgg.title = canLayEgg ? t('egg.layTitle') : t('egg.layDisabled');

  document.getElementById('ui-notice')!.textContent = uiNotice;
  renderAssistantState(assistantState, config.focusMinutes, config.breakMinutes);
  renderAiCard();
  renderEggs();

  document.getElementById('btn-hide-overlay')!.textContent = overlayHidden
    ? t('btn.showOverlay')
    : t('btn.hideOverlay');
  document.getElementById('btn-pause')!.textContent = config.paused ? t('btn.resume') : t('btn.pause');
  (document.getElementById('sel-language') as HTMLSelectElement).value = getLang();
  (document.getElementById('btn-del-pet') as HTMLButtonElement).disabled = config.pets.length <= 1;
  document.getElementById('pet-max')!.textContent = String(MAX_SPIDERS);
  (document.getElementById('btn-add-pet') as HTMLButtonElement).disabled =
    config.pets.length + (config.eggs?.length ?? 0) >= MAX_SPIDERS;

  // Roster tabs
  const tabsEl = document.getElementById('roster-tabs')!;
  tabsEl.innerHTML = '';
  for (const p of config.pets) {
    const btn = document.createElement('button');
    btn.className = `pet-chip ${p.id === pet.id ? 'selected' : ''}`;
    btn.textContent = `${p.name} (${t(`species.${p.species}.name`)})`;
    btn.onclick = () => {
      selectedPetId = p.id;
      render();
    };
    tabsEl.appendChild(btn);
  }

  // Pet fields
  const inpName = document.getElementById('inp-name') as HTMLInputElement;
  if (document.activeElement !== inpName) {
    inpName.value = pet.name;
  }
  (document.getElementById('sel-species') as HTMLSelectElement).value = pet.species;
  (document.getElementById('rng-scale') as HTMLInputElement).value = String(pet.scale);
  document.getElementById('lbl-scale')!.textContent = `${pet.scale.toFixed(2)}x`;

  const swatchesEl = document.getElementById('swatches')!;
  swatchesEl.innerHTML = '';
  // First the natural coat (the species' own colours), then the pastel coats.
  const naturalHex = SPIDER_SPECIES[pet.species].accentColorHex;
  const coats = [
    { hex: naturalHex, label: t('tint.natural'), natural: true },
    ...CUTE_TINTS.map((c) => ({ hex: c.hex, label: t(`tint.${c.key}`), natural: false })),
  ];
  for (const coat of coats) {
    const selected = coat.natural ? !isCuteTint(pet.tintHex) : pet.tintHex.toLowerCase() === coat.hex;
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = `swatch${coat.natural ? ' natural' : ''}${selected ? ' selected' : ''}`;
    sw.style.background = coat.hex;
    sw.title = coat.label;
    sw.setAttribute('aria-label', coat.label);
    sw.setAttribute('aria-pressed', String(selected));
    sw.onclick = () => {
      pet.tintHex = coat.hex;
      queueSave({ ...config! });
      render();
    };
    swatchesEl.appendChild(sw);
  }

  // Ecosystem sliders
  (document.getElementById('rng-aggr') as HTMLInputElement).value = String(config.aggression);
  document.getElementById('lbl-aggr')!.textContent = `${Math.round(config.aggression * 100)}%`;

  (document.getElementById('rng-web') as HTMLInputElement).value = String(config.webDensity);
  document.getElementById('lbl-web')!.textContent = `${Math.round(config.webDensity * 100)}%`;

  (document.getElementById('rng-bugs') as HTMLInputElement).value = String(config.insectSpawnRate);
  document.getElementById('lbl-bugs')!.textContent = `${config.insectSpawnRate.toFixed(1)}x`;

  (document.getElementById('rng-vol') as HTMLInputElement).value = String(config.audioVolume);
  document.getElementById('lbl-vol')!.textContent = config.audioMuted
    ? t('eco.muted')
    : `${Math.round(config.audioVolume * 100)}%`;

  renderToggles();
}

function renderEggs(): void {
  const el = document.getElementById('eggs-panel');
  if (!el || !config) return;
  const eggs = config.eggs ?? [];
  if (eggs.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'brand-sub';
    empty.style.margin = '0';
    empty.textContent = t('egg.none');
    el.replaceChildren(empty);
    return;
  }
  el.innerHTML = '';
  for (const egg of eggs) {
    const pct = Math.round(egg.incubation * 100);
    const ready = egg.incubation >= 0.999;
    const card = document.createElement('div');
    card.className = 'egg-card';
    // textContent only: the mother's name is user-provided.
    const info = document.createElement('div');
    info.className = 'egg-info';
    const title = document.createElement('strong');
    title.textContent = t('egg.title', { name: egg.motherName, gen: egg.generation });
    const sub = document.createElement('span');
    sub.textContent = t('egg.incubation', { pct, n: egg.warmChecksToday });
    info.append(title, sub);
    card.appendChild(info);
    const btn = document.createElement('button');
    if (ready) {
      btn.className = 'btn-hatch';
      btn.textContent = t('btn.hatch');
      btn.onclick = () => {
        void invoke('hatch_egg_sac_cmd', { eggId: egg.id, childName: null })
          .then(() => {
            uiNotice = t('notice.hatched');
            render();
          })
          .catch((e) => {
            uiNotice = translateError(e);
            render();
          });
      };
    } else {
      btn.className = 'btn-warm';
      btn.textContent = t('btn.warm');
      btn.onclick = () => {
        void invoke('warm_egg_sac_cmd', { eggId: egg.id })
          .then(() => {
            uiNotice = t('notice.warmed');
            render();
          })
          .catch((e) => {
            uiNotice = translateError(e);
            render();
          });
      };
    }
    card.appendChild(btn);
    el.appendChild(card);
  }
}

type ToggleKey =
  | 'sandboxGrowth'
  | 'windowClimbing'
  | 'windowPeeking'
  | 'webWeaving'
  | 'insectsEnabled'
  | 'vibrationReaction'
  | 'screenFlashReaction'
  | 'hideOnFullscreen'
  | 'multiMonitor'
  | 'focusMode'
  | 'speechBubbles'
  | 'quietHours'
  | 'assistantOverlay'
  | 'aiSaveHistory'
  | 'audioMuted'
  | 'autostart';

function renderToggles(): void {
  if (!config) return;
  const rows: Array<{ key: ToggleKey; badge?: MessageKey }> = [
    { key: 'sandboxGrowth', badge: 'badge.demo' },
    { key: 'windowClimbing' },
    { key: 'windowPeeking' },
    { key: 'webWeaving' },
    { key: 'insectsEnabled' },
    { key: 'vibrationReaction', badge: 'badge.noText' },
    { key: 'screenFlashReaction', badge: 'badge.ramOnly' },
    { key: 'hideOnFullscreen' },
    { key: 'multiMonitor' },
    { key: 'focusMode', badge: 'badge.noText' },
    { key: 'speechBubbles' },
    { key: 'quietHours' },
    { key: 'assistantOverlay' },
    { key: 'aiSaveHistory' },
    { key: 'audioMuted' },
    { key: 'autostart' },
  ];

  const listEl = document.getElementById('toggles-list')!;
  listEl.innerHTML = '';
  for (const r of rows) {
    const row = document.createElement('label');
    row.className = 'toggle-row';
    const checked = Boolean(config[r.key]);
    const text = document.createElement('div');
    text.className = 'toggle-text';
    const title = document.createElement('strong');
    title.textContent = t(`toggle.${r.key}.title`);
    if (r.badge) {
      const badge = document.createElement('span');
      badge.className = 'privacy-badge';
      badge.textContent = t(r.badge);
      title.appendChild(badge);
    }
    const desc = document.createElement('span');
    desc.textContent = t(`toggle.${r.key}.desc`);
    text.append(title, desc);
    const cb = document.createElement('input');
    cb.className = 'switch';
    cb.type = 'checkbox';
    cb.checked = checked;
    row.append(text, cb);
    cb.onchange = () => {
      (config as unknown as Record<string, unknown>)[r.key] = cb.checked;
      queueSave({ ...config! });
      render();
    };
    listEl.appendChild(row);
  }
}

function wireStaticEvents(): void {
  document.getElementById('btn-spawn-bug')!.onclick = () => {
    void invoke('dispatch_overlay_action', { action: 'spawn_bug', payload: '' });
  };
  document.getElementById('btn-weave')!.onclick = () => {
    void invoke('dispatch_overlay_action', { action: 'weave_web', payload: '' });
  };
  document.getElementById('btn-home')!.onclick = () => {
    void invoke('dispatch_overlay_action', { action: 'build_home', payload: selectedPetId });
  };
  document.getElementById('btn-clear-webs')!.onclick = () => {
    void invoke('dispatch_overlay_action', { action: 'clear_webs', payload: '' });
  };
  document.getElementById('btn-molt')!.onclick = () => {
    void invoke('dispatch_overlay_action', { action: 'trigger_molt', payload: selectedPetId });
  };
  document.getElementById('btn-pet')!.onclick = () => {
    const next: InteractiveMode = interactiveMode === 'pet' ? 'passive' : 'pet';
    void invoke('set_interactive_mode', { mode: next });
  };
  const photoBtn = document.getElementById('btn-photo') as HTMLButtonElement;
  photoBtn.onclick = async () => {
    ensureStudio();
    if (!studio || photoBusy) return; // double-click guard
    photoBusy = true;
    photoBtn.disabled = true;
    try {
      const png = await studio.capturePng();
      const info = await invoke<{ photoCount: number }>('save_album_photo', {
        petId: selectedPetId,
        png: Array.from(png),
      });
      albumCount = info.photoCount;
      uiNotice = t('notice.photoSaved');
    } catch (e) {
      uiNotice = t('notice.photoFailed', { error: translateError(e) });
    } finally {
      photoBusy = false;
      photoBtn.disabled = false;
      render();
    }
  };
  document.getElementById('btn-album')!.onclick = () => {
    void invoke('open_album_folder').catch((e) => {
      uiNotice = translateError(e);
      render();
    });
  };

  document.getElementById('btn-lay-egg')!.onclick = () => {
    // The mother chooses the spot herself (her web, her home nook), walks there and spins
    // the sac; the backend records it when she is done.
    void invoke('dispatch_overlay_action', { action: 'lay_egg', payload: selectedPetId })
      .then(() => {
        uiNotice = t('notice.eggLaying');
        render();
      })
      .catch((e: unknown) => {
        uiNotice = translateError(e);
        render();
      });
  };
  document.getElementById('btn-laser')!.onclick = () => {
    const next: InteractiveMode = interactiveMode === 'laser' ? 'passive' : 'laser';
    void invoke('set_interactive_mode', { mode: next });
  };
  document.getElementById('btn-bait')!.onclick = () => {
    const next: InteractiveMode = interactiveMode === 'bait' ? 'passive' : 'bait';
    void invoke('set_interactive_mode', { mode: next });
  };
  document.getElementById('btn-zone')!.onclick = () => {
    const next: InteractiveMode = interactiveMode === 'zone' ? 'passive' : 'zone';
    void invoke('set_interactive_mode', { mode: next });
  };
  document.getElementById('btn-clear-zone')!.onclick = () => {
    void invoke<AppConfig>('set_play_zone', { zone: null })
      .then((updated) => {
        config = updated;
        render();
      })
      .catch(() => {});
  };
  document.getElementById('btn-hide-overlay')!.onclick = async () => {
    overlayHidden = await invoke<boolean>('toggle_overlay_hidden');
    render();
  };
  document.getElementById('btn-pause')!.onclick = () => {
    if (!config) return;
    config.paused = !config.paused;
    queueSave({ ...config });
    render();
  };

  document.getElementById('btn-add-pet')!.onclick = () => {
    if (!config || config.pets.length + (config.eggs?.length ?? 0) >= MAX_SPIDERS) return;
    const speciesOrder: SpiderSpeciesId[] = ['jumping', 'wolf', 'black_widow'];
    const sp = speciesOrder[config.pets.length % speciesOrder.length];
    const id = `pet-${Date.now()}`;
    const names = ['Regius', 'Hogna', 'Vesper', 'Kobra', 'Nyx', 'Tarant'];
    const today = todayYmdLocal();
    config.pets.push({
      id,
      name: names[config.pets.length % names.length],
      species: sp,
      scale: 0.72,
      tintHex: SPIDER_SPECIES[sp].accentColorHex,
      xp: 0,
      level: 1,
      bugsEaten: 0,
      moltsCount: 0,
      stage: 'spiderling',
      mood: 'curious',
      hunger: 78,
      affection: 45,
      trust: 30,
      energy: 90,
      generation: 1,
      parentName: null,
      ageDays: 1,
      careStreakDays: 1,
      lastActiveDate: today,
      daily: {
        dateYmd: today,
        feedsToday: 0,
        petsToday: 0,
        playsToday: 0,
        grewToday: false,
        greetedToday: false,
      },
      personality: null,
      journal: [],
    });
    selectedPetId = id;
    queueSave({ ...config });
    render();
  };

  document.getElementById('btn-del-pet')!.onclick = () => {
    if (!config || config.pets.length <= 1) return;
    config.pets = config.pets.filter((p) => p.id !== selectedPetId);
    selectedPetId = config.pets[0].id;
    queueSave({ ...config });
    render();
  };

  document.getElementById('inp-name')!.addEventListener('input', (e) => {
    if (!config) return;
    const pet = getSelectedPet();
    pet.name = (e.target as HTMLInputElement).value;
    queueSave({ ...config });
  });

  document.getElementById('sel-species')!.addEventListener('change', (e) => {
    if (!config) return;
    const pet = getSelectedPet();
    const sp = (e.target as HTMLSelectElement).value as SpiderSpeciesId;
    pet.species = sp;
    // A pastel coat stays with the spider; the natural look follows the new species.
    if (!isCuteTint(pet.tintHex)) pet.tintHex = SPIDER_SPECIES[sp].accentColorHex;
    queueSave({ ...config });
    render();
  });

  document.getElementById('rng-scale')!.addEventListener('input', (e) => {
    if (!config) return;
    const pet = getSelectedPet();
    pet.scale = parseFloat((e.target as HTMLInputElement).value);
    document.getElementById('lbl-scale')!.textContent = `${pet.scale.toFixed(2)}x`;
    studio?.setPet(pet);
    queueSave({ ...config });
  });

  const themeSelect = document.getElementById('sel-theme') as HTMLSelectElement;
  themeSelect.value = document.documentElement.dataset.theme ?? 'dark';
  themeSelect.addEventListener('change', () => {
    if (!isTheme(themeSelect.value)) return;
    applyTheme(themeSelect.value, window.localStorage, true);
    studio?.refreshPalette();
  });

  document.getElementById('sel-language')!.addEventListener('change', (e) => {
    if (!config) return;
    const value = (e.target as HTMLSelectElement).value;
    if (!isLang(value)) return;
    config.language = value;
    setLang(value);
    queueSave({ ...config });
    render();
  });

  document.getElementById('rng-aggr')!.addEventListener('input', (e) => {
    if (!config) return;
    config.aggression = parseFloat((e.target as HTMLInputElement).value);
    document.getElementById('lbl-aggr')!.textContent = `${Math.round(config.aggression * 100)}%`;
    queueSave({ ...config });
  });

  document.getElementById('rng-web')!.addEventListener('input', (e) => {
    if (!config) return;
    config.webDensity = parseFloat((e.target as HTMLInputElement).value);
    document.getElementById('lbl-web')!.textContent = `${Math.round(config.webDensity * 100)}%`;
    queueSave({ ...config });
  });

  document.getElementById('rng-bugs')!.addEventListener('input', (e) => {
    if (!config) return;
    config.insectSpawnRate = parseFloat((e.target as HTMLInputElement).value);
    document.getElementById('lbl-bugs')!.textContent = `${config.insectSpawnRate.toFixed(1)}x`;
    queueSave({ ...config });
  });

  document.getElementById('rng-vol')!.addEventListener('input', (e) => {
    if (!config) return;
    config.audioVolume = parseFloat((e.target as HTMLInputElement).value);
    document.getElementById('lbl-vol')!.textContent = config.audioMuted
      ? t('eco.muted')
      : `${Math.round(config.audioVolume * 100)}%`;
    queueSave({ ...config });
  });
}

async function boot(): Promise<void> {
  config = await invoke<AppConfig>('get_config');
  setLang(config.language);
  albumCount = (await invoke<{ photoCount: number }>('album_info')).photoCount;
  interactiveMode = await invoke<InteractiveMode>('get_interactive_mode');
  overlayHidden = await invoke<boolean>('is_overlay_hidden');
  render();

  await listen<AppConfig>('config-updated', (ev) => {
    config = ev.payload;
    setLang(config.language);
    render();
  });

  await listen<AssistantSnapshot>('assistant-state', (ev) => {
    assistantState = ev.payload;
    renderAssistantState(assistantState, config?.focusMinutes, config?.breakMinutes);
  });

  await listen<string>('assistant-error', () => {
    uiNotice = t('assist.full');
    render();
  });

  await listen<InteractiveMode>('interactive-mode', (ev) => {
    interactiveMode = ev.payload;
    render();
  });
}

void boot();
