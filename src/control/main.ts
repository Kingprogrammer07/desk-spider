import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { SPIDER_SPECIES, getSpeciesSpec } from '../shared/species';
import type {
  AppConfig,
  InteractiveMode,
  LifeStage,
  PetMood,
  PetProfile,
  SpiderSpeciesId,
} from '../shared/types';
import { TRUST_TIER_LABELS, trustTier } from '../shared/trust';
import { renderLifeStory } from './lifeStory';
import { buildFamilyForest, renderFamilyForest } from './familyTree';
import { renderCredits } from './credits';
import { MAX_SPIDERS } from '../shared/limits';
import { renderFact, renderSpeciesScience } from './sciencePanel';
import { PreviewStudio } from './preview3d';

const appEl = document.getElementById('app')!;

let config: AppConfig | null = null;
let selectedPetId = '';
let interactiveMode: InteractiveMode = 'passive';
let overlayHidden = false;
let studio: PreviewStudio | null = null;
let saveTimer: number | null = null;
let uiNotice = '';
let albumCount = 0;
let photoBusy = false;

const SWATCHES = ['#d97706', '#10b981', '#dc2626', '#cbd5e1', '#b45309'];

const STAGE_LABELS: Record<LifeStage, string> = {
  spiderling: 'Chaqaloq (Spiderling)',
  juvenile: 'O‘smir (Juvenile)',
  adult: 'Voyaga yetgan (Adult)',
  matriarch: 'Ustoz (Matriarch)',
};

const MOOD_LABELS: Record<PetMood, string> = {
  ecstatic: 'Juda Baxtli',
  happy: 'Mamnun',
  curious: 'Qiziquvchan',
  hungry: 'Och qolgan',
  lonely: 'Sog‘ingan',
  sleepy: 'Uyqusiragan',
};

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

function render(): void {
  if (!config) return;
  const pet = getSelectedPet();
  const spec = getSpeciesSpec(pet.species);
  const nextMoltXp = pet.level * 5;

  if (!appEl.querySelector('.layout')) {
    appEl.innerHTML = `
      <div class="layout">
        <div class="col-left">
          <div class="card header-bar">
            <div>
              <h1 class="brand-title">Desk Spider Pet</h1>
              <p class="brand-sub">3D Protsedural Terrarium</p>
            </div>
            <span id="status-pill" class="status-pill">Faol</span>
          </div>

          <div class="card preview-card">
            <div id="preview-stage" class="preview-stage">
              <span class="preview-hint">Aylantirish uchun torting</span>
            </div>
            <div class="pet-meta-row">
              <h2 id="preview-name"></h2>
              <span id="preview-sci" class="sci-name"></span>
            </div>
            <div class="photo-row">
              <button id="btn-photo" type="button">Surat olish</button>
              <button id="btn-album" type="button">Albom (<span id="album-count">0</span>)</button>
            </div>
            <div class="stage-strip">
              <span id="badge-stage" class="badge-chip"></span>
              <span id="badge-mood" class="badge-chip mood"></span>
              <span id="badge-streak" class="badge-chip streak"></span>
              <span id="badge-trust" class="badge-chip trust" title="Ishonch bosqichi"></span>
            </div>
            <p id="preview-desc" class="brand-sub"></p>

            <div class="meters-box">
              <div class="meter-row">
                <span>To‘qlik</span>
                <div class="meter-track"><div id="fill-hunger" class="meter-fill hunger"></div></div>
                <span id="val-hunger"></span>
              </div>
              <div class="meter-row">
                <span>Mehr</span>
                <div class="meter-track"><div id="fill-affection" class="meter-fill affection"></div></div>
                <span id="val-affection"></span>
              </div>
              <div class="meter-row">
                <span>Ishonch</span>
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
                <span class="stat-lbl">Daraja</span>
              </div>
              <div class="stat-box">
                <span id="stat-bugs" class="stat-val"></span>
                <span class="stat-lbl">Hasharot</span>
              </div>
              <div class="stat-box">
                <span id="stat-molts" class="stat-val"></span>
                <span class="stat-lbl">Po‘st / Yosh</span>
              </div>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">Tezkor Boshqaruv</h3>
            <div class="actions-grid">
              <button id="btn-pet" class="primary">Erkalash (Silash)</button>
              <button id="btn-spawn-bug">Hasharot Tashlash</button>
              <button id="btn-laser">Lazer O‘yinchoq</button>
              <button id="btn-bait">Qo‘lda Oziqlantirish</button>
              <button id="btn-lay-egg">Tuxum Qo‘yish</button>
              <button id="btn-weave">To‘r To‘qish</button>
              <button id="btn-molt">Po‘st Tashlash</button>
              <button id="btn-clear-webs">To‘rlarni Tozalash</button>
              <button id="btn-hide-overlay">Overlayni Yashirish</button>
              <button id="btn-pause">Pauza</button>
            </div>
            <p id="ui-notice" class="brand-sub" style="margin-top:8px;min-height:16px;color:#fbbf24;"></p>
          </div>
        </div>

        <div class="col-right">
          <div class="card">
            <div class="header-bar" style="margin-bottom: 10px;">
              <h3 class="section-title" style="margin: 0;">O‘rgimchaklar (<span id="pet-count">1</span>/<span id="pet-max"></span>)</h3>
              <div style="display:flex;gap:6px;">
                <button id="btn-add-pet">+ Yangi</button>
                <button id="btn-del-pet" class="danger">O‘chirish</button>
              </div>
            </div>
            <div id="roster-tabs" class="roster-tabs"></div>

            <div class="field-grid">
              <div class="field">
                <label>Ism</label>
                <input id="inp-name" type="text" maxlength="20" />
              </div>
              <div class="field">
                <label>Tur</label>
                <select id="sel-species">
                  <option value="jumping">Jumping Spider (Habronattus)</option>
                  <option value="wolf">Wolf Spider (Rabidosa)</option>
                  <option value="black_widow">Black Widow (Latrodectus)</option>
                </select>
              </div>
              <div class="field">
                <label>O‘lcham <span id="lbl-scale">1.0x</span></label>
                <input id="rng-scale" type="range" min="0.6" max="2.0" step="0.05" />
              </div>
              <div class="field">
                <label>Aksent rangi</label>
                <div id="swatches" class="swatches"></div>
              </div>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">Xarakter va Kundalik</h3>
            <div id="trait-chips" class="stage-strip"></div>
            <ul id="diary-list" class="diary-list"></ul>
          </div>

          <div class="card">
            <h3 class="section-title">Ilmiy Ma’lumotnoma</h3>
            <div id="science-card"></div>
            <div class="fact-box">
              <div class="fact-head">
                <span class="fact-label">Bilasizmi?</span>
                <button id="btn-next-fact" type="button">Keyingi fakt</button>
              </div>
              <p id="fact-text"></p>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">Oila Daraxti</h3>
            <div id="family-tree"></div>
          </div>

          <div class="card">
            <h3 class="section-title">Tuxum Xaltalari va Nasl</h3>
            <div id="eggs-panel"></div>
          </div>

          <div class="card">
            <h3 class="section-title">Ekosistema va Audio</h3>
            <div class="field-grid">
              <div class="field">
                <label>Faollik / Ta’qib <span id="lbl-aggr"></span></label>
                <input id="rng-aggr" type="range" min="0" max="1" step="0.05" />
              </div>
              <div class="field">
                <label>To‘r zichligi <span id="lbl-web"></span></label>
                <input id="rng-web" type="range" min="0" max="1" step="0.05" />
              </div>
              <div class="field">
                <label>Hasharotlar tezligi <span id="lbl-bugs"></span></label>
                <input id="rng-bugs" type="range" min="0.2" max="2.5" step="0.1" />
              </div>
              <div class="field">
                <label>ASMR ovoz <span id="lbl-vol"></span></label>
                <input id="rng-vol" type="range" min="0" max="1" step="0.05" />
              </div>
            </div>
          </div>

          <div class="card">
            <h3 class="section-title">Windows Integratsiya & Maxfiylik</h3>
            <div class="toggle-list" id="toggles-list"></div>
          </div>

          <div class="card">
            <h3 class="section-title">3D Model Mualliflari</h3>
            <div id="credits"></div>
          </div>

          <div class="hotkey-bar">
            <span><span class="kbd">Ctrl+Alt+O</span> Terrarium</span>
            <span><span class="kbd">Ctrl+Alt+P</span> Erkalash</span>
            <span><span class="kbd">Ctrl+Alt+C</span> Chaqirish</span>
            <span><span class="kbd">Ctrl+Alt+L</span> Lazer</span>
            <span><span class="kbd">Ctrl+Alt+F</span> Hasharot</span>
            <span><span class="kbd">Ctrl+Alt+S</span> Yashir</span>
            <span><span class="kbd">Esc</span> Oddiy rejim</span>
          </div>
        </div>
      </div>
    `;

    studio = new PreviewStudio(document.getElementById('preview-stage')!);
    wireStaticEvents();
    renderCredits(document.getElementById('credits')!);
    const factEl = document.getElementById('fact-text')!;
    let factIdx = Math.floor(Math.random() * 1000);
    renderFact(factEl, factIdx);
    document.getElementById('btn-next-fact')!.onclick = () => renderFact(factEl, ++factIdx);
  }

  // Update dynamic values
  const pill = document.getElementById('status-pill')!;
  pill.textContent = overlayHidden
    ? 'Yashirilgan'
    : config.paused
      ? 'Pauzada'
      : 'Ishlamoqda';
  pill.className = `status-pill ${config.paused || overlayHidden ? 'paused' : ''}`;

  document.getElementById('preview-name')!.textContent = `${pet.name} — ${spec.displayName}`;
  document.getElementById('preview-sci')!.textContent = spec.scientificName;
  document.getElementById('preview-desc')!.textContent = spec.summary;

  document.getElementById('badge-stage')!.textContent =
    `${STAGE_LABELS[pet.stage] ?? pet.stage} · Nasl #${pet.generation}`;
  document.getElementById('badge-mood')!.textContent = MOOD_LABELS[pet.mood] ?? pet.mood;
  document.getElementById('badge-streak')!.textContent = `${pet.careStreakDays} kun seriya`;

  const hunger = Math.round(pet.hunger ?? 75);
  const affection = Math.round(pet.affection ?? 40);
  const trust = Math.round(pet.trust ?? 28);
  (document.getElementById('fill-hunger') as HTMLElement).style.width = `${hunger}%`;
  (document.getElementById('fill-affection') as HTMLElement).style.width = `${affection}%`;
  (document.getElementById('fill-trust') as HTMLElement).style.width = `${trust}%`;
  document.getElementById('val-hunger')!.textContent = `${hunger}%`;
  document.getElementById('val-affection')!.textContent = `${affection}%`;
  document.getElementById('val-trust')!.textContent = `${trust}%`;
  document.getElementById('badge-trust')!.textContent = TRUST_TIER_LABELS[trustTier(trust)];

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
  pillsEl.innerHTML = `
    <span class="ritual-pill ${fedDone ? 'done' : ''}">${fedDone ? '✓' : '○'} Oziq (${daily.feedsToday}/2)</span>
    <span class="ritual-pill ${petDone ? 'done' : ''}">${petDone ? '✓' : '○'} Erkalash</span>
    <span class="ritual-pill ${playDone ? 'done' : ''}">${playDone ? '✓' : '○'} Lazer / O‘yin</span>
  `;
  const doneCats = Number(fedDone) + Number(petDone) + Number(playDone);
  document.getElementById('ritual-status')!.textContent = config.sandboxGrowth
    ? 'Tezkor (Sandbox) rejim — cheklovsiz o‘sish faol'
    : daily.grewToday
      ? 'Bugungi kunlik o‘sish olindi! Ertaga keyingi bosqichga o‘tadi.'
      : `Kunlik o‘sish uchun yana ${Math.max(1, 2 - doneCats)} ta parvarish bajaring.`;

  document.getElementById('stat-lvl')!.textContent = `${pet.level} (${pet.xp}/${nextMoltXp})`;
  document.getElementById('stat-bugs')!.textContent = String(pet.bugsEaten);
  document.getElementById('stat-molts')!.textContent = `${pet.moltsCount} / ${pet.ageDays}k`;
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
  btnPet.textContent = interactiveMode === 'pet' ? 'Erkalashni To‘xtatish' : 'Erkalash (Silash)';

  const btnLaser = document.getElementById('btn-laser')!;
  btnLaser.className = interactiveMode === 'laser' ? 'active-toy' : '';
  btnLaser.textContent = interactiveMode === 'laser' ? 'Lazerni O‘chirish' : 'Lazer O‘yinchoq';

  const btnBait = document.getElementById('btn-bait')!;
  btnBait.className = interactiveMode === 'bait' ? 'active-toy' : '';
  btnBait.textContent = interactiveMode === 'bait' ? 'Ozuqani To‘xtatish' : 'Qo‘lda Oziqlantirish';

  const canLayEgg =
    config.pets.length + (config.eggs?.length ?? 0) < 6 &&
    (config.sandboxGrowth || ((pet.stage === 'adult' || pet.stage === 'matriarch') && affection >= 70));
  const btnLayEgg = document.getElementById('btn-lay-egg') as HTMLButtonElement;
  btnLayEgg.disabled = !canLayEgg;
  btnLayEgg.title = canLayEgg
    ? 'Tuxum xaltasi to‘qish'
    : 'Voyaga yetgan (Adult, 6-daraja) va Mehr >= 70% bo‘lishi kerak';

  document.getElementById('ui-notice')!.textContent = uiNotice;
  renderEggs();

  document.getElementById('btn-hide-overlay')!.textContent = overlayHidden
    ? 'Overlayni Ko‘rsatish'
    : 'Overlayni Yashirish';
  document.getElementById('btn-pause')!.textContent = config.paused ? 'Davom Ettirish' : 'Pauza';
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
    btn.textContent = `${p.name} (${SPIDER_SPECIES[p.species].displayName.split(' ')[0]})`;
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
  for (const hex of SWATCHES) {
    const sw = document.createElement('button');
    sw.className = `swatch ${pet.tintHex.toLowerCase() === hex ? 'selected' : ''}`;
    sw.style.background = hex;
    sw.onclick = () => {
      pet.tintHex = hex;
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
    ? 'O‘chirilgan'
    : `${Math.round(config.audioVolume * 100)}%`;

  renderToggles();
}

function renderEggs(): void {
  const el = document.getElementById('eggs-panel');
  if (!el || !config) return;
  const eggs = config.eggs ?? [];
  if (eggs.length === 0) {
    el.innerHTML = `<p class="brand-sub" style="margin:0;">Hozircha tuxum xaltasi yo‘q. O‘rgimchak <strong>Voyaga yetgan (6-daraja)</strong> bo‘lib, <strong>Mehr 70%+</strong> ga yetganda tuxum qo‘ya oladi.</p>`;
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
    title.textContent = `${egg.motherName} tuxumi · Nasl #${egg.generation}`;
    const sub = document.createElement('span');
    sub.textContent = `Inkubatsiya: ${pct}% (${egg.warmChecksToday}/2 bugun isitildi)`;
    info.append(title, sub);
    card.appendChild(info);
    const btn = document.createElement('button');
    if (ready) {
      btn.className = 'btn-hatch';
      btn.textContent = 'Tuxumdan Chiqarish!';
      btn.onclick = () => {
        void invoke('hatch_egg_sac_cmd', { eggId: egg.id, childName: null })
          .then(() => {
            uiNotice = 'Yangi chaqaloq o‘rgimchak tuxumdan chiqdi!';
            render();
          })
          .catch((e) => {
            uiNotice = String(e);
            render();
          });
      };
    } else {
      btn.className = 'btn-warm';
      btn.textContent = 'Isitish';
      btn.onclick = () => {
        void invoke('warm_egg_sac_cmd', { eggId: egg.id })
          .then(() => {
            uiNotice = 'Tuxum xaltasi iliq parvarish qilindi.';
            render();
          })
          .catch((e) => {
            uiNotice = String(e);
            render();
          });
      };
    }
    card.appendChild(btn);
    el.appendChild(card);
  }
}

function renderToggles(): void {
  if (!config) return;
  const rows: Array<{
    key: keyof AppConfig;
    title: string;
    desc: string;
    badge?: string;
  }> = [
    {
      key: 'sandboxGrowth',
      title: 'Tezkor o‘sish rejimi (Sandbox)',
      desc: 'Kunlik cheklovni o‘chiradi — har oziqlantirishda darhol o‘sadi va tuxum tez ochadi',
      badge: 'Test / Demo',
    },
    {
      key: 'windowClimbing',
      title: 'Ochiq oynalar chekkasida yurish',
      desc: 'Oynalarning sarlavha va yon qirralariga tirmashib chiqadi',
    },
    {
      key: 'windowPeeking',
      title: 'Oyna orqasiga yashirinish',
      desc: 'Oynalar orqasiga kirib chetidan mo‘ralaydi',
    },
    {
      key: 'webWeaving',
      title: 'Elastik Verlet to‘r to‘qish',
      desc: 'Burchaklar va oynalar orasida tebranuvchi ipak to‘r quradi',
    },
    {
      key: 'insectsEnabled',
      title: 'Tabiiy hasharotlar ekosistemasi',
      desc: 'Pashsha, chivin, kapalak va yaltiroq qo‘ng‘izlarni ovlab o‘sadi',
    },
    {
      key: 'vibrationReaction',
      title: 'Klaviatura / sichqoncha tebranishi',
      desc: 'Bosish impulsiga to‘r va o‘rgimchaklar reaksiya bildiradi',
      badge: 'Matn yozilmaydi',
    },
    {
      key: 'screenFlashReaction',
      title: 'Ekran yorqinligi o‘zgarishiga reaksiya',
      desc: 'To‘satdan ochilgan oyna yoki chaqnashga qaraydi',
      badge: 'Faqat RAMda',
    },
    {
      key: 'hideOnFullscreen',
      title: 'To‘liq ekranda avtomatik yashirinish',
      desc: 'O‘yinlar, video va taqdimotlarda ko‘rinmay turadi',
    },
    {
      key: 'multiMonitor',
      title: 'Ko‘p monitor bo‘ylab yurish',
      desc: 'Barcha ulangan ekranlarni yagona hudud sifatida ishlatadi',
    },
    {
      key: 'focusMode',
      title: 'Fokus rejimi',
      desc: 'Faol yozayotganingizda chetga chiqib, tinch o‘tiradi',
      badge: 'Matn yozilmaydi',
    },
    {
      key: 'audioMuted',
      title: 'Mikro-ASMR tovushlarni o‘chirish (Mute)',
      desc: 'Qadam va to‘r tebranish tovushlarini butunlay o‘chiradi',
    },
    {
      key: 'autostart',
      title: 'Windows bilan birga ishga tushirish',
      desc: 'Tizim yoqilganda avtomatik trayda ochiladi',
    },
  ];

  const listEl = document.getElementById('toggles-list')!;
  listEl.innerHTML = '';
  for (const r of rows) {
    const row = document.createElement('label');
    row.className = 'toggle-row';
    const checked = Boolean(config[r.key]);
    row.innerHTML = `
      <div class="toggle-text">
        <strong>${r.title}${r.badge ? `<span class="privacy-badge">${r.badge}</span>` : ''}</strong>
        <span>${r.desc}</span>
      </div>
      <input class="switch" type="checkbox" ${checked ? 'checked' : ''} />
    `;
    const cb = row.querySelector('input')!;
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
      uiNotice = 'Surat albomga saqlandi.';
    } catch (e) {
      uiNotice = `Suratni saqlab bo‘lmadi: ${String(e)}`;
    } finally {
      photoBusy = false;
      photoBtn.disabled = false;
      render();
    }
  };
  document.getElementById('btn-album')!.onclick = () => {
    void invoke('open_album_folder').catch((e) => {
      uiNotice = String(e);
      render();
    });
  };

  document.getElementById('btn-lay-egg')!.onclick = () => {
    void invoke('lay_egg_sac_cmd', {
      petId: selectedPetId,
      xNorm: 0.2 + Math.random() * 0.6,
      yNorm: 0.25 + Math.random() * 0.5,
    })
      .then(() => {
        uiNotice = 'Tuxum xaltasi qo‘yildi! Onasi uni qo‘riqlamoqda.';
        void invoke('dispatch_overlay_action', { action: 'lay_egg', payload: selectedPetId });
        render();
      })
      .catch((e) => {
        uiNotice = String(e);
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
    pet.tintHex = SPIDER_SPECIES[sp].accentColorHex;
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
      ? 'O‘chirilgan'
      : `${Math.round(config.audioVolume * 100)}%`;
    queueSave({ ...config });
  });
}

async function boot(): Promise<void> {
  config = await invoke<AppConfig>('get_config');
  albumCount = (await invoke<{ photoCount: number }>('album_info')).photoCount;
  interactiveMode = await invoke<InteractiveMode>('get_interactive_mode');
  overlayHidden = await invoke<boolean>('is_overlay_hidden');
  render();

  await listen<AppConfig>('config-updated', (ev) => {
    config = ev.payload;
    render();
  });

  await listen<InteractiveMode>('interactive-mode', (ev) => {
    interactiveMode = ev.payload;
    render();
  });
}

void boot();
