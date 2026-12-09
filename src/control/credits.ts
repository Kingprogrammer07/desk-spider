import { invoke } from '@tauri-apps/api/core';
import { logWarn } from '../shared/log';

export const CREATOR_URL = 'https://t.me/java_strong';

/** Opens a validated HTTPS URL in the host default browser instead of navigating the WebView. */
export function createExternalLink(url: string, label = url): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = url;
  a.textContent = label;
  a.className = 'creator-link';
  a.onclick = (e) => {
    e.preventDefault();
    void invoke('open_source_link', { url }).catch((err: unknown) =>
      logWarn('open_source_link_failed', { error: String(err) }),
    );
  };
  return a;
}

/** Renders the clickable creator attribution inside Terrarium containers. */
export function renderCreatorLine(container: HTMLElement): void {
  const line = document.createElement('p');
  line.className = 'creator-line';
  line.append('Created by ', createExternalLink(CREATOR_URL));
  container.replaceChildren(line);
}

/**
 * In-app attribution required by the CC BY / CC BY-SA model licences (see CREDITS.md).
 * Keep in sync with CREDITS.md whenever a model is added or replaced.
 */
export interface ModelCredit {
  model: string;
  author: string;
  license: string;
}

export const MODEL_CREDITS: readonly ModelCredit[] = [
  { model: 'Jumping Spider (Habronattus coecatus)', author: 'Living Library 3D', license: 'CC BY-NC' },
  { model: 'Wolf Spider (Rabidosa rabida)', author: 'Dreaming In Alternation 27', license: 'CC BY 4.0' },
  { model: 'Black Widow (Latrodectus mactans)', author: 'wokjow (BlendSwap)', license: 'CC0' },
  { model: 'Housefly (Musca domestica)', author: 'Schmoldt5000', license: 'CC BY 4.0' },
  { model: 'Giant Peacock Moth (Saturnia pyri)', author: 'eb78 / Muséum de Toulouse', license: 'CC BY-SA 4.0' },
  { model: 'Firefly', author: '1catalogue', license: 'CC BY 4.0' },
  { model: 'Mosquito (procedural)', author: 'Desk Spider Pet Authors', license: 'CC0 (First-party)' },
];

export function renderCredits(container: HTMLElement): void {
  const creatorWrap = document.createElement('div');
  creatorWrap.className = 'creator-credit-bar';
  renderCreatorLine(creatorWrap);

  const ul = document.createElement('ul');
  ul.className = 'credits-list';
  for (const c of MODEL_CREDITS) {
    const li = document.createElement('li');
    li.textContent = `${c.model} — ${c.author} (${c.license})`;
    ul.appendChild(li);
  }
  container.replaceChildren(creatorWrap, ul);
}
