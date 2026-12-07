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
  const ul = document.createElement('ul');
  ul.className = 'credits-list';
  for (const c of MODEL_CREDITS) {
    const li = document.createElement('li');
    li.textContent = `${c.model} — ${c.author} (${c.license})`;
    ul.appendChild(li);
  }
  container.replaceChildren(ul);
}
