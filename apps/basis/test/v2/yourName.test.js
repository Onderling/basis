// "Your name" is one field: what is typed is what members see, as typed (the card's name and the name in circles),
// with no uniqueness question (docs/decisions.md 2026-11-09: two people may share a name in a circle).
import { describe, it, expect } from 'vitest';
import { yourNameOf, saveYourName } from '../../src/v2/yourName.js';
import { saveNameCard } from '../../src/v2/onboardingStrip.js';

const host = ({ fail = null } = {}) => {
  const calls = [];
  const callSkill = async (app, op, args) => {
    calls.push([app, op, args]);
    if (op === fail) return { error: 'nope' };
    return { ok: true };
  };
  return { calls, callSkill };
};

describe('yourNameOf', () => {
  it('shows the card name, else the name in circles, else nothing', () => {
    expect(yourNameOf({ displayName: 'Noa', handle: 'noa-old' })).toBe('Noa');
    expect(yourNameOf({ handle: 'Tester B' })).toBe('Tester B');
    expect(yourNameOf({})).toBe('');
    expect(yourNameOf(null)).toBe('');
  });
});

describe('saveYourName', () => {
  it('writes the one name to both facts, as typed (capitals and spaces kept)', async () => {
    const h = host();
    expect(await saveYourName('  Noa de Vries ', h)).toEqual({ ok: true, name: 'Noa de Vries' });
    // the writes, the name in circles FIRST (so a failure there changes nothing); the reads before them ask whether a
    // bot goes by the name
    expect(h.calls.filter(([, op]) => op.startsWith('setMy'))).toEqual([
      ['pinboard', 'setMyHandle', { handle: 'Noa de Vries' }],
      ['pinboard', 'setMyDisplayName', { displayName: 'Noa de Vries' }],
    ]);
  });
  it('skips a fact that already holds the name', async () => {
    const h = host();
    await saveYourName('Noa', { ...h, profile: { displayName: 'Noa', handle: 'noa' } });
    expect(h.calls.filter(([, op]) => op.startsWith('setMy'))).toEqual([['pinboard', 'setMyHandle', { handle: 'Noa' }]]);
  });
  it('says why when nothing is typed, the name cannot be used, or a write fails', async () => {
    expect(await saveYourName('   ', host())).toEqual({ ok: false, error: 'circle.vandaag.onboarding_handle_empty' });
    expect(await saveYourName('a\u0007b', host())).toEqual({ ok: false, error: 'circle.vandaag.onboarding_handle_unusable' });
    expect(await saveYourName('Noa', host({ fail: 'setMyHandle' }))).toEqual({ ok: false, error: 'circle.vandaag.onboarding_handle_failed' });
  });
});

describe("Today's name card asks no uniqueness question either", () => {
  it('saves the name as typed and never tries a numbered one (no uniqueness question)', async () => {
    const calls = [];
    const callSkill = async (app, op, args) => {
      calls.push([op, args]);
      return op === 'setMyHandle' ? { error: 'invalid-handle', reason: 'handle-taken' } : { ok: true };
    };
    const r = await saveNameCard('Tester B', { callSkill });
    expect(r).toEqual({ ok: false, error: 'circle.vandaag.onboarding_handle_failed' });
    expect(calls.filter(([op]) => op === 'setMyHandle')).toEqual([['setMyHandle', { handle: 'Tester B' }]]);
  });
});
