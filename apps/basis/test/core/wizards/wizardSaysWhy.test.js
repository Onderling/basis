/**
 * A WIZARD SAYS WHY (the all-tabs pass, "Make a circle" and "Scan"): the create wizard's next button stood grey and said
 * nothing (six times in the quirks note), and a pasted invitation that did not work said "Invite error" with an
 * English line from the state machine under it. Now the first step names the one thing still missing, in the order
 * the fields stand, and the join wizard names why the invitation does not work, in the person's language. The words
 * are the shared ones both shells paint.
 */
import { describe, it, expect } from 'vitest';
import { initialState, identityMissingKey, identityComplete, chooseKind } from '../../../src/core/wizards/createGroupState.js';
import { decodeInvite, inviteErrorText, initialState as joinState } from '../../../src/core/wizards/joinGroupState.js';
import en from '../../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../../src/locales/circle.nl.json' with { type: 'json' };

const t = (k) => `«${k}»`;
const lookup = (dict, key) => key.replace(/^circle\./, '').split('.').reduce((n, k) => n?.[k], dict)?.text;

describe('the first step of "Make a circle" says what is missing', () => {
  it('names the name first, then the kind, and nothing once the step is complete', () => {
    const s = initialState();
    expect(identityMissingKey(s)).toBe('circle.wizard.create.missing_name');
    const named = { ...s, name: 'Buurt Westend' };
    expect(identityMissingKey(named)).toBe('circle.wizard.create.missing_kind');
    const done = chooseKind(named, 'neighbourhood', t);
    expect(identityComplete(done)).toBe(true);
    expect(identityMissingKey(done)).toBeNull();
  });

  it('asks the founder\'s own name when it is needed, before the kind', () => {
    const s = { ...initialState(), name: 'Buurt Westend', needsHandle: true, handle: '' };
    expect(identityMissingKey(s)).toBe('circle.wizard.create.missing_handle');
  });

  it('is null exactly when the step may be left', () => {
    const cases = [initialState(), { ...initialState(), name: 'x' }, chooseKind({ ...initialState(), name: 'x' }, 'other', t),
      { ...chooseKind({ ...initialState(), name: 'x' }, 'team', t), needsHandle: true, handle: '' }];
    for (const s of cases) expect(identityMissingKey(s) === null).toBe(identityComplete(s));
  });

  it('every line it names is said in both languages', () => {
    for (const k of ['missing_name', 'missing_kind', 'missing_handle']) {
      expect(lookup(en, `circle.wizard.create.${k}`)).toBeTruthy();
      expect(lookup(nl, `circle.wizard.create.${k}`)).toBeTruthy();
    }
  });
});

describe('an invitation that does not work says why', () => {
  it('a cut or altered code reads as unreadable, none given as none', () => {
    const cut = joinState();
    decodeInvite('onderling-invite://abc', cut);
    expect(inviteErrorText(cut, t)).toBe('«circle.join.wizard.invite_unreadable»');
    const none = joinState();
    decodeInvite('', none);
    expect(inviteErrorText(none, t)).toBe('«circle.join.wizard.invite_none»');
  });

  it('a working invitation has no reason, and the reasons are said in both languages', () => {
    expect(inviteErrorText(joinState(), t)).toBeNull();
    for (const k of ['invite_error', 'invite_none', 'invite_unreadable']) {
      expect(lookup(en, `circle.join.wizard.${k}`)).toBeTruthy();
      expect(lookup(nl, `circle.join.wizard.${k}`)).toBeTruthy();
    }
    expect(lookup(en, 'circle.join.wizard.invite_error')).not.toBe('Invite error');
  });
});
