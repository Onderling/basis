/**
 * contactsSource — the roster behind the Contacten tab (feedback-extension).
 *
 * Maps the agent's `PeerGraph` records into plain roster rows the contacts
 * screen renders, on BOTH web and mobile (pure: no DOM/RN). A "contact" here is
 * any known peer — a person (native) or a bot/agent (a2a/hybrid). Each row
 * carries what the roster + the DM thread need: a stable id, a display name, the
 * bot flag + skill count (so the registry's commands can be surfaced in that
 * thread), reachability, and the addresses to reach it:
 *   - `peerAddr` (the native pubKey) → the conversational channel over sa.peer
 *     (mdns/relay/nkn) — journey A;
 *   `url` (the A2A base URL) → the HTTP A2A path (skill dispatch) for a
 *     URL-only agent with no peer address.
 */
import { contactIdOf, contactParts } from './contactId.js';
import { loadPersonas } from '../core/wizards/joinGroupState.js';
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { isPairCircleId } from './pairCircleId.js';
import { personLabel, isKeyLike, loadOwnName } from './personLabel.js';
import { sealedKeyValue, jsonKv } from './localStoreSeal.js';
import { isCircleAddressRecord } from './circleAddressPeers.js';
import { feedbackTarget } from './feedbackContact.js';

/** A peer is a bot/agent when it's an A2A/hybrid agent or exposes skills. */
function isBot(peer) {
  if (!peer) return false;
  if (peer.type === 'a2a' || peer.type === 'hybrid') return true;
  return Array.isArray(peer.skills) && peer.skills.length > 0;
}

/** One roster row from a PeerGraph record. */
export function peerToContactRow(peer) {
  if (!peer) return null;
  const contactId = peer.pubKey ?? peer.url;
  if (!contactId) return null;
  return {
    contactId,
    name:       peer.name ?? peer.label ?? contactId,
    isBot:      isBot(peer),
    skillCount: Array.isArray(peer.skills) ? peer.skills.length : 0,
    reachable:  peer.reachable !== false,
    peerAddr:   peer.pubKey ?? null,   // native address → sa.peer conversational channel
    redact:     peer.redact ?? null,   // the contact's declared pre-send floor (see presendFloor.js)
    url:        peer.url ?? null,      // A2A base URL → HTTP task path
  };
}

/**
 * The book's rows out of a `listContacts` reply, WHOLE. The waist answers with both `contacts` (the book's rows as
 * stored) and `items` (the chat projection — id, label, handle, trust, peerAddr, personKey, pairCircleId, and not
 * `persona`, `revealPreset`, `hidden` or `deletedAt`). A programmatic reader wants the rows: reading `items` first
 * made every row look persona-less, and the pair roster founded every pair circle with no release (2026-09-24).
 * `items` is read only when a reply has nothing else.
 */
export function bookRowsOf(reply) {
  if (Array.isArray(reply?.contacts)) return reply.contacts;
  if (Array.isArray(reply?.items)) return reply.items;
  return [];
}

/**
 * One roster row from a pinboard ContactBook entry (S1 #2 — member directory).
 * Pinboard's `listContacts` returns MemberMap entries (`relation:'contact'`) with a
 * webid + pubKey + displayName/handle + trustLevel + tags. These are PEOPLE the
 * user added; they merge into the same Contacten roster as the PeerGraph bots.
 *
 * @param {object} c  a pinboard ContactBook member entry
 * @returns {object|null}
 */
export function pinboardContactToRow(c) {
  if (!c) return null;
  const person = c.webid ?? c.pubKey;
  if (!person) return null;
  const contactId = contactIdOf(person, c.persona);   // whose contact, and who: a person two personas know is two rows
  return {
    contactId,
    webid:      person,
    name:       c.displayName ?? c.handle ?? person,
    isBot:      false,
    skillCount: 0,
    reachable:  c.reachable !== false,
    // WHERE THEY ARE WRITTEN TO: the address the card names (`peerAddr` — the person's profile address, which
    // every device of theirs registers on the relay), and only for a book entry without one the `pubKey` — the
    // mesh-era shape, where a contact's key WAS its address. A card from an ENROLLED device carries that device's
    // own delegation key as `pubKey`, which is no address anywhere; taking it first sent every message to the
    // seeded alpha contact to a key nobody held (2026-09-18: "sealed to the device only", a HI never answered).
    peerAddr:   c.peerAddr ?? c.pubKey ?? null,
    url:        null,
    source:     'contact',                       // marks a ContactBook person (vs a discovered peer)
    trustLevel: c.trustLevel ?? null,            // 'bekend' | 'vertrouwd' | null
    tags:       Array.isArray(c.tags) ? c.tags : [],
    // The pair roster (L105): once it exists the row says "verbonden"; before, nothing.
    pairCircleId: typeof c.pairCircleId === 'string' && c.pairCircleId ? c.pairCircleId : null,
    // Hidden (L106): the person took this contact out of their sight. The row stays — their circles, the thread and
    // the pair roster untouched — Contacten folds it away, and their next message brings them back.
    hidden:     c.hidden === true,
    // HOW THEY CAN BE REACHED, as their card said: the connection points, and the NKN address it proved. The thread asks
    // to switch NKN on for a contact whose card names NKN only (`contactNkn.js`).
    points:     Array.isArray(c.points) ? c.points.filter((p) => typeof p === 'string' && p) : [],
    // which of you this contact knows (`contactPersona.js`): NKN for them is that persona's switch
    ...(typeof c.persona === 'string' && c.persona ? { persona: c.persona } : {}),
    ...(typeof c.nknAddr === 'string' && c.nknAddr ? { nknAddr: c.nknAddr } : {}),
    // …and when the person DELETED them (L114: hidden + the pair circle left) — the return marker reads it
    ...(Number.isFinite(c.deletedAt) ? { deletedAt: c.deletedAt } : {}),
  };
}

/**
 * A contact's trust level → its locale word. The book stores the Dutch enum (`bekend`/`vertrouwd`); the chat shell's
 * English one (`known`/`trusted`) reaches a row too — both read as the same word, never as a raw value.
 */
const TRUST_WORD = Object.freeze({ bekend: 'bekend', known: 'bekend', vertrouwd: 'vertrouwd', trusted: 'vertrouwd' });
export function trustWordKey(level) {
  const k = TRUST_WORD[level];
  return k ? `circle.contacts.trust.${k}` : null;
}

/**
 * The line under a contact's name, in words — the same on both shells: bot · skills, or the person's trust; connected;
 * their tags; offline.
 * @param {object} c   a roster row (`loadContactRoster`)
 * @param {(k: string, v?: object) => string} t
 * @returns {string}
 */
export function contactRowMeta(c, t) {
  const bits = [];
  if (c?.isBot) bits.push(t('circle.contacts.bot'));
  if (c?.isBot && c.skillCount > 0) bits.push(t('circle.contacts.skills', { count: c.skillCount }));
  const trust = !c?.isBot ? trustWordKey(c?.trustLevel) : null;
  if (trust) bits.push(t(trust));
  if (c?.pairCircleId) bits.push(t('circle.contacts.connected'));   // the pair roster exists
  if (!c?.isBot && Array.isArray(c?.tags) && c.tags.length) bits.push(c.tags.join(', '));
  if (c && !c.reachable) bits.push(t('circle.contacts.offline'));
  // one side refuses the other's Basis version (the wire refusal): said on the row, in words, while it stands
  const wireKey = WIRE_ROW_WORDS[c?.wireRefusal?.side];
  if (wireKey) bits.push(t(wireKey, { name: c?.name ?? '' }));
  // …or their Basis answered it could not receive something this device sent (an older build: notUnderstood.js)
  else if (Array.isArray(c?.notUnderstood) && c.notUnderstood.length) bits.push(t('circle.contacts.not_understood', { name: c?.name ?? '' }));
  return bits.join(' · ');
}

/** The wire refusal's side → the words on that contact's row: this device older, or theirs. */
export const WIRE_ROW_WORDS = Object.freeze({
  'they-refused': 'circle.contacts.wire_older',
  'we-refused': 'circle.contacts.wire_peer_older',
});

/**
 * Stamp each row with what this start knows about its peer's Basis version, at the address a send would go to (`writeTo`)
 * or its own: the wire refusal that stands (`agent.wireRefusal`), and the subtypes it answered it could not receive
 * (`agent.notUnderstoodBy`). A row with neither is returned unchanged.
 * @param {Array<object>} rows
 * @param {{wireRefusal?: Function, notUnderstoodBy?: Function}|null} agent
 */
export function withPeerNotices(rows = [], agent = null) {
  const wireOf = typeof agent?.wireRefusal === 'function' ? (a) => agent.wireRefusal(a) : null;
  const nuOf = typeof agent?.notUnderstoodBy === 'function' ? (a) => agent.notUnderstoodBy(a) : null;
  if (!wireOf && !nuOf) return rows;
  return rows.map((r) => {
    let wire = null;
    let nu = [];
    for (const a of [r?.writeTo?.peerAddr, r?.peerAddr]) {
      if (typeof a !== 'string' || !a) continue;
      if (!wire && wireOf) { try { wire = wireOf(a) ?? null; } catch { wire = null; } }
      if (!nu.length && nuOf) { try { const got = nuOf(a); nu = Array.isArray(got) ? got : []; } catch { nu = []; } }
    }
    if (!wire && !nu.length) return r;
    return { ...r, ...(wire ? { wireRefusal: wire } : {}), ...(nu.length ? { notUnderstood: nu } : {}) };
  });
}

/**
 * The roster in two: what Contacten lists, and what it folds away at the bottom ("verborgen (n)"). A bot is never
 * hidden here (a bot is removed, not hidden — a different act with a different word).
 * @param {Array<object>} rows
 * @returns {{ shown: Array<object>, hidden: Array<object> }}
 */
export function splitShownHidden(rows = []) {
  const shown = []; const hidden = [];
  for (const r of rows ?? []) { if (r?.hidden === true && !r.isBot) hidden.push(r); else shown.push(r); }
  return { shown, hidden };
}

/** Bots first, then people; alphabetical within each. Deterministic ordering. */
function sortContactRows(rows) {
  rows.sort((a, b) => {
    if (a.isBot !== b.isBot) return a.isBot ? -1 : 1;     // bots first
    return String(a.name).localeCompare(String(b.name));
  });
  return rows;
}

/**
 * Merge the PeerGraph roster (bots + discovered peers) with the pinboard ContactBook
 * (added people), de-duped by `contactId` (the PeerGraph entry wins so a bot's
 * skills survive). One unified Contacten roster — the S1 #2 reconciliation.
 *
 * @param {Array<object>} peerRows   from `listContacts(peerGraph)`
 * @param {Array<object>} pinboardRows  from pinboard `listContacts` → `pinboardContactToRow`
 * @param {string[]} [threadIds]  the contact ids this device has a thread under: the graph knows a person, not whose
 *   contact they are, so someone who wrote to a persona and is in no book has the row of that thread
 * @returns {Array<object>}
 */
export function mergeContacts(peerRows = [], pinboardRows = [], threadIds = []) {
  const byId = new Map();
  const ofPerson = new Map();   // the person → the ids of their rows
  const add = (id) => { const { webid } = contactParts(id); ofPerson.set(webid, (ofPerson.get(webid) ?? new Set()).add(id)); };
  for (const r of pinboardRows) if (r?.contactId) { byId.set(r.contactId, r); add(r.contactId); }
  for (const id of threadIds) if (id) add(id);
  const rows = peerRows.filter((r) => r?.contactId).flatMap((r) => [...(ofPerson.get(r.contactId) ?? [r.contactId])].map((id) => {
    const { webid, persona } = contactParts(id);
    return { ...r, contactId: id, ...(persona ? { webid, persona, ...(r.name === webid ? { name: webid } : {}) } : {}) };
  }));
  for (const r of rows) {
    // peer wins — but what only the contact book knows (the trust level, the pair roster) rides along, and so
    // does the NAME when the graph has none: a peer row that only knows the address names itself by it, and
    // letting that win renamed the seeded contact to a key the moment a first message put them in the graph
    // (2026-09-19: "Wilfred is gone, a random-string contact instead").
    const book = byId.get(r.contactId);
    const nameless = !r.name || r.name === personOf(r) || r.name === r.peerAddr;
    byId.set(r.contactId, book ? {
      ...r,
      ...(nameless && book.name && book.name !== personOf(book) ? { name: book.name } : {}),
      ...(book.trustLevel && !r.trustLevel ? { trustLevel: book.trustLevel } : {}),
      ...(book.pairCircleId ? { pairCircleId: book.pairCircleId } : {}),
      // WHAT THE CARD SAID: how they are reached (its points, the NKN address it proved), which of you they know, and the
      // person's own tags. The graph never knows these; a co-member in the graph lost them and with them the thread's
      // "NKN for this person" (phone walk 2026-12-06).
      ...(Array.isArray(book.points) && book.points.length ? { points: book.points } : {}),
      ...(typeof book.nknAddr === 'string' && book.nknAddr ? { nknAddr: book.nknAddr } : {}),
      ...(typeof book.persona === 'string' && book.persona ? { persona: book.persona } : {}),
      ...(Array.isArray(book.tags) && book.tags.length ? { tags: book.tags } : {}),
      // the hidden mark is the book's alone — a graph row (a greeting, a first message) never un-hides what the person
      // hid — and a row the book knows says so (`source`), which is what makes it hideable at all
      source: 'contact',
      hidden: book.hidden === true,
      ...(Number.isFinite(book.deletedAt) ? { deletedAt: book.deletedAt } : {}),
    } : r);
  }
  return sortContactRows([...byId.values()]);
}

/**
 * List the contact roster from a PeerGraph. Bots first (the actionable ones for
 * journey A), then by name; deterministic so the screen doesn't reshuffle on
 * every refresh.
 *
 * A PER-CIRCLE ADDRESS IS NOT A CONTACT. Every send populates the graph with the address it reached —
 * including a member's per-circle address, which the circle fan reaches constantly — so without this
 * the roster showed a member twice: once as themselves, once as a raw key that is where they are
 * reached in one circle. A direct message to that second row is signed as the person and refused on
 * arrival as a member's canonical key inside a circle (by design), and which of the two rows sorted
 * first depended on the key bytes — the "flaky DM" of 2026-09-10/13 in `two-relays.spec.js` STEP4,
 * seen in the trace as `refused a validly-signed envelope … canonical identity`. The shell hands in
 * the device's own address→person read (`agent.identityOfAddress`, the one place that links a
 * person's per-circle addresses back to one person — Frits, 2026-09-03: a surface that names a person
 * keys on it); an address that resolves to someone else is skipped. That answer goes when the circle is left or the
 * member moves to another address, so the record says it too (`circleAddressPeers.js`) and is skipped for good.
 *
 * I AM NOT MY OWN CONTACT (2026-09-19). The graph also collects the addresses MY OWN DEVICES speak as: the person-key
 * address every device of mine shares (the box greets the phone with it on enrol; the carried turns ride it), the
 * static profile key, a sibling's per-circle address the fan reaches. None resolves to a roster member — a person
 * is not on their own rosters as an alias — so each was a nameless row named by its key, sorted by key bytes.
 * Measured in the feedback walk: the maker's own person address was the FIRST person row on the maker's Contacten,
 * and an answer sent to it went nowhere; Frits' phone: "a random string named contact". The shell hands in what the
 * device knows itself as (`ownAddresses`); an address in that set is skipped.
 *
 * @param {{ all: () => Promise<object[]> } | null} peerGraph  the agent's `peers`
 * @param {object} [opts]
 * @param {(address: string) => string|null} [opts.identityOf]  the person behind an address (itself, or null, when it is nobody's alias)
 * @param {() => (Array<string>|Promise<Array<string>>)} [opts.ownAddresses]  every address this person's devices speak as (person, profile, per-circle)
 * @returns {Promise<Array<object>>}
 */
export async function listContacts(peerGraph, { identityOf = null, ownAddresses = null } = {}) {
  if (!peerGraph || typeof peerGraph.all !== 'function') return [];
  let peers = [];
  try { peers = await peerGraph.all(); } catch { return []; }
  const isAlias = (peer) => {
    if (typeof identityOf !== 'function' || typeof peer?.pubKey !== 'string') return false;
    try { const owner = identityOf(peer.pubKey); return typeof owner === 'string' && owner !== '' && owner !== peer.pubKey; }
    catch { return false; }
  };
  let mine = new Set();
  if (typeof ownAddresses === 'function') { try { mine = new Set(((await ownAddresses()) ?? []).filter((a) => typeof a === 'string' && a)); } catch { mine = new Set(); } }
  const isMe = (peer) => mine.has(peer?.pubKey) || mine.has(peer?.url);
  const rows = peers.filter((p) => !isMe(p) && !isCircleAddressRecord(p) && !isAlias(p)).map(peerToContactRow).filter(Boolean);
  return sortContactRows(rows);
}

/**
 * THE BOOK READS THE ROSTER (2026-09-21). A contact with a pair roster on this device is named by what THEY SAID on
 * it — their `member-props` on the pair circle's membership lane (displayName, then handle), folded on every device
 * like the rest of the roster — and by the card only where the roster says nothing yet (the first exchange, or a
 * contact from before the lane). The card was a name's only road before, so a rename never reached a contact who
 * already had one; the lane is the road now, and this is where the book reads it. Every device of the person is in
 * every pair circle since the siblings follow a circle, so the laptop reads the same roster the box does.
 *
 * A bot is never renamed (its name is the registry's); a roster that cannot be read leaves the row as it was.
 *
 * @param {Array<object>} rows  merged Contacten rows (`pairCircleId` from the book)
 * @param {object} [opts]
 * @param {(circleId: string, webid: string) => Promise<object|null>} [opts.rosterRow]  the folded member row on that circle
 * @returns {Promise<Array<object>>}  the rows, re-sorted on what is painted
 */
export async function nameContactsFromRosters(rows = [], { rosterRow = null } = {}) {
  if (typeof rosterRow !== 'function') return rows;
  const named = await Promise.all(rows.map(async (r) => {
    if (!r || r.isBot || typeof r.pairCircleId !== 'string' || !r.pairCircleId) return r;
    let m = null;
    try { m = await rosterRow(r.pairCircleId, personOf(r)); } catch { m = null; }
    const said = m?.said && typeof m.said === 'object' ? m.said : null;
    const name = (typeof said?.displayName === 'string' && said.displayName) ? said.displayName
      : (typeof said?.handle === 'string' && said.handle) ? said.handle : null;
    // …and their FACE, from the release on the pair circle. A contact's picture is a persona attribute they
    // disclosed to THIS pair circle, re-sealed for it — so its presence on the row is already the permission,
    // and it reaches this device exactly the way their name does.
    const face = said?.personaProperties?.profilePicture ?? null;
    if (!name && !face) return r;
    return { ...r, ...(name ? { name, namedBy: 'roster' } : {}), ...(face ? { face } : {}) };
  }));
  return sortContactRows(named);
}

/**
 * A PERSON MET IN A CIRCLE YOU SHARE is named by the handle they use there. A row reaches Contacten from the peer graph
 * when someone in one of your circles talks to you, and only a PAIR circle used to name it — so a co-member showed as
 * their address in the list and in the thread title. Only rows still called by their address are touched; only the
 * HANDLE travels (what anyone in that circle sees), never a name they released to that circle.
 * Pair rosters are skipped: their handle is derived, never a name (2026-09-21).
 *
 * @param {object[]} rows
 * @param {{ circleIds?: () => Promise<string[]>, membersOf?: (circleId: string) => Promise<object[]> }} [o]
 */
export async function nameCoMembersFromCircles(rows = [], { circleIds = null, membersOf = null } = {}) {
  const unnamed = (r) => r && !r.isBot && !r.pairCircleId && r.contactId && (!r.name || r.name === personOf(r));
  if (!rows.some(unnamed) || typeof circleIds !== 'function' || typeof membersOf !== 'function') return rows;
  let ids = [];
  try { ids = (await circleIds()).filter((c) => typeof c === 'string' && c && !isPairCircleId(c)); } catch { ids = []; }
  const handleOf = new Map();   // address or webid → handle
  for (const id of ids) {
    let members = [];
    try { members = await membersOf(id); } catch { members = []; }
    for (const m of members) {
      if (typeof m?.handle !== 'string' || !m.handle) continue;
      for (const key of [m.circleAddress, m.webid]) if (typeof key === 'string' && key && !handleOf.has(key)) handleOf.set(key, m.handle);
    }
  }
  if (!handleOf.size) return rows;
  return sortContactRows(rows.map((r) => (unnamed(r) && handleOf.has(personOf(r))
    ? { ...r, name: handleOf.get(personOf(r)), namedBy: 'circle' } : r)));
}

/**
 * WHERE A CO-MEMBER CONTACTEN SHOWS IS WRITTEN TO (the send gate, 2026-11-12). Contacten merges the peer graph into the
 * book's rows, so it shows people I share a circle with though I hold no card of theirs. A person in one of my circles
 * is reached at THEIR circle address as MY circle self, never on my person key (that would link my circle self to my
 * person across every circle we share). So a peer-graph person's row (not a bot, not a kept contact, no pair circle)
 * gains `writeTo: { peerAddr, circleId }`, their proven address in the first shared circle that names one; a co-member
 * no shared circle shows an address for gets `writeTo: { blocked: 'no-circle-address' }`, and the thread says why instead
 * of sending. A kept contact keeps its road, and so does someone who is no co-member (they wrote first: a link, a card).
 * @param {object[]} rows
 * @param {{ circleIds: () => Promise<string[]>, membersOf: (circleId: string) => Promise<object[]>, isPairCircle?: (id: string) => boolean }} o
 */
export async function withCoMemberRoutes(rows = [], { circleIds = null, membersOf = null, isPairCircle = isPairCircleId } = {}) {
  const needs = (r) => r && !r.isBot && r.source !== 'contact' && !r.pairCircleId && typeof r.contactId === 'string' && r.contactId;
  if (!rows.some(needs)) return rows;
  const routeOf = new Map();   // webid → { peerAddr, circleId }
  const seenIn = new Set();     // webids on a shared circle's roster, with or without a proven address
  if (typeof circleIds === 'function' && typeof membersOf === 'function') {
    let ids = [];
    try { ids = ((await circleIds()) ?? []).map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id ?? null))).filter((c) => typeof c === 'string' && c && !isPairCircle(c)); } catch { ids = []; }
    for (const id of ids) {
      let members = [];
      try { members = (await membersOf(id)) ?? []; } catch { members = []; }
      for (const m of members) {
        if (typeof m?.webid !== 'string' || !m.webid || routeOf.has(m.webid)) continue;
        seenIn.add(m.webid);
        if (typeof m.circleAddress === 'string' && m.circleAddress && m.circleAddress !== m.webid) routeOf.set(m.webid, { peerAddr: m.circleAddress, circleId: id });
      }
    }
  }
  // someone who is NOT a co-member (they wrote first: a shared link, a scanned card) keeps the row's own road: the send
  // gate decides there (an answer keeps their card first); only a co-member is routed, or told why not
  return rows.map((r) => {
    if (!needs(r) || !seenIn.has(personOf(r))) return r;
    return { ...r, writeTo: routeOf.get(personOf(r)) ?? { blocked: 'no-circle-address' } };
  });
}

/**
 * Where a contact thread sends a turn, from its Contacten row: the co-member route `withCoMemberRoutes` gave it, else
 * the thread's own address. `blocked` names why nothing may be sent (no shared circle names an address for them).
 * @param {object|null} row
 * @param {string|null} fallback  the thread's address (a kept contact's, a bot's)
 * @returns {{ to: string|null, blocked: string|null }}
 */
export function contactSendRoute(row, fallback = null) {
  if (row?.writeTo?.blocked) return { to: null, blocked: row.writeTo.blocked };
  return { to: row?.writeTo?.peerAddr ?? fallback ?? null, blocked: null };
}

/**
 * THE ROW A CONTACT THREAD OPENS WITH, whatever way it is opened (a list tap, a reply, a person tap, Today): the
 * contacts list's row wins, since it carries what the person's card said (NKN address, points, persona); what the opener
 * handed fills in under it, and is the whole row for someone not in the list (a reply from a non-contact keeps its
 * key and address).
 *
 * @param {object[]|null} rows       the contacts list (loadContactRoster)
 * @param {string} contactId
 * @param {object|null} [handed]     the row the opener had
 * @returns {object}
 */
export function threadRowFor(rows, contactId, handed = null) {
  const row = Array.isArray(rows) ? rows.find((c) => c?.contactId === contactId) ?? null : null;
  return { ...(handed ?? {}), ...(row ?? {}), contactId };
}

/** The book's rows, through the one row mapper. */
export async function loadBookRows(callSkill) {
  if (typeof callSkill !== 'function') return [];
  try {
    const res = await callSkill('pinboard', 'listContacts', {});
    return (Array.isArray(res?.contacts) ? res.contacts : []).map(pinboardContactToRow).filter(Boolean);
  } catch { return []; }
}

/**
 * THE CONTACTEN READ, composed once for every shell (web's roster, mobile's Contacten and its share picker): the
 * graph's rows with aliases and my own addresses skipped, the book's rows, merged (the graph wins the row, the book
 * the name and the marks), then named from the pair rosters. A shell hands in its agent and `callSkill` and paints.
 * Each pair roster is read once per call, whatever the number of rows.
 *
 * @param {object} a
 * @param {{ all: () => Promise<object[]> } | null} a.peerGraph
 * @param {object|null} a.agent  `identityOfAddress(addr)` and `ownAddresses()` are read off it when present
 * @param {(app: string, op: string, args?: object) => Promise<any>} a.callSkill
 * @param {string|null} [a.feedbackCard]  the build's feedback contact card: its row is marked `feedback` (named from
 *   the locale by `nameShown`, never by its card)
 */
export async function loadContactRoster({ peerGraph = null, agent = null, callSkill = null, names = null, feedbackCard = null } = {}) {
  return markFeedbackContact(await readContactRoster({ peerGraph, agent, callSkill, names }), feedbackCard);
}

/**
 * THE FEEDBACK CONTACT is the one the build's card names: marked, so every shell calls it by the locale's word
 * ("Feedback") and not by its card, which names the maker's device like the help bot and the app's own sender
 * (Frits 2026-12-22).
 */
function markFeedbackContact(rows, feedbackCard) {
  const webid = feedbackTarget(feedbackCard);
  if (!webid) return rows;
  return rows.map((r) => (r && personOf(r) === webid ? { ...r, feedback: true } : r));
}

/** The person a row is about, whoever of mine they are a contact of. */
const personOf = (r) => contactParts(r?.contactId).webid;

/** ONE PERSON, SEVERAL ROWS (two personas know them): each says which of mine it is (`knownAs`), since name and handle
 *  are the same on all of them. */
async function tellSamePersonApart(rows, callSkill) {
  const n = new Map();
  for (const r of rows) n.set(personOf(r), (n.get(personOf(r)) ?? 0) + 1);
  if (typeof callSkill !== 'function' || ![...n.values()].some((c) => c > 1)) return rows;
  const [personas, own] = await Promise.all([loadPersonas({ callSkill }).catch(() => []), loadOwnName({ callSkill })]);
  const nameOf = (id) => (contactIdOf('x', id) === 'x' ? own : null) ?? personas.find((p) => p.id === (id ?? 'default'))?.name ?? null;
  return rows.map((r) => { const as = n.get(personOf(r)) > 1 ? nameOf(r.persona) : null; return as ? { ...r, knownAs: as } : r; });
}

async function readContactRoster({ peerGraph, agent, callSkill, names }) {
  const [peerRows, bookRows, turns] = await Promise.all([
    listContacts(peerGraph, {
      identityOf: (a) => agent?.identityOfAddress?.(a) ?? null,
      ownAddresses: () => agent?.ownAddresses?.() ?? [],
    }).catch(() => []),
    loadBookRows(callSkill),
    Promise.resolve(agent?.messageRequests?.threads?.read?.()).catch(() => []),
  ]);
  const merged = await tellSamePersonApart(mergeContacts(peerRows, bookRows, [...new Set((turns ?? []).map((x) => x?.contactId))]), callSkill);
  if (typeof callSkill !== 'function') return withNameMarkers(merged, names);
  const rosters = new Map();   // circleId → the members read (one read per roster per call)
  const membersOf = (circleId) => {
    if (!rosters.has(circleId)) rosters.set(circleId, callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).then((r) => (Array.isArray(r?.members) ? r.members : [])).catch(() => []));
    return rosters.get(circleId);
  };
  const rosterRow = async (circleId, webid) => (await membersOf(circleId)).find((m) => m?.webid === webid) ?? null;
  const named = await nameContactsFromRosters(merged, { rosterRow });
  const coNamed = await nameCoMembersFromCircles(named, {
    circleIds: async () => (await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [],
    membersOf,
  });
  const linkNamed = await nameLinkOpeners(coNamed, {
    links: async () => (await callSkill('pinboard', 'listSharedCards', {}))?.links ?? [],
  });
  const routed = await withCoMemberRoutes(linkNamed, {
    circleIds: async () => (await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [],
    membersOf,
  });
  return withNameMarkers(withPeerNotices(routed, agent), names);
}

/**
 * THE FIRST OPENER OF MY SHARED LINK, NAMED (L806): someone who opened a link I shared and wrote is on a thread before I
 * answer, but not in my book, so no row of the book names them. The link kept the card their first turn carried; a row
 * that has no name of its own (its name is its key) takes that card's name, as a request shows the name its card gives.
 * A row with a name keeps it.
 */
export async function nameLinkOpeners(rows = [], { links = null } = {}) {
  if (typeof links !== 'function') return rows;
  // the links are read only when a row has no name of its own: a book read where every row is named costs nothing more
  const unnamedRow = (r) => r && (!r.name || r.name === personOf(r) || r.name === r.peerAddr);
  if (!rows.some(unnamedRow)) return rows;
  let used = [];
  try { used = ((await links()) ?? []).filter((l) => l?.state === 'used' && typeof l.usedBy === 'string' && typeof l.usedByName === 'string' && l.usedByName); } catch { used = []; }
  if (!used.length) return rows;
  const nameOf = new Map(used.map((l) => [l.usedBy, l.usedByName]));
  return rows.map((r) => {
    const n = r ? (nameOf.get(personOf(r)) ?? nameOf.get(r.peerAddr) ?? null) : null;
    if (!n) return r;
    return unnamedRow(r) ? { ...r, name: n } : r;
  });
}

/**
 * The two name markers, applied where every shell reads: who cannot be told apart by name, and who has
 * renamed themselves since this device last looked. Both are projections over the rows — nothing on the lane,
 * nothing stored but what this device painted.
 */
async function withNameMarkers(rows, names) {
  if (!names || typeof names.read !== 'function') return stampContactLabels(markLookalikes(rows));
  let lastSeenNames = {};
  try { lastSeenNames = await names.read(); } catch { lastSeenNames = {}; }
  const marked = markLookalikes(markRenames(rows, { lastSeenNames }));
  try { await names.remember?.(marked); } catch { /* the marker is a courtesy; a failed write costs nothing else */ }
  return stampContactLabels(marked);
}

/** Every id a contact row knows its person under — refused as a label, never shown. */
function idsOf(r) {
  return [r?.contactId, r ? personOf(r) : null, r?.peerAddr, r?.webid, r?.personKey, r?.pubKey, r?.id];
}

/**
 * WHAT A SHELL PAINTS for a contact: `label` (their name, else their handle), or `labelKey` ("someone") when the row
 * has neither — never its key. `name` stays what it was (sorting, the rename and lookalike markers read it).
 *
 * @param {Array<object>} rows
 * @returns {Array<object>}
 */
export function stampContactLabels(rows = []) {
  return rows.map((r) => (r ? { ...r, ...personLabel({ displayName: r.name, handle: r.handle, ids: idsOf(r) }) } : r));
}

/** The key a name collides on: what a person READS, so case and stray space do not make two names different. */
const nameKey = (name) => String(name ?? '').trim().toLowerCase();

/**
 * TELLING TWO CONTACTS APART (2026-09-23). Since the book reads the roster a contact is named by
 * what THEY said on the pair roster — so a contact can take the name of another of your contacts, and Contacten
 * would show two identical rows with the thread opening under the name.
 *
 * When two or more SHOWN rows read the same, each of them carries `lookalike`: their handle, or the last four of
 * their key when they have none. EVERY row of the set is marked, never just the newcomer — a person cannot guess
 * which one moved, and marking one implies the other is "the real one", which this device cannot know. A bot is
 * left alone: its name is the registry's, not a claim someone made about themselves.
 *
 * @param {Array<object>} rows  merged Contacten rows
 * @returns {Array<object>}     the same rows; colliding ones carry `lookalike`
 */
export function markLookalikes(rows = []) {
  const counts = new Map();
  for (const r of rows) {
    if (!r || r.isBot || r.hidden === true) continue;          // hidden rows are not on screen: they collide with nobody
    const k = nameKey(r.name);
    if (!k) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return rows.map((r) => {
    if (!r || r.isBot || r.hidden === true) return r;
    if (r.knownAs) return { ...r, lookalike: r.knownAs };      // the same person twice, whatever each row is called
    const k = nameKey(r.name);
    if (!k || (counts.get(k) ?? 0) < 2) return r;
    const tell = (typeof r.handle === 'string' && r.handle) ? r.handle : String(r.contactId ?? '').slice(-4);
    return tell ? { ...r, lookalike: tell } : r;
  });
}

/**
 * A CONTACT WHO RENAMED THEMSELVES. A rename arrives from the roster with no announcement: a row simply
 * reads differently the next time you look. So a row whose lane-borne name differs from the one this device last
 * PAINTED carries `wasName` — the old one — until the thread is opened (the same per-device mark the unread count
 * keeps). A first sighting is not a rename.
 *
 * @param {Array<object>} rows
 * @param {{lastSeenNames?: Object<string, {name: string}>}} [opts]
 */
export function markRenames(rows = [], { lastSeenNames = {} } = {}) {
  return rows.map((r) => {
    if (!r || r.isBot) return r;
    const was = lastSeenNames?.[r.contactId]?.name;
    if (typeof was !== 'string' || !was) return r;              // never seen here: nothing to have changed
    if (nameKey(was) === nameKey(r.name)) return r;
    if (isKeyLike(was, idsOf(r))) return r;                     // the old "name" was their key: a first name, not a rename
    return { ...r, wasName: was };
  });
}

/** Where the last-painted names live (device-local, like the seen-marks: `basis.contactNames`). */
export const CONTACT_NAMES_KEY = storageName('contactNames');

/**
 * The per-device memory of what each contact's row LAST READ — the left-hand side of `markRenames`. Duck-typed
 * io (`localStorage` on web, AsyncStorage on mobile), exactly like `makeContactSeenStore`.
 */
export function makeContactNameStore(io) {
  // one store for reads and writes: a value that does not parse is kept, and the write after it refused
  const kv = jsonKv(io, { name: 'the contact names', kind: 'messages' });
  async function read() {
    try {
      const v = (await kv.getJson(CONTACT_NAMES_KEY)) ?? {};   // not JSON = kept + refused + said
      return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    } catch { return {}; }
  }
  async function write(map) {
    try { await kv.setItem(CONTACT_NAMES_KEY, JSON.stringify(map)); } catch { /* quota / disabled / kept: the marker simply does not show */ }
  }
  return {
    read,
    /** Remember the names as painted — for rows that carry NO rename marker (a marked row is not "seen" yet). */
    async remember(rows = []) {
      const map = await read();
      let changed = false;
      for (const r of rows) {
        if (!r || r.isBot || typeof r.contactId !== 'string' || !r.contactId) continue;
        if (r.wasName) continue;                                 // still to be acknowledged — keep the old name
        const name = typeof r.name === 'string' ? r.name : '';
        if (!name || map[r.contactId]?.name === name) continue;
        map[r.contactId] = { name, at: Date.now() };
        changed = true;
      }
      if (changed) await write(map);
    },
    /** The thread was opened: this name is now the one this device knows. */
    async seen(contactId, name) {
      if (typeof contactId !== 'string' || !contactId || typeof name !== 'string' || !name) return;
      const map = await read();
      map[contactId] = { name, at: Date.now() };
      await write(map);
    },
  };
}


/**
 * The contact-name store, SEALED at rest (ledger L1083: contacts' names), over localStorage (web) or AsyncStorage
 * (phone). A read before the content key WAITS for it: a name not known yet is not "no name", which would mark every
 * contact as renamed for a moment.
 */
export function sealedContactNameStore(storage) {
  return makeContactNameStore(sealedKeyValue(storage, { name: 'contact names', strict: true, waitForKey: true, said: true, resealAtStart: [CONTACT_NAMES_KEY] }));
}
