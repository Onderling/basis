// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A JOIN THAT GETS NO ANSWER SAYS SO (a walk on two phones, 2026-12-21). The joiner tapped Join, read "Joining…" for
 * about 30 seconds, and was back at the Join button with no word at all. The shared submit did type the failure
 * (`admin-unreachable` → a locale key), but the phone painted it at the foot of the step's scrolling body, under the
 * persona and reveal choices, where nobody sees it without scrolling. And its words blamed an absent admin, which the
 * joiner cannot know: what they know is that the circle did not answer, and what they can do.
 *
 * The words are the circle's, in both languages; the phone paints the line beside the buttons, outside the scroll.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { finalSubmit, submitErrorText } from '../src/core/wizards/joinGroupState.js';

const en = JSON.parse(readFileSync(new URL('../src/locales/circle.en.json', import.meta.url), 'utf8'));
const nl = JSON.parse(readFileSync(new URL('../src/locales/circle.nl.json', import.meta.url), 'utf8'));
const tFrom = (dict) => (key) => key.split('.').slice(1).reduce((o, k) => o?.[k], dict)?.text ?? key;

const unanswered = () => ({
  invite: { kind: 'membershipCode', code: 'CODE123', groupId: 'g1', adminPeerAddr: 'admin-addr' },
  handle: 'bea', existingSelves: [], linkChoice: 'fresh',
});
const callSkill = async (_app, op) => (op === 'redeemMembershipCode' ? { error: 'invalid-or-expired-code' } : { ok: true });

describe('a join whose redeem gets no answer', () => {
  it('is told in words: no answer from the circle, and what to do', async () => {
    const state = unanswered();
    await finalSubmit({ state, callSkill, sendPeerRedeem: async () => null });
    expect(submitErrorText(state, tFrom(en))).toBe('No answer from the circle. Try again, or ask for a new invite.');
    expect(submitErrorText(state, tFrom(nl))).toMatch(/^Geen antwoord van de kring\./);
  });

  it('the phone paints that line beside the buttons, not at the foot of the scrolling step', () => {
    const src = readFileSync(new URL('../src/rn/wizards/joinGroupWizardModal.js', import.meta.url), 'utf8');
    const banner = src.indexOf('<ErrorBanner message={submitErrorText(state, t)} />');
    const scrollEnd = src.lastIndexOf('</ScrollView>');
    expect(banner, 'the banner is painted').toBeGreaterThan(-1);
    expect(banner, 'after the scrolling body closes').toBeGreaterThan(scrollEnd);
  });
});
