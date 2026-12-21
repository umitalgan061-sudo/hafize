// @ts-nocheck
import { describe, expect, it } from 'vitest';
import { PRACTICE_PROMPT, preparePracticeDraft } from '../public/question-practice.mjs';

describe('practice assistant consent policy', () => {
  it('does not create a draft without an explicit permitted-use acknowledgement', () => {
    const input = { value: '', dispatchEvent: () => {}, focus: () => {} };
    expect(preparePracticeDraft(input)).toBe(false);
    expect(input.value).toBe('');
  });

  it('creates a visible composer draft only after acknowledgement', () => {
    let inputEvent = null;
    let focused = false;
    const input = {
      value: '',
      dispatchEvent: (event) => { inputEvent = event; },
      focus: () => { focused = true; }
    };
    expect(preparePracticeDraft(input, { consent: true })).toBe(true);
    expect(input.value).toBe(PRACTICE_PROMPT);
    expect(inputEvent?.type).toBe('input');
    expect(focused).toBe(true);
  });

  it('preserves an existing user message even after acknowledgement', () => {
    const input = { value: 'Bu benim mevcut mesaj taslağım.', dispatchEvent: () => {}, focus: () => {} };
    expect(preparePracticeDraft(input, { consent: true })).toBe(false);
    expect(input.value).toBe('Bu benim mevcut mesaj taslağım.');
  });
});
