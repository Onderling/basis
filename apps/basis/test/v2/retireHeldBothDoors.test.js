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
import { onboardingCards, materializeOnboarding } from '../../src/v2/onboardingStrip.js';
import { HISTORY_LOADING, heldRetireAnswer } from '../../src/v2/restoreHold.js';

const t = (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key);
const out = {
  heldCircles: [{ id: 'a', name: 'Solo1205a' }, { id: 'b', name: 'Solo1205b' }, { id: 'c', name: null }],
  aloneCircles: [{ id: 'a', name: 'Solo1205a' }, { id: 'b', name: 'Solo1205b' }],
  noConnectionPoint: false,
};

describe('a retire that went through names who did not answer, at both doors', () => {
  const inst = (retireOut) => ({ produces: { intent: 'lost' }, steps: { retire: { outcome: 'ok', out: retireOut } } });
  it.each([
    ['one', ['Bea'], 'Bea'],
    ['more than three: three by name, the rest counted', ['Bea', 'Cas', 'Dee', 'Eva', 'Fin'], 'Bea, Cas, Dee, +2'],
    ['one with no name is counted', ['Bea', null], 'Bea, +1'],
  ])('%s', (_what, silentMembers, names) => {
    const line = { lineKey: 'circle.restore_finish.silent_line', lineParams: { names } };
    expect(restoreFinishOutcome(inst({ silentMembers }), { t }).silentLines).toEqual([line]);
    expect(ceremonyOutcomeText({ keyPrefix: 'replace', outcome: 'ok', out: { silentMembers }, t })).toBe(`circle.replace.done\n${t(line.lineKey, line.lineParams)}`);
  });
  it('everybody answered: nothing more than "done"', () => {
    expect(restoreFinishOutcome(inst({}), { t }).silentLines).toEqual([]);
    expect(ceremonyOutcomeText({ keyPrefix: 'replace', outcome: 'ok', out: {}, t })).toBe('circle.replace.done');
  });
});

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

  it('it stands outside the fold, and the fold counts only the rest', async () => {
    const at = (o) => materializeOnboarding({ id: 'o' }, { callSkill: async () => ({ entry: { handle: 'noor' } }), circles: [{ id: 'c1' }], introSeen: async () => true, ...o });
    const both = await at({ keyPending: async () => true, retirePending: () => true });
    expect([both.content.standing, both.content.cards]).toEqual([[{ id: 'retire' }], [{ id: 'key' }]]);
    const alone = await at({ retirePending: () => true });
    expect([alone.status, alone.content.standing, alone.content.cards]).toEqual(['ok', [{ id: 'retire' }], []]);
    expect((await at({ keyPending: async () => true })).content.standing).toEqual([]);
  });

  it('no retire card otherwise', () => {
    expect(onboardingCards({ handle: 'noor', inCircle: true, introSeen: true }).map((c) => c.id)).toEqual([]);
  });
});

describe('every card the strip can show has its title in both languages', () => {
  // the shells paint `circle.vandaag.onboarding_<id>_title`, a key built from the card's id that no key guard can see;
  // the retire card shipped without one and the phone painted the raw key (walk 2026-12-05 21:26)
  it('each id, with every flag on, has onboarding_<id>_title in en and nl', async () => {
    const all = onboardingCards({ handle: null, inCircle: false, introSeen: false, keyPending: true, noRelay: true, retirePending: true });
    expect(all.map((c) => c.id).sort()).toEqual(['handle', 'intro', 'key', 'reach', 'retire']);
    for (const lang of ['en', 'nl']) {
      const { default: d } = await import(`../../src/locales/circle.${lang}.json`, { with: { type: 'json' } });
      for (const c of all) expect(d.vandaag[`onboarding_${c.id}_title`]?.text, `${lang}: onboarding_${c.id}_title`).toBeTruthy();
    }
  });
});

describe('after "I was the only one in these" the retire runs again by itself', () => {
  // walk 2026-12-05 21:26: the alone tap reopened the form and the person had to submit again
  const fakeRunner = (steps) => {
    const calls = [];
    return {
      calls,
      start: async () => ({ status: 'awaiting-input', awaiting: { step: steps[0] }, at: 0 }),
      resume: async (_flow, inst, { input }) => {
        calls.push({ step: inst.awaiting.step, input });
        const next = inst.at + 1;
        return next < steps.length ? { status: 'awaiting-input', awaiting: { step: steps[next] }, at: next } : { status: 'done', at: next };
      },
    };
  };

  it('re-feeds each step the input it was given, in order, to the end', async () => {
    const { replayFlow } = await import('../../src/v2/restoreFinishView.js');
    const r = fakeRunner(['intent', 'retire']);
    const out = await replayFlow(r, {}, { given: { intent: { intent: 'broken' }, retire: { mnemonic: 'w1 w2' } } });
    expect(out.status).toBe('done');
    expect(r.calls).toEqual([{ step: 'intent', input: { intent: 'broken' } }, { step: 'retire', input: { mnemonic: 'w1 w2' } }]);
  });

  it('stops at a step it holds nothing for: the form shows there', async () => {
    const { replayFlow } = await import('../../src/v2/restoreFinishView.js');
    const r = fakeRunner(['intent', 'retire']);
    const out = await replayFlow(r, {}, { given: { intent: { intent: 'broken' } } });
    expect(out).toMatchObject({ status: 'awaiting-input', awaiting: { step: 'retire' } });
  });
});

describe('a held retire names, per circle, who did not answer (Samsung walk 2026-12-17: the held screen named nobody)', () => {
  const silentIn = new Map([['a', new Map([['bea', 'Bea'], ['cas', null]])], ['c', new Map([['dee', 'Dee']])], ['x', new Map([['eva', 'Eva']])]]);
  const held = heldRetireAnswer({ circles: ['a', 'b', 'c'], names: { a: 'Solo1205a', b: 'Solo1205b' }, noConnectionPoint: false, tombstoned: {}, silentIn });
  it('the answer carries the names of each held circle, and only of held circles', () => {
    expect(held.heldCircles).toEqual([
      { id: 'a', name: 'Solo1205a', silent: ['Bea', null] }, { id: 'b', name: 'Solo1205b' }, { id: 'c', name: null, silent: ['Dee'] },
    ]);
  });
  it('both doors say one line per circle that has a silent member, names only', () => {
    const lines = [
      { lineKey: 'circle.restore_finish.held_silent_line', lineParams: { circle: 'Solo1205a', names: 'Bea, +1' } },
      { lineKey: 'circle.restore_finish.held_silent_line', lineParams: { circle: 'circle.launcher.unnamed', names: 'Dee' } },
    ];
    expect(heldRetireView(held, { t }).silentLines).toEqual(lines);
    const instHeld = { produces: { intent: 'lost' }, steps: { retire: { outcome: HISTORY_LOADING, out: held } } };
    expect(restoreFinishOutcome(instHeld, { t }).silentLines).toEqual(lines);
    const text = ceremonyOutcomeText({ keyPrefix: 'replace', outcome: HISTORY_LOADING, out: held, t });
    for (const l of lines) expect(text).toContain(t(l.lineKey, l.lineParams));
  });
  it('the line is there in both languages', async () => {
    for (const lang of ['en', 'nl']) {
      const { default: d } = await import(`../../src/locales/circle.${lang}.json`, { with: { type: 'json' } });
      expect(d.restore_finish?.held_silent_line, lang).toBeTruthy();
    }
  });
});
