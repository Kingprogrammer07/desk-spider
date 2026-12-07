import { afterEach, describe, expect, it } from 'vitest';
import { bubbleText } from '../src/overlay/bubbleText';
import { setLang } from '../src/shared/i18n';
import type { PetProfile } from '../src/shared/types';

const pet = (over: Partial<PetProfile> = {}) =>
  ({ id: 'p', name: 'Vesper', species: 'black_widow', level: 4, trust: 45, ...over }) as PetProfile;

describe('bubble lines', () => {
  afterEach(() => setLang('uz'));

  it('tell the user what changed and what they can do now', () => {
    expect(bubbleText('trust_up', pet({ trust: 45 }))).toContain('Ctrl+Alt+C');
    expect(bubbleText('trust_up', pet({ trust: 85 }))).toContain('Cursor');
    expect(bubbleText('hungry', pet())).toContain('Ctrl+Alt+F');
    expect(bubbleText('level_up', pet({ level: 5 }))).toContain('5-darajaman');
  });

  it('name the prey that was eaten and talk about the speaker’s own species', () => {
    expect(bubbleText('yum', pet(), { preyKind: 'firefly' })).toBe('Mazali yaltiroq qo‘ng‘iz edi! Rahmat.');
    setLang('en');
    expect(bubbleText('yum', pet(), { preyKind: 'fruit_fly' })).toBe('That house fly was tasty! Thanks.');
    expect(bubbleText('fact', pet({ species: 'wolf' }))).toMatch(/^Did you know this about the wolf spider\? /);
  });
});
