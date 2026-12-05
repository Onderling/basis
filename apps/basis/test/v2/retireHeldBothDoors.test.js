/**
 * ONE RETIRE SCREEN FOR BOTH DOORS (phone walk 2026-12-05, Samsung): the restore's finish screen named the held circles
 * and offered "I was the only one in these", but Settings, Devices, Retire my other devices ran the same op and said
 * only "sign in to your pod, or come back online", with no circle named and no alone choice, so two solo circles never
 * finished there. Both now read the op's answer through one function (`heldRetireView`); Today's set-up strip says a
 * retire is unfinished until one goes through.
 */
import { describe, it, expect } from 'vitest';
import { ceremonyOutcomeText, ceremonyHeldChoices } from '../../src/v2/ceremonyOutcome.js';
import { restoreFinishOutcome, heldRetireView } from '../../src/v2/restoreFinishView.js';
import { onboardingCards } from '../../src/v2/onboardingStrip.js';
import { HISTORY_LOADING } from '../../src/v2/restoreHold.js';

const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
const out = {
  heldCircles: [{ id: 'a', name: 'Solo1205a' }, { id: 'b', name: 'Solo1205b' }, { id: 'c', name: null }],
  aloneCircles: [{ id: 'a', name: 'Solo1205a' }, { id: 'b', name: 'Solo1205b' }],
  noConnectionPoint: false,
};

describe('the Devices door says what the finish screen says', () => {
  it('names the held circles in its line, by name (an unnamed one as unnamed)', () => {
    const line = ceremonyOutcomeText({ keyPrefix: 'replace', outcome: HISTORY_LOADING, out, t });
    expect(line).toContain('circle.replace.outcome_history_loading');
    expect(line).toContain('Solo1205a, Solo1205b, circle.launcher.unnamed');
  });

  it('offers the alone choice for the circles the file lists with only this person, and the point when there is none', () => {
    const { alone, noPoint } = ceremonyHeldChoices({ outcome: HISTORY_LOADING, out: { ...out, noConnectionPoint: true }, t });
    expect(alone).toMatchObject({ ids: ['a', 'b'], buttonKey: 'circle.restore_finish.alone_button' });
    expect(noPoint).toMatchObject({ lineKey: 'circle.restore_finish.no_point_line' });
  });

  it('offers nothing besides try again for any other outcome', () => {
    expect(ceremonyHeldChoices({ outcome: 'wrong-phrase', out, t })).toEqual({ alone: null, noPoint: null });
    expect(ceremonyHeldChoices({ outcome: 'ok', out, t })).toEqual({ alone: null, noPoint: null });
  });

  it('is the same reading the finish screen makes (one function behind both doors)', () => {
    const inst = { produces: { intent: 'broken' }, steps: { retire: { outcome: HISTORY_LOADING, out } } };
    const finish = restoreFinishOutcome(inst, { t });
    const held = heldRetireView(out, { t });
    expect(finish.messageParams).toEqual({ circles: held.circles });
    expect(finish.alone).toEqual(held.alone);
    expect(ceremonyHeldChoices({ outcome: HISTORY_LOADING, out, t }).alone).toEqual(held.alone);
  });
});

describe('Today says a retire is unfinished', () => {
  it('a retire card while one is pending, right after the key card', () => {
    const cards = onboardingCards({ handle: 'noor', inCircle: true, introSeen: true, keyPending: true, retirePending: true });
    expect(cards.map((c) => c.id)).toEqual(['key', 'retire']);
  });

  it('no retire card otherwise', () => {
    expect(onboardingCards({ handle: 'noor', inCircle: true, introSeen: true }).map((c) => c.id)).toEqual([]);
  });
});
