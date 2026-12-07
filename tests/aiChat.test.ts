import { describe, expect, it } from 'vitest';
import { MAX_SENT_TURNS, isValidModel, turnsToSend, type ChatTurn } from '../src/control/aiChatPanel';
import { en } from '../src/shared/locales/en';
import { ru } from '../src/shared/locales/ru';
import { uz } from '../src/shared/locales/uz';

function convo(n: number): ChatTurn[] {
  return Array.from({ length: n }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    text: `m${i}`,
  }));
}

describe('AI chat turns sent to the backend', () => {
  it('sends a short conversation as is', () => {
    expect(turnsToSend(convo(3))).toEqual(convo(3));
  });

  it('keeps only the latest turns and always starts with the user', () => {
    const sent = turnsToSend(convo(41));
    expect(sent.length).toBeLessThanOrEqual(MAX_SENT_TURNS);
    expect(sent[0].role).toBe('user');
    expect(sent[sent.length - 1].text).toBe('m40');
  });

  it('sends nothing for an empty history', () => {
    expect(turnsToSend([])).toEqual([]);
  });
});

describe('model override field', () => {
  it('accepts plain model ids and empty (provider default)', () => {
    expect(isValidModel('')).toBe(true);
    expect(isValidModel('gemini-3.8-flash')).toBe(true);
    expect(isValidModel('my_model.v2')).toBe(true);
  });

  it('rejects ids that could change the request path', () => {
    expect(isValidModel('x:streamGenerateContent')).toBe(false);
    expect(isValidModel('../files')).toBe(false);
    expect(isValidModel('.hidden')).toBe(false);
    expect(isValidModel('a b')).toBe(false);
    expect(isValidModel('m'.repeat(65))).toBe(false);
  });
});

describe('AI error codes are translated', () => {
  const codes = [
    'err.ai_no_key',
    'err.ai_bad_key',
    'err.ai_rate_limited',
    'err.ai_unavailable',
    'err.ai_network',
    'err.ai_bad_request',
    'err.ai_refused',
    'err.ai_empty',
    'err.ai_busy',
    'err.ai_key_invalid',
    'err.ai_key_store',
    'err.ai_unsupported',
    'err.ai_quota',
    'err.ai_cut_off',
    'err.ai_local_offline',
  ] as const;
  it.each(codes)('%s has uz/en/ru text', (code) => {
    for (const dict of [uz, en, ru]) expect(dict[code].length).toBeGreaterThan(5);
  });
});
