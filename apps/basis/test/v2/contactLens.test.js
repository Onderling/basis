// @reads-source: the two locale files are read as text for the add sheet's point lines, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * CHOOSING WHAT A CONTACT SEES OF YOU — in the add flow, and later on the thread (L125, Frits 2026-09-24: "both").
 *
 * Adding a contact recorded the default persona on every path, and there was no moment to choose another. Now the
 * paths a person is present for (a scan, a link, the add box) ask first — persona and disclosure level, both
 * prefilled — and the thread header can change either later. Both go through this one module; the shells paint.
 *
 * The lens, not a second you: the contact talks to the same identity whatever is chosen (ledger L123). What the
 * choice changes is the RELEASE on the pair circle: the level sets the persona's disclosure for that circle, and
 * the persona's release is what the pair roster says there.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  contactAddSheetModel, addContactAs, changeContactLens, contactLensModel, presetFromDisclosure, cardPointLine, takeUpCardPointOnSheet, onContactAdded,
} from '../../src/v2/contactLens.js';
import { cardPointOnAddSheet } from '../../src/v2/connectionPoints.js';
// a pair circle's id is the founder's to mint: the lens FINDS it among the circles held, it never sums one
const PAIR = 'pair-0123456789abcdef01234567';
import { personaPresetKeys } from '../../src/v2/memberCards.js';
import { encodeContactCard } from '@onderling-app/pinboard/lib/contactCard';

const card = (o = {}) => {
  return `onderling-contact://${encodeContactCard({ webid: 'them', displayName: 'Anne', handle: 'anne', ...o })}`;
};

function fakeSkills({ personas = [{ agentId: 'default', name: 'Frits', role: 'profile' }, { agentId: 'buurt', name: 'Buurt', role: 'profile' }], usual = 'profile', perContext = {}, pairs = {} } = {}) {
  // `pairs`: the pair circles this device holds, id → the webids on its roster
  const calls = [];
  const callSkill = vi.fn(async (app, op, args) => {
    calls.push({ app, op, args });
    if (op === 'listAgents') return { items: personas };
    if (op === 'getProfileProperties') return { properties: { 'reveal.default': usual } };
    if (op === 'getPersonaView') return { properties: {}, disclosure: { perContext } };
    if (op === 'whoAmI') return { webid: 'me' };
    if (op === 'listMyCircles') return { circles: Object.keys(pairs) };
    if (op === 'listGroupMembers') return { members: (pairs[args.groupId] ?? []).map((webid) => ({ webid })) };
    if (op === 'listContacts') return { contacts: [] };
    if (op === 'addContactFromQr') return { contact: { webid: 'them', persona: args.persona } };
    if (op === 'setContactPersona') return { contact: { webid: args.webid, persona: args.persona } };
    return { ok: true };
  });
  return { callSkill, calls };
}

describe('the add sheet', () => {
  it('names the contact from the card and prefills the default persona and your usual level', async () => {
    const { callSkill } = fakeSkills({ usual: 'handle' });
    const m = await contactAddSheetModel({ payload: card(), callSkill });
    expect(m.name).toBe('Anne');
    expect(m.persona).toBe('default');
    expect(m.revealPreset).toBe('handle');
    expect(m.personas.map((p) => p.id)).toEqual(['default', 'buurt']);
  });

  it('is null for something that is not a contact card — the shell adds nothing and says so', async () => {
    const { callSkill } = fakeSkills();
    expect(await contactAddSheetModel({ payload: 'not a card', callSkill })).toBeNull();
  });

  it('names the card\'s connection point before the add: the card\'s relays go to the host\'s reading, its answer is the model\'s point', async () => {
    const { callSkill } = fakeSkills();
    const asked = [];
    const cardPointOf = (points) => { asked.push(points); return cardPointOnAddSheet({ points }); };
    const m = await contactAddSheetModel({ payload: card({ relays: ['wss://relay.anne.example'] }), callSkill, cardPointOf });
    expect(asked).toEqual([['wss://relay.anne.example']]);
    expect(m.point).toEqual({ url: 'wss://relay.anne.example', host: 'relay.anne.example', state: 'new' });
    // a card naming only an address on the own network: said as left out
    const local = await contactAddSheetModel({ payload: card({ relays: ['ws://192.168.1.20:8787'] }), callSkill, cardPointOf });
    expect(local.point.state).toBe('local');
    // no point on the card, or a host that cannot say: nothing shown, the add works as before
    expect((await contactAddSheetModel({ payload: card(), callSkill, cardPointOf })).point).toBeNull();
    expect((await contactAddSheetModel({ payload: card({ relays: ['wss://relay.anne.example'] }), callSkill })).point).toBeNull();
    expect((await contactAddSheetModel({ payload: card({ relays: ['wss://relay.anne.example'] }), callSkill, cardPointOf: () => { throw new Error('agent down'); } })).point).toBeNull();
  });

  it('her own tap on a left-out local point holds it for THIS contact only: nothing of hers changes, the add carries the choice', async () => {
    const { callSkill, calls } = fakeSkills();
    const LOCAL = 'ws://192.168.1.20:8787';
    const asked = [];
    const cardPointOf = (points, o = {}) => { asked.push(o); return cardPointOnAddSheet({ points, ...o }); };
    const m = await contactAddSheetModel({ payload: card({ relays: [LOCAL] }), callSkill, cardPointOf });
    expect(m.point.state).toBe('local');
    expect(m.canChoosePoint, 'the tap is offered for a left-out point').toBe(true);
    const r = await takeUpCardPointOnSheet(m);
    expect(r).toEqual({ point: { url: LOCAL, host: '192.168.1.20:8787', state: 'chosen' }, errorKey: null });
    expect(m.chosen).toEqual([LOCAL]);
    expect(asked.at(-1)).toEqual({ chosen: [LOCAL] });
    // the add records the choice on the contact, and the try after it is for that point, for this contact
    const tried = [];
    await addContactAs({ callSkill, payload: m.payload, pointsChosen: m.chosen, checkPoint: async (points, o) => { tried.push({ points, o }); return null; } });
    expect(calls.find((c) => c.op === 'addContactFromQr').args.pointsChosen).toEqual([LOCAL]);
    await Promise.resolve(); await Promise.resolve();
    expect(tried).toEqual([{ points: [LOCAL], o: { chosen: [LOCAL] } }]);
    // not offered for a point that is not left out
    const plain = await contactAddSheetModel({ payload: card({ relays: ['wss://relay.anne.example'] }), callSkill, cardPointOf });
    expect(plain.canChoosePoint).toBe(false);
    expect(await takeUpCardPointOnSheet(plain)).toEqual({ point: plain.point, errorKey: null });
    expect(plain.chosen).toEqual([]);
  });

  it('the line for a new point names the moment it is dialled: right after the add, not at the first message', () => {
    const en = JSON.parse(readFileSync(new URL('../../src/locales/circle.en.json', import.meta.url), 'utf8'));
    const nl = JSON.parse(readFileSync(new URL('../../src/locales/circle.nl.json', import.meta.url), 'utf8'));
    const line = (b) => (b.circle ?? b).contacts.add_sheet.point_new.text;
    expect(line(en)).toContain('right after you add {{name}}');
    expect(line(en)).not.toContain('when you write');
    expect(line(nl)).toContain('direct nadat je {{name}} toevoegt');
    expect(line(nl)).not.toContain('als je {{name}} schrijft');
  });

  it('one line per state, in both languages, with the point\'s host and the contact\'s name', () => {
    const en = JSON.parse(readFileSync(new URL('../../src/locales/circle.en.json', import.meta.url), 'utf8'));
    const nl = JSON.parse(readFileSync(new URL('../../src/locales/circle.nl.json', import.meta.url), 'utf8'));
    const at = (bundle, key) => key.split('.').slice(1).reduce((o, k) => o?.[k], bundle.circle ?? bundle);
    for (const state of ['known', 'new', 'local', 'chosen']) {
      const line = cardPointLine({ url: 'wss://x.example', host: 'x.example', state }, 'Anne');
      expect(line.params).toEqual({ point: 'x.example', name: 'Anne' });
      for (const bundle of [en, nl]) expect(at(bundle, line.key)?.text, `${line.key}`).toContain('{{point}}');
    }
    expect(cardPointLine(null, 'Anne')).toBeNull();
    expect(cardPointLine({ host: 'x.example', state: 'unknown' }, 'Anne')).toBeNull();
  });
});

describe('adding AS a persona', () => {
  it('a NEW contact has no pair circle yet: the row records the persona AND the level, and no circle\'s disclosure is set', async () => {
    const { callSkill, calls } = fakeSkills();
    const r = await addContactAs({ callSkill, payload: card(), persona: 'buurt', revealPreset: 'handle' });
    expect(r.contact.persona).toBe('buurt');
    expect(calls.filter((c) => c.op === 'setProfileDisclosure'), 'no id is summed for a circle that does not exist').toEqual([]);
    expect(calls.find((c) => c.op === 'addContactFromQr').args).toMatchObject({ persona: 'buurt', revealPreset: 'handle' });
  });

  it('a pair circle already held with them gets the chosen level BEFORE the add, then the persona is recorded on the row', async () => {
    const { callSkill, calls } = fakeSkills({ pairs: { [PAIR]: ['me', 'them'] } });
    const r = await addContactAs({ callSkill, payload: card(), persona: 'buurt', revealPreset: 'handle' });
    expect(r.contact.persona).toBe('buurt');
    const pairId = PAIR;
    const disclosures = calls.filter((c) => c.op === 'setProfileDisclosure');
    expect(disclosures.length).toBeGreaterThan(0);
    expect(disclosures.every((c) => c.args.id === 'buurt' && c.args.contextId === pairId)).toBe(true);
    const iAdd = calls.findIndex((c) => c.op === 'addContactFromQr');
    expect(calls.findIndex((c) => c.op === 'setProfileDisclosure')).toBeLessThan(iAdd);
    expect(calls[iAdd].args.persona).toBe('buurt');
  });

  it('the card\'s point is tried AFTER the add, never before; one that does not answer is said, with its host and the name', async () => {
    const { callSkill, calls } = fakeSkills();
    const POINT = 'wss://relay.anne.example';
    const order = [];
    const checkPoint = async (points) => {
      order.push({ points, added: calls.some((c) => c.op === 'addContactFromQr') });
      return { point: { url: POINT, host: 'relay.anne.example', state: 'new' }, answers: false };
    };
    const r = await addContactAs({ callSkill, payload: card({ relays: [POINT] }), checkPoint });
    expect(r.contact.webid, 'the add does not wait for the point').toBe('them');
    expect(await r.pointChecked).toEqual({ key: 'circle.contacts.add_sheet.point_silent', params: { point: 'relay.anne.example', name: 'Anne' } });
    expect(order).toEqual([{ points: [POINT], added: true }]);

    // it answers, or it was left out as local, or the host cannot say: nothing to tell
    const quiet = async (answer) => (await addContactAs({ callSkill, payload: card({ relays: [POINT] }), checkPoint: async () => answer })).pointChecked;
    expect(await quiet({ point: { url: POINT, host: 'relay.anne.example', state: 'known' }, answers: true })).toBeNull();
    expect(await quiet({ point: { url: POINT, host: 'relay.anne.example', state: 'local' }, answers: null })).toBeNull();
    expect(await quiet(null)).toBeNull();
    expect(await (await addContactAs({ callSkill, payload: card({ relays: [POINT] }), checkPoint: async () => { throw new Error('agent down'); } })).pointChecked).toBeNull();
    // no host that checks: the add is as it was
    expect((await addContactAs({ callSkill, payload: card({ relays: [POINT] }) })).pointChecked).toBeUndefined();
  });

  it('an add tells whoever shows the book: the open Contacts list reads again; a refused add tells nobody', async () => {
    const { callSkill } = fakeSkills();
    const heard = [];
    const off = onContactAdded((contact) => { heard.push(contact?.webid); });
    await addContactAs({ callSkill, payload: card() });
    expect(heard).toEqual(['them']);
    // a listener that throws does not stop the add, nor the listeners after it
    const offBad = onContactAdded(() => { throw new Error('a screen that went away'); });
    const second = [];
    const off2 = onContactAdded((c) => { second.push(c?.webid); });
    expect((await addContactAs({ callSkill, payload: card() })).contact.webid).toBe('them');
    expect(second).toEqual(['them']);
    // refused: nothing was added, nobody is told
    const refusing = vi.fn(async (app, op) => (op === 'addContactFromQr' ? { error: 'not a card' } : { ok: true }));
    await addContactAs({ callSkill: refusing, payload: card() });
    expect(heard).toEqual(['them', 'them']);
    // unsubscribed: no longer told
    off(); offBad(); off2();
    await addContactAs({ callSkill, payload: card() });
    expect(heard).toEqual(['them', 'them']);
  });

  it('an add that was refused tries no point', async () => {
    const callSkill = vi.fn(async (app, op) => (op === 'addContactFromQr' ? { error: 'not a card' } : { ok: true }));
    const checkPoint = vi.fn(async () => ({ point: null, answers: false }));
    const r = await addContactAs({ callSkill, payload: card({ relays: ['wss://relay.anne.example'] }), checkPoint });
    expect(r.error).toBe('not a card');
    expect(checkPoint).not.toHaveBeenCalled();
  });

  it('the line for a point that did not answer exists in both languages', () => {
    const at = (bundle, key) => key.split('.').slice(1).reduce((o, k) => o?.[k], bundle.circle ?? bundle);
    for (const lang of ['en', 'nl']) {
      const bundle = JSON.parse(readFileSync(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url), 'utf8'));
      const text = at(bundle, 'circle.contacts.add_sheet.point_silent')?.text;
      expect(text, lang).toContain('{{point}}');
      expect(text, lang).toContain('{{name}}');
    }
  });
});

describe('changing it later, on the thread', () => {
  it('records the new persona, sets its level for the pair circle, and says its release there', async () => {
    const { callSkill, calls } = fakeSkills({ pairs: { [PAIR]: ['me', 'them'] } });
    const shareRelease = vi.fn(async () => ({ ok: true }));
    const r = await changeContactLens({
      callSkill, contactId: 'them', persona: 'buurt', revealPreset: 'full', shareRelease, pairCircleExists: true,
    });
    const pairId = PAIR;
    expect(calls.find((c) => c.op === 'setContactPersona').args).toMatchObject({ webid: 'them', persona: 'buurt' });
    expect(shareRelease).toHaveBeenCalledWith(pairId, 'buurt');
    expect(r.releaseShared).toBe(true);
  });

  it('with no pair circle yet, only the row and the level change — the founding will carry them', async () => {
    const { callSkill } = fakeSkills();
    const shareRelease = vi.fn();
    const r = await changeContactLens({ callSkill, contactId: 'them', persona: 'buurt', revealPreset: 'handle', shareRelease, pairCircleExists: false });
    expect(shareRelease).not.toHaveBeenCalled();
    expect(r.releaseShared).toBe(false);
  });
});

describe('reading the lens back for the header', () => {
  it('shows the row\'s persona and the level the row records', async () => {
    const { callSkill } = fakeSkills();
    const m = await contactLensModel({ callSkill, row: { webid: 'them', persona: 'buurt', revealPreset: 'full' } });
    expect(m.persona).toBe('buurt');
    expect(m.revealPreset).toBe('full');
  });

  it('a row that records no level: read from the disclosure for the pair circle', async () => {
    const pairId = PAIR;
    const ctx = {};
    for (const k of [...personaPresetKeys('handle'), ...personaPresetKeys('profile')]) ctx[k] = { enabled: true };
    const { callSkill } = fakeSkills({ perContext: { [pairId]: ctx }, pairs: { [PAIR]: ['me', 'them'] } });
    const m = await contactLensModel({ callSkill, row: { webid: 'them', persona: 'buurt' } });
    expect(m.persona).toBe('buurt');
    expect(m.revealPreset).toBe('profile');
  });

  it('a row that records no persona shows the default — the backfill\'s own proven value', async () => {
    const { callSkill } = fakeSkills();
    const m = await contactLensModel({ callSkill, row: { webid: 'them' } });
    expect(m.persona).toBe('default');
  });

  it('presetFromDisclosure: the highest tier whose keys are all enabled; nothing enabled = the floor', () => {
    const all = {};
    for (const p of ['handle', 'profile', 'full']) for (const k of personaPresetKeys(p)) all[k] = { enabled: true };
    // `full` adds no persona keys of its own, so it cannot be read back — the row records it instead
    expect(presetFromDisclosure(all)).toBe('profile');
    expect(presetFromDisclosure({})).toBe('handle');
  });
});

describe('the pair circle is the roster\'s own', () => {
  it('uses the pair roster\'s id function when the shell hands one in — the two can never disagree', async () => {
    const { callSkill, calls } = fakeSkills();
    await addContactAs({ callSkill, payload: card(), persona: 'buurt', revealPreset: 'handle', pairCircleIdOf: (w) => `pair-of-${w}` });
    const d = calls.filter((c) => c.op === 'setProfileDisclosure');
    expect(d.length).toBeGreaterThan(0);
    expect(d.every((c) => c.args.contextId === 'pair-of-as:buurt:them'), 'asked for the contact of that persona').toBe(true);
    expect(calls.some((c) => c.op === 'whoAmI')).toBe(false);
  });
});

describe('who you are in a contact thread (the persona button)', () => {
  it('the persona the row records, by its name; the default persona by the profile\'s name, never the word "You"', async () => {
    const { contactThreadSelf } = await import('../../src/v2/contactLens.js');
    const personas = [{ id: 'default', name: 'default' }, { id: 'werk', name: 'Werk' }];
    const t = (k) => k;
    expect(contactThreadSelf({ webid: 'w', persona: 'werk' }, personas, { t })).toEqual({ id: 'werk', name: 'Werk' });
    // phone walk 2026-12-05: "You are You here" for Tess (Fable's ruling: the profile's display name for the default)
    expect(contactThreadSelf({ webid: 'w' }, personas, { t, ownName: 'Tess' })).toEqual({ id: 'default', name: 'Tess' });
    expect(contactThreadSelf({ webid: 'w', persona: 'default' }, personas, { t, ownName: ' Tess ' })).toEqual({ id: 'default', name: 'Tess' });
    // a profile with no name at all yet: the word stays, as the one thing left to say
    expect(contactThreadSelf({ webid: 'w' }, personas, { t })).toEqual({ id: 'default', name: 'circle.switcher.you' });
  });

  it('the thread header reads the profile\'s name through the waist (both shells)', async () => {
    const { contactThreadSelfFor } = await import('../../src/v2/contactLens.js');
    const callSkill = async (app, op) => {
      if (app === 'agents' && op === 'listAgents') return { agents: [{ agentId: 'default', role: 'profile' }] };
      if (app === 'pinboard' && op === 'getMyProfile') return { entry: { displayName: 'Tess', handle: 'tess' } };
      return null;
    };
    expect(await contactThreadSelfFor({ callSkill, row: { webid: 'w' }, t: (k) => k })).toEqual({ id: 'default', name: 'Tess' });
  });

  it('a person who named themselves only when joining a circle is called by that name, not "You"', async () => {
    // the join's fold saves the name as the profile's handle; only the name card on Today sets the display name
    const { contactThreadSelfFor } = await import('../../src/v2/contactLens.js');
    const callSkill = async (app, op) => {
      if (app === 'agents' && op === 'listAgents') return { agents: [{ agentId: 'default', role: 'profile' }] };
      if (app === 'pinboard' && op === 'getMyProfile') return { entry: { displayName: null, handle: 'Fair' } };
      return null;
    };
    expect(await contactThreadSelfFor({ callSkill, row: { webid: 'w' }, t: (k) => k })).toEqual({ id: 'default', name: 'Fair' });
  });
});
