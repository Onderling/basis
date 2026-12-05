/**
 * NKN IS SWITCHED ON BY THE PERSON — and one reader says whether it is on for a persona now (decision 2026-12-03,
 * "NKN per persona, switched on by the person").
 *
 * NKN is off until the person switches it on: per contact for an hour, a day, a week or always; for "my own devices"
 * with the same periods; for the persona itself, always. A persona's NKN client runs only while one of those says on.
 * A choice is stored with its END TIME, so an expired period reads as off by itself, and the contact screen can say it
 * ended rather than show a switch that silently went dark.
 *
 * `isNknOnForPersona` is THE reader: the client's start and stop, the send gate and the contact screen ask it, never
 * their own copy. Every reason it can say "on" for sits in `NKN_ON_REASONS`; a later rule (on by itself when the device
 * has no connection point, an open invite made with no connection point) is ONE more row there, nothing else.
 *
 * The choices are this device's own, SEALED at rest (they say which contacts a person talks to over which route),
 * under one storage key: `{ [personaId]: { persona?, ownDevices?, contacts?: { [contactId]: choice }, invites?: { [inviteId]:
 * choice } } }`, where a choice is `{ period, until }` and `until` is null for always. An invite's choice is
 * `{ period: 'invite', until }`: it always has an end (the invite's own), and it is removed when the invite ends sooner.
 */
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { sealedKeyValue, shellContentSeal, jsonKv } from './localStoreSeal.js';

export const NKN_CHOICES_KEY = storageName('nknChoices');

/** The periods a person can pick, shortest first. */
export const NKN_PERIODS = Object.freeze(['hour', 'day', 'week', 'always']);

const HOUR_MS = 3600_000;
// the length of each named period (a unit table, not a tunable: the names say the lengths)
const PERIOD_MS = Object.freeze({ hour: HOUR_MS, day: 24 * HOUR_MS, week: 7 * 24 * HOUR_MS, always: null });

/** A period picked at `now` → the choice to store, `{ period, until }`; anything not a period → null. */
export function nknChoiceFrom(period, now = Date.now()) {
  if (!NKN_PERIODS.includes(period)) return null;
  const ms = PERIOD_MS[period];
  return { period, until: ms === null ? null : now + ms };
}

/** An invite's choice: not a period a person picks; it ends when the invite does. */
const INVITE_PERIOD = 'invite';

/** A stored value read strictly: a known period with an end that fits it, or nothing. */
function validChoice(c) {
  if (c && typeof c === 'object' && c.period === INVITE_PERIOD) {
    if (!Number.isFinite(c.until)) return null;
    // the invite's circle: where the device asks whether the invite is still open (it ends sooner when revoked or used)
    return { period: INVITE_PERIOD, until: c.until, ...(typeof c.circleId === 'string' && c.circleId ? { circleId: c.circleId } : {}) };
  }
  if (!c || typeof c !== 'object' || !NKN_PERIODS.includes(c.period)) return null;
  if (c.period === 'always') return c.until === null || c.until === undefined ? { period: 'always', until: null } : null;
  return Number.isFinite(c.until) ? { period: c.period, until: c.until } : null;
}

/**
 * How one choice reads at `now`: `on`, its period and end, and `ended` — true when a period was picked and has run out
 * (the screen says so). A missing or malformed value is off and not ended.
 * @returns {{on: boolean, period: string|null, until: number|null, ended: boolean}}
 */
export function nknChoiceView(choice, now = Date.now()) {
  const c = validChoice(choice);
  if (!c) return { on: false, period: null, until: null, ended: false };
  const on = c.until === null || now < c.until;
  return { on, period: c.period, until: c.until, ended: !on };
}

/**
 * Every reason the reader may say "on" for, in one table. Each row reads the persona's stored entry and gives the
 * choices that count for it. A new rule is a new row here.
 */
export const NKN_ON_REASONS = Object.freeze([
  // the persona itself: always (the setting has no shorter period)
  Object.freeze({ id: 'persona', choices: (entry) => [entry?.persona] }),
  // the person's own devices with no connection point between them
  Object.freeze({ id: 'ownDevices', choices: (entry) => [entry?.ownDevices] }),
  // any contact of the persona
  Object.freeze({ id: 'contact', choices: (entry) => Object.values(entry?.contacts && typeof entry.contacts === 'object' ? entry.contacts : {}) }),
  // an invite made with no connection point carries the persona's NKN address: on until that invite ends
  Object.freeze({ id: 'invite', choices: (entry) => Object.values(entry?.invites && typeof entry.invites === 'object' ? entry.invites : {}) }),
]);

/**
 * THE READER: is NKN on for this persona now? On while any reason has a choice that is on; `until` is the latest end
 * among them (null when one is "always", or when off); `because` names the reasons that hold. A not-known map (null:
 * read before the content key) reads as off.
 * @param {{personaId: string, choices: object|null, now?: number}} a
 * @returns {{on: boolean, until: number|null, because: string[]}}
 */
export function isNknOnForPersona({ personaId, choices, now = Date.now() } = {}) {
  const entry = choices && typeof choices === 'object' ? choices[personaId] : null;
  const because = [];
  let until = null;
  let forever = false;
  for (const reason of NKN_ON_REASONS) {
    let holds = false;
    for (const c of reason.choices(entry)) {
      const v = nknChoiceView(c, now);
      if (!v.on) continue;
      holds = true;
      if (v.until === null) forever = true;
      else if (until === null || v.until > until) until = v.until;
    }
    if (holds) because.push(reason.id);
  }
  if (!because.length) return { on: false, until: null, because };
  return { on: true, until: forever ? null : until, because };
}

/**
 * WHAT THE SCREENS SHOW for one persona: each switch as a view (`nknChoiceView`) and the reader's verdict, and whether
 * nobody can reach the person (no connection point and NKN off). One answer for the contact screen, Settings and the
 * plain words, through the household op; never a screen's own reading of the store. A not-known map (null) is `known:
 * false`: the screens say nothing rather than "off".
 * @param {{personaId: string, choices: object|null, hasConnectionPoint?: boolean, now?: number}} a
 */
export function nknChoicesView({ personaId, choices, hasConnectionPoint = false, now = Date.now() } = {}) {
  if (choices === null || choices === undefined) return { known: false, persona: null, ownDevices: null, contacts: {}, verdict: { on: false, until: null, because: [] }, nobodyCanReach: false };
  const entry = choices && typeof choices === 'object' ? (choices[personaId] ?? {}) : {};
  const contacts = {};
  for (const [id, c] of Object.entries(entry.contacts && typeof entry.contacts === 'object' ? entry.contacts : {})) contacts[id] = nknChoiceView(c, now);
  const verdict = isNknOnForPersona({ personaId, choices, now });
  return {
    known: true,
    persona: nknChoiceView(entry.persona, now),
    ownDevices: nknChoiceView(entry.ownDevices, now),
    contacts,
    verdict,
    nobodyCanReach: !hasConnectionPoint && !verdict.on,
  };
}

/**
 * The choices on this device. `io` is `{ getItem, setItem }` (sync or async), or a sealed key-value store. A read that
 * failed is not "all off": `read` gives null and a write writes nothing over the stored choices.
 */
export function makeNknChoiceStore(io) {
  const kv = jsonKv(io, { name: 'the NKN choices', kind: 'settings' });
  async function readOrThrow() {
    const v = await kv.getJson(NKN_CHOICES_KEY);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }
  async function read() {
    try { return await readOrThrow(); } catch { return null; }
  }
  // one change to one persona's entry; an empty entry is removed
  async function change(personaId, fn) {
    if (typeof personaId !== 'string' || !personaId) throw new Error('nknChoices: a persona id is needed');
    const all = await readOrThrow();   // not read: throws, nothing written over the choices
    const entry = { ...(all[personaId] ?? {}) };
    fn(entry);
    if (entry.contacts && !Object.keys(entry.contacts).length) delete entry.contacts;
    if (entry.invites && !Object.keys(entry.invites).length) delete entry.invites;
    if (Object.keys(entry).length) all[personaId] = entry; else delete all[personaId];
    await kv.setItem(NKN_CHOICES_KEY, JSON.stringify(all));
  }
  const pick = (period, now) => {
    if (period === null) return null;
    const c = nknChoiceFrom(period, now);
    if (!c) throw new Error(`nknChoices: not a period: ${String(period)}`);
    return c;
  };
  return {
    read,
    /** A contact's period (`hour` · `day` · `week` · `always`), or null to switch it off. */
    async setContact(personaId, contactId, period, now = Date.now()) {
      if (typeof contactId !== 'string' || !contactId) throw new Error('nknChoices: a contact id is needed');
      const c = pick(period, now);
      await change(personaId, (e) => {
        const contacts = { ...(e.contacts ?? {}) };
        if (c) contacts[contactId] = c; else delete contacts[contactId];
        e.contacts = contacts;
      });
    },
    /** "My own devices": a period, or null for off. */
    async setOwnDevices(personaId, period, now = Date.now()) {
      const c = pick(period, now);
      await change(personaId, (e) => { if (c) e.ownDevices = c; else delete e.ownDevices; });
    },
    /** An invite made with no connection point: NKN on for the persona until `until` (the invite's end); `circleId` is
     *  where the device asks whether the invite is still open. */
    async setInvite(personaId, inviteId, until, circleId = null) {
      if (typeof inviteId !== 'string' || !inviteId) throw new Error('nknChoices: an invite id is needed');
      if (!Number.isFinite(until)) throw new Error('nknChoices: an invite choice needs the invite\'s end');
      await change(personaId, (e) => { e.invites = { ...(e.invites ?? {}), [inviteId]: { period: INVITE_PERIOD, until, ...(typeof circleId === 'string' && circleId ? { circleId } : {}) } }; });
    },
    /** The invite ended before its time (revoked, or its one use done): its choice goes at once. */
    async removeInvite(personaId, inviteId) {
      await change(personaId, (e) => { if (e.invites) { const rest = { ...e.invites }; delete rest[inviteId]; e.invites = rest; } });
    },
    /** The persona itself: always on, or off. */
    async setPersona(personaId, on, now = Date.now()) {
      await change(personaId, (e) => { if (on) e.persona = nknChoiceFrom('always', now); else delete e.persona; });
    },
  };
}

/**
 * The NKN choices, SEALED at rest, over localStorage (web) or AsyncStorage (phone). A read before the content key gives
 * null (not known: the reader says off); a write before the key waits for it.
 */
export function sealedNknChoiceStore(storage) {
  const store = makeNknChoiceStore(sealedKeyValue(storage, { name: 'NKN choices', strict: true, waitForKey: true, resealAtStart: [NKN_CHOICES_KEY], kind: 'settings' }));
  return { ...store, read: async () => (shellContentSeal() ? store.read() : null) };
}
