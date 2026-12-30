/**
 * NKN for a persona is switched on by the person: per contact for an hour, a day, a week or always; "my own devices"
 * the same; the persona itself always. ONE reader answers "is NKN on for this persona now", and the per-contact
 * choice is stored SEALED with its end time; an expired period reads as off and says so.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { groupKeyStrategy } from '@onderling/pod-client';
import { setShellContentSeal } from '../../src/v2/localStoreSeal.js';
import { storageName } from '../../src/v2/storageRegister.js';
import {
  NKN_PERIODS, nknChoiceFrom, nknChoiceView, isNknOnForPersona, NKN_ON_REASONS, makeNknChoiceStore, sealedNknChoiceStore, nknChoicesView,
} from '../../src/v2/nknSwitch.js';

afterEach(() => setShellContentSeal(null));
const KEY = Buffer.from(new Uint8Array(32).fill(7)).toString('base64url');
const seal = () => setShellContentSeal(groupKeyStrategy({ groupKey: KEY }));
function storage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _m: m };
}
const T0 = Date.UTC(2026, 11, 4, 12, 0, 0);
const HOUR = 3600_000;

describe('a period becomes a choice with its end time', () => {
  it('hour, day, week end after their length; always has no end; anything else is no choice', () => {
    expect(NKN_PERIODS).toEqual(['hour', 'day', 'week', 'always']);
    expect(nknChoiceFrom('hour', T0)).toEqual({ period: 'hour', until: T0 + HOUR });
    expect(nknChoiceFrom('day', T0)).toEqual({ period: 'day', until: T0 + 24 * HOUR });
    expect(nknChoiceFrom('week', T0)).toEqual({ period: 'week', until: T0 + 7 * 24 * HOUR });
    expect(nknChoiceFrom('always', T0)).toEqual({ period: 'always', until: null });
    expect(nknChoiceFrom('month', T0)).toBeNull();
    expect(nknChoiceFrom(null, T0)).toBeNull();
  });

  it('an expired period reads as OFF and says it ended (the contact screen shows that)', () => {
    const c = nknChoiceFrom('hour', T0);
    expect(nknChoiceView(c, T0 + HOUR - 1)).toEqual({ on: true, period: 'hour', until: T0 + HOUR, ended: false });
    expect(nknChoiceView(c, T0 + HOUR)).toEqual({ on: false, period: 'hour', until: T0 + HOUR, ended: true });
    expect(nknChoiceView(nknChoiceFrom('always', T0), T0 + 1000 * 24 * HOUR)).toEqual({ on: true, period: 'always', until: null, ended: false });
    expect(nknChoiceView(null, T0)).toEqual({ on: false, period: null, until: null, ended: false });
    // a stored value of the wrong shape is no choice, never "on"
    expect(nknChoiceView({ period: 'hour', until: 'soon' }, T0).on).toBe(false);
    expect(nknChoiceView({ period: 'forever', until: null }, T0).on).toBe(false);
  });
});

describe('the one reader: is NKN on for this persona now', () => {
  const choices = {
    p1: { contacts: { alice: nknChoiceFrom('hour', T0), bob: nknChoiceFrom('week', T0 - 8 * 24 * HOUR) } },
    p2: { contacts: { carol: nknChoiceFrom('always', T0) } },
    p3: { persona: nknChoiceFrom('always', T0) },
    p4: { ownDevices: nknChoiceFrom('day', T0) },
    p5: { contacts: { dave: nknChoiceFrom('hour', T0 - 2 * HOUR) } },
  };

  it('on while any contact of the persona has an unexpired period, with the latest end', () => {
    expect(isNknOnForPersona({ personaId: 'p1', choices, now: T0 })).toEqual({ on: true, until: T0 + HOUR, because: ['contact'] });
    expect(isNknOnForPersona({ personaId: 'p1', choices, now: T0 + HOUR })).toEqual({ on: false, until: null, because: [] });
  });

  it('"always" on a contact, the persona itself, or my own devices', () => {
    expect(isNknOnForPersona({ personaId: 'p2', choices, now: T0 })).toEqual({ on: true, until: null, because: ['contact'] });
    expect(isNknOnForPersona({ personaId: 'p3', choices, now: T0 })).toEqual({ on: true, until: null, because: ['persona'] });
    expect(isNknOnForPersona({ personaId: 'p4', choices, now: T0 })).toEqual({ on: true, until: T0 + 24 * HOUR, because: ['ownDevices'] });
  });

  it('off for a persona whose periods all ended, and for one with nothing stored; one persona never switches another on', () => {
    expect(isNknOnForPersona({ personaId: 'p5', choices, now: T0 }).on).toBe(false);
    expect(isNknOnForPersona({ personaId: 'nobody', choices, now: T0 }).on).toBe(false);
    expect(isNknOnForPersona({ personaId: 'p1', choices: null, now: T0 }).on).toBe(false);
  });

  it('a later rule is ONE more value in the reader: every reason sits in one table', () => {
    expect(NKN_ON_REASONS.map((r) => r.id)).toEqual(['persona', 'ownDevices', 'contact', 'invite']);
  });

  // an invite made with no connection point keeps its persona's NKN on until the invite ends (decision 2026-12-03)
  it('an open invite keeps its persona on until the invite ends; each invite on its own', () => {
    const c = { p1: { invites: { 'code-a': { period: 'invite', until: T0 + HOUR }, 'code-b': { period: 'invite', until: T0 + 3 * HOUR } } } };
    expect(isNknOnForPersona({ personaId: 'p1', choices: c, now: T0 })).toEqual({ on: true, until: T0 + 3 * HOUR, because: ['invite'] });
    expect(isNknOnForPersona({ personaId: 'p1', choices: c, now: T0 + 3 * HOUR }).on).toBe(false);
    // an invite choice has an end, always: one without is no choice
    expect(isNknOnForPersona({ personaId: 'p1', choices: { p1: { invites: { x: { period: 'invite', until: null } } } }, now: T0 }).on).toBe(false);
  });
});

describe('the choices are stored sealed, per persona, with the end time', () => {
  it('an invite is kept under its own id, ending when the invite does; removing it removes only that one', async () => {
    const st = makeNknChoiceStore(storage());
    await st.setInvite('p1', 'code-a', T0 + HOUR);
    await st.setInvite('p1', 'code-b', T0 + 2 * HOUR);
    expect((await st.read()).p1.invites).toEqual({ 'code-a': { period: 'invite', until: T0 + HOUR }, 'code-b': { period: 'invite', until: T0 + 2 * HOUR } });
    await st.removeInvite('p1', 'code-a');
    expect((await st.read()).p1.invites).toEqual({ 'code-b': { period: 'invite', until: T0 + 2 * HOUR } });
    await st.removeInvite('p1', 'code-b');
    expect((await st.read()).p1).toBeUndefined();
    await expect(st.setInvite('p1', 'code-c', null)).rejects.toThrow(/end/);
  });

  it('a contact\'s period is written under its persona and read back; null switches it off', async () => {
    const st = makeNknChoiceStore(storage());
    await st.setContact('p1', 'alice', 'day', T0);
    await st.setContact('p1', 'bob', 'always', T0);
    await st.setOwnDevices('p1', 'week', T0);
    await st.setPersona('p2', true, T0);
    let all = await st.read();
    expect(all.p1.contacts).toEqual({ alice: { period: 'day', until: T0 + 24 * HOUR }, bob: { period: 'always', until: null } });
    expect(all.p1.ownDevices).toEqual({ period: 'week', until: T0 + 7 * 24 * HOUR });
    expect(all.p2.persona).toEqual({ period: 'always', until: null });
    await st.setContact('p1', 'alice', null, T0);
    await st.setPersona('p2', false, T0);
    all = await st.read();
    expect(all.p1.contacts).toEqual({ bob: { period: 'always', until: null } });
    expect(all.p2).toBeUndefined();   // an emptied persona entry is removed
    await expect(st.setContact('p1', 'alice', 'month', T0)).rejects.toThrow(/period/);
  });

  it('at rest the stored value holds no contact id and no period in the clear', async () => {
    seal();
    const s = storage();
    const st = sealedNknChoiceStore(s);
    await st.setContact('p1', 'alice-contact-id', 'week', T0);
    const raw = s._m.get(storageName('nknChoices'));
    expect(typeof raw).toBe('string');
    expect(raw).not.toMatch(/alice-contact-id|week|"p1"/);
    expect(Buffer.from(raw.split(':').pop(), 'base64url').toString()).not.toMatch(/alice-contact-id|week|"p1"/);
    expect((await st.read()).p1.contacts['alice-contact-id']).toEqual({ period: 'week', until: T0 + 7 * 24 * HOUR });
  });

  it('before the content key a read is "not known" (null), never "everything off" written over the choices', async () => {
    const st = sealedNknChoiceStore(storage());
    expect(await st.read()).toBeNull();
    // and the reader answers off for a not-known map without throwing
    expect(isNknOnForPersona({ personaId: 'p1', choices: null, now: T0 }).on).toBe(false);
  });
});

describe('what the screens show for a persona', () => {
  it('each switch as a view, the verdict, and whether nobody can reach the person', () => {
    const choices = { p1: { contacts: { anna: { period: 'hour', until: T0 - 1 }, bea: { period: 'day', until: T0 + 24 * HOUR } } } };
    const v = nknChoicesView({ personaId: 'p1', choices, hasConnectionPoint: false, now: T0 });
    expect(v.known).toBe(true);
    expect(v.contacts.anna).toEqual({ on: false, period: 'hour', until: T0 - 1, ended: true });
    expect(v.contacts.bea.on).toBe(true);
    expect(v.persona.on).toBe(false);
    expect(v.verdict.on).toBe(true);
    expect(v.nobodyCanReach, 'NKN on for a contact: reachable over NKN').toBe(false);
  });

  it('no connection point and NKN off: nobody can reach the person; with a connection point they can be', () => {
    const off = { p1: { contacts: { anna: { period: 'hour', until: T0 - 1 } } } };
    expect(nknChoicesView({ personaId: 'p1', choices: off, hasConnectionPoint: false, now: T0 }).nobodyCanReach).toBe(true);
    expect(nknChoicesView({ personaId: 'p1', choices: off, hasConnectionPoint: true, now: T0 }).nobodyCanReach).toBe(false);
  });

  it('a not-known map says nothing: not "off", and not "nobody can reach you"', () => {
    const v = nknChoicesView({ personaId: 'p1', choices: null, hasConnectionPoint: false, now: T0 });
    expect(v).toMatchObject({ known: false, nobodyCanReach: false });
  });
});
