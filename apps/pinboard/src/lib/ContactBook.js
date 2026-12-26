/**
 * ContactBook — the person's 1:1 contacts, as `contact` rows on their OWN-DEVICES store.
 *
 * One row per (self, contact): the self is the persona a contact is filed under (the one whose release their pair
 * roster carries, `persona` on the row; none recorded reads as the general persona), the row's id is
 * `<selfId>:<webid>`, and it is written AS that self, so it rides that self's own-devices lane only and reaches only
 * the devices that hold that self. No row names another self. Re-filing a contact under another self is the old self's
 * row deleted (the delete rides the old self's lane: its devices drop it) and a new row written as the new self.
 *
 * The row's field-sets that a person's devices change independently (the hidden mark, the persona and level, the
 * identity link, the delete mark) merge per set by their own times between the devices (the contact type's
 * `field-clock` declaration in `@onderling/item-types`); the rest of a row is last-writer-wins.
 *
 * Design choices kept from the MemberMap book it replaces:
 * - Contacts are per-WebID; `addContact` is upsert-shaped (a second add updates fields).
 * - No removal on the person's word: hiding (`setHidden`) is the act.
 * - Asymmetric and local-only: my trust level and my tags for Bob are mine; Bob is not told.
 *
 * The host injects the store and which self a row is written as; standalone (tests) both default to an in-memory store
 * and one self.
 */

import { REVEAL_PRESETS } from '@onderling/agent-registry';
import { isKnownRole } from '@onderling/core';
import { movedFromMark } from './movedFromMark.js';
import { isChannel, channelOfWebid } from '@onderling/item-types';

const VALID_TRUST = new Set(['bekend', 'vertrouwd']);
const TYPE = 'contact';

/** The fields a contact row keeps — named here or dropped (the MemberMap whitelist's lesson). */
const FIELDS = Object.freeze([
  'webid', 'handle', 'displayName', 'avatarUrl', 'persona', 'revealPreset', 'personaAt', 'movedFrom', 'deletedAt', 'stableId',
  'pubKey', 'peerAddr', 'points', 'serves', 'bot', 'linkedRow', 'linkedRoot', 'linkedAt', 'personKey', 'pairCircleId',
  'channel', 'role', 'trustLevel', 'tags', 'shareLocation', 'allowAutomatching', 'hidden', 'hiddenAt', 'label',
  'externalIds', 'linkToken', 'nknAddr',
]);

/** A row as the book reads it: every field present, defaults as the MemberMap book gave them. */
function normalise(r = {}) {
  return {
    webid:        r.webid,
    handle:       r.handle ?? null,
    displayName:  r.displayName ?? null,
    avatarUrl:    r.avatarUrl ?? null,
    persona:      r.persona ?? null,
    revealPreset: typeof r.revealPreset === 'string' ? r.revealPreset : null,
    personaAt:    Number.isFinite(r.personaAt) ? r.personaAt : null,
    movedFrom:    typeof r.movedFrom === 'string' && r.movedFrom ? r.movedFrom : null,   // whose contact it was before `personaAt`, as a mark (`movedFromMark`)
    deletedAt:    Number.isFinite(r.deletedAt) ? r.deletedAt : null,
    stableId:     r.stableId ?? null,
    pubKey:       r.pubKey ?? null,
    peerAddr:     r.peerAddr ?? null,
    points:       Array.isArray(r.points) ? r.points : [],
    serves:       r.serves ?? null,
    bot:          r.bot === true,
    linkedRow:    r.linkedRow ?? null,
    linkedRoot:   r.linkedRoot ?? null,
    linkedAt:     Number.isFinite(r.linkedAt) ? r.linkedAt : null,
    personKey:    r.personKey ?? null,
    pairCircleId: r.pairCircleId ?? null,
    channel:      r.channel ?? null,
    role:         r.role ?? null,
    trustLevel:   VALID_TRUST.has(r.trustLevel) ? r.trustLevel : null,
    tags:         Array.isArray(r.tags) ? r.tags.map(String) : [],
    shareLocation:     r.shareLocation === true,
    allowAutomatching: r.allowAutomatching !== false,
    hidden:       r.hidden === true,
    hiddenAt:     Number.isFinite(r.hiddenAt) ? r.hiddenAt : null,
    label:        r.label ?? null,
    externalIds:  r.externalIds ?? null,
    linkToken:    typeof r.linkToken === 'string' && r.linkToken ? r.linkToken : null,
    // the NKN address their card named and proved (contactCard.js): where a line to them goes over NKN
    nknAddr:      typeof r.nknAddr === 'string' && r.nknAddr ? r.nknAddr : null,
    relation:     'contact',
  };
}

const pick = (o) => Object.fromEntries(FIELDS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/**
 * @param {object} [args]
 * @param {() => Promise<{put: Function, get: Function, delete: Function, listByType: Function}>} [args.store]
 *   the own-devices store (the host's); in memory when absent
 * @param {(persona: string|null) => ({id: string, writer: string}|null)} [args.selfFor]
 *   which self a row filed under `persona` is written as: its id (the row id's prefix) and its webid (`createdBy`);
 *   null when this device does not hold that self
 */
export function createContactBook({ store = null, selfFor = null } = {}) {
  let memory = null;
  const getStore = async () => {
    if (typeof store === 'function') return store();
    if (!memory) {
      const { createCircleStores, memoryDataSource } = await import('@onderling/item-store');
      memory = createCircleStores({ dataSource: memoryDataSource(), rootPrefix: 'mem://own/' }).getStore('own-devices');
    }
    return memory;
  };
  const self = (persona) => (typeof selfFor === 'function' ? selfFor(persona) : { id: 'default', writer: 'me' });
  const idOf = (selfId, webid) => `${selfId}:${webid}`;

  const selfIdOf = (persona) => self(persona ?? null)?.id ?? null;
  /**
   * The row of a person, raw. A PERSON TWO PERSONAS KNOW IS TWO CONTACTS: `persona` names whose, and then only that
   * self's row answers. Not named: the one row there is; of several the general persona's, and null when it has none
   * (which of the others is meant is not for the book to guess).
   */
  async function rowOf(webid, persona = null) {
    const st = await getStore();
    const rows = ((await st.listByType?.(TYPE)) ?? []).filter((r) => r?.webid === webid);
    if (!persona && rows.length <= 1) return rows[0] ?? null;
    const id = selfIdOf(persona);
    return rows.find((r) => id && r.id === idOf(id, webid)) ?? null;
  }
  const read = async (webid, { persona = null } = {}) => { const r = await rowOf(webid, persona); return r ? normalise(r) : null; };

  /** Whether any self here has this person. */
  const held = async (webid) => ((await (await getStore()).listByType?.(TYPE)) ?? []).some((r) => r?.webid === webid);

  /** Write `fields` into the row of `webid` that `persona` has (not named: `rowOf`'s one). `refile`: the row goes to the
   *  self `fields.persona` names. */
  async function write(webid, fields, { persona = null, refile = false } = {}) {
    const st = await getStore();
    const before = await rowOf(webid, persona);
    if (!before && !persona && (await held(webid))) throw new Error('contacts: persona needed, more than one has this contact');
    if (refile && selfIdOf(fields.persona) !== selfIdOf(before?.persona) && (await rowOf(webid, fields.persona))) throw new Error('contacts: already a contact there');
    // a null clears the field: the row keeps no null (the type's fields are typed; an absent field is the cleared one,
    // which the field-clock merge carries as such)
    const next = Object.fromEntries(Object.entries({ ...(before ? pick(before) : {}), ...pick(fields), webid }).filter(([, v]) => v !== null));
    const to = self(next.persona ?? null);
    if (!to) throw new Error(`contacts: no self here for persona ${next.persona}`);
    const id = idOf(to.id, webid);
    if (before && before.id !== id) await st.delete(before.id);   // re-filed: the old self's row goes, on its lane
    const kept = before && before.id === id ? { createdAt: before.createdAt, createdBy: before.createdBy } : {};
    const row = await st.put({ ...kept, type: TYPE, id, ...next }, { by: to.writer });
    return normalise(row);
  }

  // ONE WRITE AT A TIME PER CONTACT (each reads the row the one before it wrote)
  const turns = new Map();
  const inTurn = (fn) => (webid, ...rest) => {
    const key = typeof webid === 'object' && webid ? webid.webid : webid;
    const prev = turns.get(key) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(() => fn(webid, ...rest));
    const settled = run.catch(() => {});
    turns.set(key, settled);
    settled.then(() => { if (turns.get(key) === settled) turns.delete(key); });
    return run;
  };

  /**
   * Upsert a contact. A person admitted through a keyless door is ONE row, keyed by their door-shaped webid; a re-add
   * that does not name the door or the role keeps them.
   */
  async function addContact(args, { self: asSelf = null } = {}) {   // `self`: whose contact, when the row is to name none (the general persona's)
    if (!args?.webid) throw new TypeError('addContact: webid required');
    if (args.channel !== undefined && args.channel !== null && !isChannel(args.channel)) {
      throw new TypeError(`addContact: unknown channel '${args.channel}'`);
    }
    if (args.role !== undefined && args.role !== null && !isKnownRole(args.role)) {
      throw new TypeError(`addContact: unknown role '${args.role}'`);
    }
    const fields = { ...args };
    if (args.trustLevel !== undefined) fields.trustLevel = VALID_TRUST.has(args.trustLevel) ? args.trustLevel : null;
    // a persona named: that self's own contact, beside another self's; not named: the one there is, updated
    return write(args.webid, fields, { persona: args.persona ?? asSelf });
  }

  async function setTrustLevel(webid, level, { persona = null } = {}) {
    if (!VALID_TRUST.has(level) && level !== null) throw new TypeError(`setTrustLevel: invalid level '${level}'`);
    if (!(await rowOf(webid, persona))) throw new Error('setTrustLevel: contact not found');
    return write(webid, { trustLevel: level }, { persona });
  }

  /**
   * Hide or show a contact in Contacten — a mark on the book row, never on the roster or the thread. A webid the book
   * does not hold yet gets a placeholder row (`{ webid, pubKey: webid }`; a door-shaped webid names its door instead and
   * stays keyless). `hiddenAt` orders the marks between a person's devices (the field-clock merge, newest wins).
   */
  async function setHidden(webid, hidden, hiddenAt = Date.now(), { deleted = false, deletedAt = null, persona = null } = {}) {
    if (!webid) throw new TypeError('setHidden: webid required');
    if (typeof hidden !== 'boolean') throw new TypeError('setHidden: hidden must be boolean');
    if (!Number.isFinite(hiddenAt)) throw new TypeError('setHidden: hiddenAt must be a time');
    const door = channelOfWebid(webid);
    const placeholder = (await rowOf(webid, persona)) ? {} : { ...(persona ? { persona } : {}), ...(door ? { channel: door } : { pubKey: webid }) };
    // a DELETE is a hide that also left the pair circle: `deletedAt` stays on the row after a return
    const del = Number.isFinite(deletedAt) ? { deletedAt } : (deleted === true && hidden ? { deletedAt: hiddenAt } : {});
    return write(webid, { ...placeholder, hidden, hiddenAt, ...del }, { persona });
  }

  /**
   * Change what a contact sees of you: the persona their pair roster carries a release of, and the level it discloses
   * to them. A change of persona RE-FILES the contact under that persona's self (its row moves to that self's lane).
   */
  async function setPersona(webid, persona, { revealPreset = null, personaAt = Date.now(), from = null } = {}) {
    if (!webid) throw new TypeError('setPersona: webid required');
    if (typeof persona !== 'string' || !persona.trim()) throw new TypeError('setPersona: persona required');
    if (revealPreset !== null && !REVEAL_PRESETS.includes(revealPreset)) throw new TypeError(`setPersona: invalid level '${revealPreset}'`);
    if (!Number.isFinite(personaAt)) throw new TypeError('setPersona: personaAt must be a time');
    const row = await rowOf(webid, from);
    if (!row) throw new Error('setPersona: contact not found');
    const moved = selfIdOf(row.persona) !== selfIdOf(persona.trim()) ? { movedFrom: movedFromMark(row.persona, webid, personaAt) } : {};
    return write(webid, { persona: persona.trim(), ...moved, ...(revealPreset ? { revealPreset } : {}), personaAt }, { persona: from, refile: true });
  }

  async function setTags(webid, tags, { persona = null } = {}) {
    if (!Array.isArray(tags)) throw new TypeError('setTags: tags array required');
    if (!(await rowOf(webid, persona))) throw new Error('setTags: contact not found');
    return write(webid, { tags: tags.map(String) }, { persona });
  }

  /** Set one of the per-contact boolean flags. */
  async function setFlag(webid, flag, value, { persona = null } = {}) {
    const allowed = new Set(['shareLocation', 'allowAutomatching']);
    if (!allowed.has(flag)) throw new TypeError(`setFlag: invalid flag '${flag}'`);
    if (typeof value !== 'boolean') throw new TypeError('setFlag: value must be boolean');
    if (!(await rowOf(webid, persona))) throw new Error('setFlag: contact not found');
    return write(webid, { [flag]: value }, { persona });
  }

  /** Every contact this device holds: one per (self, person), `persona` naming whose. */
  async function listContacts() {
    return ((await (await getStore()).listByType?.(TYPE)) ?? []).filter((r) => r?.webid).map(normalise);
  }

  async function listContactsByTag(tag) {
    return (await listContacts()).filter((m) => m.tags.includes(tag));
  }

  async function listContactsByMinTrust(minTrust) {
    if (!VALID_TRUST.has(minTrust)) throw new TypeError(`listContactsByMinTrust: invalid minTrust '${minTrust}'`);
    const all = await listContacts();
    if (minTrust === 'bekend') return all.filter((m) => m.trustLevel === 'bekend' || m.trustLevel === 'vertrouwd');
    return all.filter((m) => m.trustLevel === 'vertrouwd');
  }

  return {
    // contact CRUD — the writers one at a time per contact
    addContact:    inTurn(addContact),
    setTrustLevel: inTurn(setTrustLevel),
    setHidden:     inTurn(setHidden),
    setPersona:    inTurn(setPersona),
    setTags:       inTurn(setTags),
    setFlag:       inTurn(setFlag),
    /** The shared link's token left with the first turn to this contact: the row keeps it no longer. */
    clearLinkToken: inTurn(async (webid, { persona = null } = {}) => ((await rowOf(webid, persona))?.linkToken ? write(webid, { linkToken: null }, { persona }) : read(webid, { persona }))),
    /** The contact a webid is (`{persona}`: that self's), or null — the one read of a single row. */
    get:           read,
    listContacts,
    listContactsByTag,
    listContactsByMinTrust,
    /** The own-devices store the book writes to (the host's, or its in-memory one standalone): the store the message
     *  requests share, so a request and the contact it becomes live side by side. */
    ownStore:      getStore,
  };
}

/**
 * THE ONE-TIME MOVE of the old contact book: a contact used to be a MemberMap entry marked `relation: 'contact'` (on a
 * box, the household bot's admitted people among them). Each such entry is written once into the book, as the self it is
 * filed under, and stops being a contact in the map (`group-member`: the marker, so a later boot moves nothing; the entry
 * itself stays for the rosters that read it). An entry filed under a self this device does not hold stays as it was.
 * Remove in the release after next, with the MemberMap.
 * @returns {Promise<{moved: number, kept: number}>}
 */
export async function moveContactsFromMemberMap({ members, contacts }) {
  let moved = 0; let kept = 0;
  for (const m of (await members?.list?.()) ?? []) {
    if (m?.relation !== 'contact' || !m.webid) continue;
    try {
      if (!(await contacts.get(m.webid))) {
        const { relation: _relation, ...fields } = m;
        await contacts.addContact(fields);
      }
      await members.addMember({ ...m, relation: 'group-member' });
      moved += 1;
    } catch { kept += 1; }
  }
  return { moved, kept };
}
