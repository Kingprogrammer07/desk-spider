import { invoke } from '@tauri-apps/api/core';
import { SPIDER_SCIENCE, allFacts } from '../shared/science';
import { logWarn } from '../shared/log';
import { getLang, t } from '../shared/i18n';
import type { SpiderSpeciesId } from '../shared/types';

function row(label: string, value: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'science-row';
  const k = document.createElement('span');
  k.className = 'science-key';
  k.textContent = label;
  const v = document.createElement('span');
  v.textContent = value;
  el.append(k, v);
  return el;
}

/** Field-guide card for the selected spider's species, with clickable sources. */
export function renderSpeciesScience(container: HTMLElement, species: SpiderSpeciesId): void {
  const s = SPIDER_SCIENCE[species];
  const lang = getLang();
  const title = document.createElement('p');
  title.className = 'science-title';
  const common = document.createElement('strong');
  common.textContent = s.commonName[lang];
  const latin = document.createElement('em');
  latin.textContent = ` ${s.scientificName}`;
  title.append(common, latin);

  const rows = [
    row(t('sci.family'), s.family[lang]),
    row(t('sci.size'), s.size[lang]),
    row(t('sci.range'), s.range[lang]),
    row(t('sci.hunting'), s.hunting[lang]),
    row(t('sci.silk'), s.silk[lang]),
    row(t('sci.venom'), s.venom[lang]),
    ...(s.lifespan ? [row(t('sci.lifespan'), s.lifespan[lang])] : []),
  ];

  const facts = document.createElement('ul');
  facts.className = 'science-facts';
  for (const f of s.facts[lang]) {
    const li = document.createElement('li');
    li.textContent = f;
    facts.appendChild(li);
  }

  const sources = document.createElement('p');
  sources.className = 'science-sources';
  sources.append(`${t('sci.sources')} `);
  s.sources.forEach((src, i) => {
    const a = document.createElement('a');
    a.href = src.url;
    a.textContent = src.title;
    // The WebView does not open new windows: hand the link to the default browser.
    a.onclick = (e) => {
      e.preventDefault();
      void invoke('open_source_link', { url: src.url }).catch((err: unknown) =>
        logWarn('open_source_link_failed', { error: String(err) }),
      );
    };
    sources.append(a);
    if (i < s.sources.length - 1) sources.append(' · ');
  });

  container.replaceChildren(title, ...rows, facts, sources);
}

/** Shows fact number `index` (wrapping) from every animal in the app. */
export function renderFact(el: HTMLElement, index: number): void {
  const facts = allFacts(getLang());
  if (facts.length === 0) {
    el.textContent = '';
    return;
  }
  const f = facts[((index % facts.length) + facts.length) % facts.length];
  el.textContent = `${f.about}: ${f.text}`;
}
