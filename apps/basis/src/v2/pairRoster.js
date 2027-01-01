/**
 * pairRoster — the roster a CONTACT lacks, made automatically from the circle mechanics (sync-policy / the close-contacts
 * note §2, decided with Frits 2026-09-18, ledger L105).
 *
 * A card contact is an ADDRESS: the profile address on the card, which every device of the person holds and no
 * ceremony can retire — so after a revoke, a stolen phone can keep answering there. A circle gives each device its
 * own proven address, retires a stolen one at the ceremony, and folds the person key root-revealed. Frits: no new
 * contact type, no button, reuse the circle mechanics. So: on the first exchange after the Hi, the two apps make a
 * hidden two-member circle between themselves — the PAIR ROSTER — and (the route) every message between them travels
 * over it. Which circle is "ours" is a LOOKUP (`findPairCircle`): a pair circle I hold that names the contact. The
 * founder mints the id; nobody computes it in advance.
 *
 * Race-free by construction: the side whose webid sorts FIRST is the founder. It creates the circle and puts the
 * invite on its next turn (`pairInvite`); the other side never creates — its first turn carries `pairRequest`, and
 * the founder answers with the invite. The receiving side joins through the same programmatic join both wizards
 * share (`joinCircleFromInvite`, with the post-join reachability step); the admitting side promotes the joiner to
 * admin (a two-member circle with one admin would be a lopsided contact) — the `onAdmitted` seam the redeem handler
 * fires. Idempotent everywhere: an invite for a circle already joined does nothing, a request for a roster already
 * made re-sends the invite, an invite into a circle that is not a pair circle is refused, and a side
 * that holds a pair circle with a contact joins no second one with them (it invites them into the one it holds).
 *
 * The contact row carries `pairCircleId` once the roster exists (Contacten paints "verbonden"); the launcher hides
 * the `pair-` ids. Nothing new on the wire: an invite, a redeem, a join, a role statement.
 */
import { PAIR_CIRCLE_PREFIX, isPairCircleId, pairFounderOf, pairOthersCount } from './pairCircleId.js';
import { quickCreateCircle } from './circleCreate.js';
import { buildCircleInviteUri, joinCircleFromInvite } from './circleInvite.js';
import { decodeInvite, applyJoinRevealState } from '../core/wizards/joinGroupState.js';
import { personaOfContact } from './contactPersona.js';
import { bookRowsOf } from './contactsSource.js';
import { contactIdOf, contactParts, contactRowNamed } from './contactId.js';
import { rulesDocFromAnswer } from './circleRules.js';
import { isKeylessContact, KEYLESS_REFUSAL } from '@onderling/item-types';

export { PAIR_CIRCLE_PREFIX, isPairCircleId, pairFounderOf } from './pairCircleId.js';

/**
 * @param {object} a
 * @param {string} a.selfWebid
 * @param {(app: string, op: string, args?: object) => Promise<any>} a.callSkill
 * @param {Function} a.sendPeerRedeem            the joiner's redeem request (the shell's / the harness's)
 * @param {(circleId: string) => string|null} [a.circleAddressFor]
 * @param {(cid: string, gid: string, addr: string) => string|null} [a.signCircleLink]
 * @param {(a: { circleId: string }) => any} [a.onJoined]   the post-join step (`makeCircleReachable`)
 * @param {() => Promise<string>|string} [a.myHandle]       the handle this person joins under (default: the webid's head)
 * @param {() => string|null} [a.relayUrl]                  put on the invite so the joiner dials where the founder is
 * @param {Function} [a.dialEndpoint] · @param {Function} [a.activeEndpointUrl]
 * @param {{ warn?: Function, info?: Function }} [a.logger]
 */
export function createPairRoster({
  selfWebid, callSkill, sendPeerRedeem, circleAddressFor = null, signCircleLink = null, onJoined = null,
  myHandle = null, relayUrl = null, dialEndpoint = null, activeEndpointUrl = null, identityOf = null,
  // `announceOwn(circleId)`: this device's own address announcement WITH its ceremony commitment (the shells'
  // `announceOwnCircleAddress`). The admitting side runs it once the co-member is in: a row relayed by the admin
  // carries the commitment without its proof, so the joiner must hear the founder's own announcement before the
  // founder's rotations can fold there — the whole point of the pair roster.
  announceOwn = null, logger = console,
  // WHICH OF YOU this contact knows: `personaFor(webid)` reads the contact row's persona (default: the book, through
  // `personaOfContact` — never a silent 'default'); the pair circle is THAT persona's with them (`selfWebidOf` below),
  // the founder pushes that persona's RELEASE onto it through `shareRelease(circleId, personaId)` (the shells'
  // `shareDisclosureToCircle`), and the joiner joins AS it (`contactPersona.js`).
  personaFor = null, shareRelease = null,
  // WHO I AM TO A CONTACT: `selfWebidOf(personaId)` → that persona's webid (its chat key). A contact filed
  // under a persona talks to THAT persona: the pair circle is the persona's with them (its id from the persona's webid),
  // founded AS it (bound to it before the create), and invites name it. Absent, or the default → `selfWebid`.
  selfWebidOf = null,
  // `createLanded(circleId)` → true once the creation of a circle this device just founded is on its own rail (the
  // agent's `circleCreateLanded`). A device that is not its person's point hands the creation to the point and is no
  // admin there until it lands back, so an invite asked earlier is refused; false = the point was not reached (the
  // creation is held for it): no invite now, and the roster completes on a later turn (whoever holds it invites).
  // Absent: the creation is taken as landed (a lone device signs it itself).
  createLanded = null,
  // `ownAddresses()` → every address this person's selves speak as (the agent's `ownAddresses`: each persona's chat key
  // included). A pair roster row of another of my selves is me, never a third person.
  ownAddresses = null,
} = {}) {
  if (typeof selfWebid !== 'string' || !selfWebid) throw new Error('pairRoster: selfWebid required');
  if (typeof callSkill !== 'function') throw new Error('pairRoster: callSkill required');
  const inFlight = new Map();   // circleId → the join in progress (a second invite while one runs joins nothing twice)
  // A CONTACT is named by its id (`contactId.js`: the person, and whose contact they are); the person alone is the general
  // persona's contact
  const rowOf = async (contactId) => {
    try { return contactRowNamed(bookRowsOf(await callSkill('pinboard', 'listContacts', {})), contactId); } catch { return null; }
  };
  const personOf = (contactId) => contactParts(contactId).webid;
  const personaOf = async (contactId) => {
    const { persona } = contactParts(contactId);
    if (persona) return persona;
    if (typeof personaFor === 'function') { try { return (await personaFor(contactId)) ?? null; } catch { return null; } }
    return personaOfContact(await rowOf(contactId));
  };
  /** My webid toward this contact: its persona's, when it is filed under one this device runs; else the default's. */
  const meFor = async (contactWebid) => {
    const p = await personaOf(contactWebid);
    if (!p || p === 'default' || typeof selfWebidOf !== 'function') return selfWebid;
    try { const w = selfWebidOf(p); return typeof w === 'string' && w ? w : selfWebid; } catch { return selfWebid; }
  };

  /**
   * THE PERSON behind an address. A turn arrives from the sender's PERSON address (the rotating key's) or a per-circle
   * address, never from the webid the contact row is filed under — so the address is resolved to the person first:
   * the host's resolver (roster bindings), then the contact book (the card's person key), else the address itself.
   */
  const webidOf = async (fromAddr) => {
    if (typeof fromAddr !== 'string' || !fromAddr) return fromAddr;
    try { const r = typeof identityOf === 'function' ? identityOf(fromAddr) : null; if (typeof r === 'string' && r && r !== fromAddr) return r; } catch { /* next */ }
    try {
      const rows = bookRowsOf(await callSkill('pinboard', 'listContacts', {}));
      const hit = rows.find((c) => c?.webid === fromAddr || c?.personKey?.pubKey === fromAddr || c?.peerAddr === fromAddr);
      if (hit?.webid) return hit.webid;
    } catch { /* the address stands */ }
    return fromAddr;
  };

  // The handle this person joins the pair circle under: theirs when they have one, else a quiet derived one that
  // passes the handle rule (letters and digits, a few characters). The derived one lives on the pair roster's row
  // ONLY — never on the profile: the join path sets the person's handle from the join handle, and a placeholder that
  // became the handle was then stated on every roster as what the person says about themselves, and painted as their
  // name on every contact's Contacten (2026-09-21, "pjy8n7fq"). `own` says which it is; the join keeps the profile
  // handle alone when it is not the person's.
  const derivedHandle = () => `p${selfWebid.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 7) || 'erson'}`;
  const handleFor = async () => {
    try { const h = typeof myHandle === 'function' ? await myHandle() : myHandle; if (typeof h === 'string' && h.trim().length >= 3) return { handle: h.trim(), own: true }; } catch { /* fall through */ }
    return { handle: derivedHandle(), own: false };
  };
  const myCircles = async () => {
    try { return new Set(((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).filter((c) => typeof c === 'string')); } catch { return new Set(); }
  };
  const memberOf = async (circleId, webid) => {
    try {
      const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      return (r?.members ?? []).some((m) => m?.webid === webid);
    } catch { return false; }
  };
  /**
   * A contact with no key cannot be in a pair circle: a person admitted through a keyless door (a Telegram user of a
   * hosting bot — a door-shaped webid, no key on the row) has no device to redeem an invite or hold the circle's key.
   */
  const keyless = async (webid) => {
    return isKeylessContact((await rowOf(webid)) ?? { webid: personOf(webid) });   // the book row decides; an id it does not hold, by its shape
  };
  /** Our pair circle with this contact: a lookup (`findPairCircle`), never an id summed from the two of us. */
  const ourPairCircle = async (contactWebid) => findPairCircle({ callSkill, contactWebid: personOf(contactWebid), self: await meFor(contactWebid) });
  /**
   * The level the contact row records (chosen at the add, or on the thread) is set for the pair circle's context once
   * the circle exists: before it does there is no id to set it on, so the row carries it until the founding or the join.
   */
  const levelOntoCircle = async (contactWebid, circleId) => {
    const row = await rowOf(contactWebid);
    if (!row?.revealPreset) return;
    const persona = await personaOf(contactWebid);
    try { await applyJoinRevealState({ state: { persona: persona ?? 'default', revealPreset: row.revealPreset }, callSkill, contextId: circleId }); } catch { /* the default disclosure is strict */ }
  };
  /**
   * A PAIR STAYS A PAIR (Frits 2026-12-27: "keep a pair a pair"): a pair circle whose roster holds the sender AND anyone
   * besides me and them is left at once and never recorded as ours. (The lookup already takes such a circle for nobody's
   * pair, `findPairCircle`; this also takes me out of it.) The invite's circle id is the sender's word: a sender who is
   * NOT on that roster (someone naming my pair with another person, or an address I cannot place) makes me leave
   * nothing. `'left'` · `'not-theirs'` (the sender is not on it) · null (only the two of us, or unreadable).
   */
  const leftForOthers = async (contactWebid, circleId) => {
    let rows = null;
    try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? null; } catch { rows = null; }
    if (!rows) return null;
    const person = personOf(contactWebid);
    if (pairOthersCount(rows, [person]) === pairOthersCount(rows, [])) return 'not-theirs';
    let own = [];
    try { own = typeof ownAddresses === 'function' ? [...((await ownAddresses()) ?? [])] : []; } catch { own = []; }
    if (pairOthersCount(rows, [selfWebid, await meFor(contactWebid), person, ...own]) === 0) return null;
    logger?.warn?.(`[pair-roster] ${circleId.slice(0, 12)}… holds someone besides the two of us: leaving it`);
    try { await callSkill('pinboard', 'leaveGroup', { groupId: circleId, confirm: true }); } catch (err) { logger?.warn?.(`[pair-roster] could not leave: ${err?.message ?? err}`); }
    return 'left';
  };
  /** The contact's row names our pair circle; `null` takes the name off it again (a circle I left is not ours). */
  const recordOnContact = async (webid, circleId) => {
    try { await callSkill('pinboard', 'addContact', { webid, pairCircleId: circleId }); } catch { /* the row is a convenience; the roster is the fact */ }
  };

  /**
   * The pair circle for `contactWebid`, created here when this side founds and it does not exist yet. ONE AT A TIME per
   * contact: two turns at once would both find none and found two (the id is minted by each create, so they would differ);
   * the second waits for the first and finds what it made.
   */
  const founding = new Map();   // contact → the ensure in progress
  function ensureCircle(contactWebid, opts = {}) {
    const prior = founding.get(contactWebid) ?? Promise.resolve();
    const run = prior.then(() => ensureCircleNow(contactWebid, opts));
    const tail = run.then(() => {}, () => {}).finally(() => { if (founding.get(contactWebid) === tail) founding.delete(contactWebid); });
    founding.set(contactWebid, tail);
    return run;
  }
  async function ensureCircleNow(contactWebid, { name = null } = {}) {
    const me = await meFor(contactWebid);
    const held = await ourPairCircle(contactWebid);
    if (held) return { circleId: held, created: false };
    const webid = personOf(contactWebid);
    if (pairFounderOf(me, webid) !== me) return { circleId: null, created: false, founder: webid };
    // the create mints the id from the facts of this creation (`pair-` before it), for the persona the contact is filed
    // under, bound to it before anything is said (its keys, its address, its "me"): only a circle that exists has an id
    const persona = me !== selfWebid ? await personaOf(contactWebid) : null;
    const { groupId: circleId } = await quickCreateCircle({
      callSkill, idPrefix: PAIR_CIRCLE_PREFIX, ...(persona ? { personaId: persona } : {}),
      ...(persona && typeof relayUrl === 'function' && relayUrl() ? { relayUrl: relayUrl() } : {}),
      name: name ?? webid.slice(0, 8),
      // the pair roster: hidden from Kringen, one place on its invite, no app in it — the roster is the point
      // …and whom it was founded for: until they join it holds only me, and its rules are how it is found again
      rulesExtra: { pair: true, pairFor: webid, apps: [] },
      inviteMaxRedemptions: 1,
    });
    // The founder becomes reachable in its own circle at once (register this device's address there, announce
    // with the commitment) — the create wizard's `onDispatched` does this for a circle a person makes by hand;
    // a pair circle is made by the channel, so the same seam runs here.
    if (typeof onJoined === 'function') { try { await onJoined({ circleId }); } catch { /* the next boot registers */ } }
    // found again at once on their row when they are in the book (never ADDED to it: founding is no reason to keep
    // someone); its rules (`pairFor`) find it otherwise, across a restart too
    if (await rowOf(contactWebid)) await recordOnContact(contactWebid, circleId);
    await levelOntoCircle(contactWebid, circleId);
    // …and says, on the new pair circle, what THIS contact's persona discloses (the lens). Best-effort: a release
    // that fails to land is pushed again by the next Mij save; the contact's row then names by the card meanwhile.
    if (typeof shareRelease === 'function') {
      const persona = await personaOf(contactWebid);
      if (persona) { try { await shareRelease(circleId, persona); } catch (err) { logger?.warn?.(`[pair-roster] the release did not land: ${err?.message ?? err}`); } }
    }
    return { circleId, created: true };
  }

  /** An invite into a pair circle this side holds — naming ME as the admin to redeem with. `null` when none can be made. */
  async function inviteInto(circleId, me = selfWebid) {
    try {
      const inv = await buildCircleInviteUri({ callSkill, circleId, adminPeerAddr: me, ...(typeof relayUrl === 'function' && relayUrl() ? { relayUrl: relayUrl() } : {}) });
      if (!inv?.uri) { logger?.warn?.(`[pair-roster] no invite for ${circleId.slice(0, 12)}: ${inv?.error ?? 'no-code'}`); return null; }
      return { pairInvite: inv.uri };
    } catch (err) { logger?.warn?.(`[pair-roster] could not invite into the pair roster: ${err?.message ?? err}`); return null; }
  }

  return {
    /** The pair circle with this contact, AS the self they know (its persona's, when filed under one). Async. */
    /** The pair circle with this contact that this device holds (`findPairCircle`), or null: a lookup. Async. */
    pairCircleIdFor: async (contactWebid) => ourPairCircle(contactWebid),
    /** Where a message to this contact goes once the pair roster exists (see `pairRouteFor`). */
    routeFor: async (contactWebid) => pairRouteFor({ callSkill, selfWebid: await meFor(contactWebid), contactWebid: personOf(contactWebid) }),
    /** Every address the pair circle's roster knows (see `pairRosterAddressesFor`), or null when no pair circle is here. */
    rosterAddressesFor: async (contactWebid) => pairRosterAddressesFor({ callSkill, selfWebid: await meFor(contactWebid), contactWebid: personOf(contactWebid) }),
    /**
     * What this side's next turn to `contactWebid` should carry: `{ pairInvite }` when this side founds and the
     * contact is not on the roster yet; `{ pairRequest: true }` when the other side founds and no roster exists here;
     * `null` when the roster already has both (or the contact is already admitted); `{ refused: 'keyless-contact' }`
     * for a contact with no key, who cannot be in a circle.
     */
    async prepare(contactWebid, { name = null, waitForCreate = false } = {}) {
      if (typeof contactWebid !== 'string' || !contactWebid || personOf(contactWebid) === selfWebid) return null;
      if (await keyless(contactWebid)) return { refused: KEYLESS_REFUSAL };
      const me = await meFor(contactWebid);
      const held = await ourPairCircle(contactWebid);
      if (held && await memberOf(held, personOf(contactWebid))) return null;
      // WHO CREATES and WHO INVITES are two questions (2026-09-24, L114). The founder rule decides who MAKES the pair
      // circle, so the two sides never make two. Once it exists, whoever holds it invites the one who is missing — the
      // contact who deleted you (left) and is written to again, even when they were the founder: without this, a
      // founder who left could never be brought back, because the side still in the circle waited for a founder.
      if (held) return inviteInto(held, me);
      if (pairFounderOf(me, personOf(contactWebid)) !== me) return { pairRequest: true };
      let circleId;
      try {
        ({ circleId } = await ensureCircle(contactWebid, { name }));
        if (!circleId) return null;
      } catch (err) { logger?.warn?.(`[pair-roster] could not prepare the pair roster: ${err?.message ?? err}`); return null; }
      // founded through the point: on the REQUEST path the invite waits for the creation to land here (held = it is not
      // coming now). A person's own outgoing turn never waits: its invite may be refused, and the next turn invites.
      if (waitForCreate && typeof createLanded === 'function') {
        let landed = true;
        try { landed = (await createLanded(circleId)) !== false; } catch { landed = true; }
        if (!landed) { logger?.info?.(`[pair-roster] ${circleId.slice(0, 12)}: the creation is with the point, not here yet: no invite on this turn`); return null; }
      }
      // the invite names ME as the admin to redeem with (the joiner's redeem is a round-trip to me), at the profile
      // address the Hi established — the last thing the pair roster ever uses that address for
      return inviteInto(circleId, me);
    },
    /** The other side asked (their first turn, they do not found): make the roster, answer with the invite. */
    async onRequest(fromAddr, { name = null, persona = null } = {}) {   // `persona`: which of mine they wrote to
      const webid = await webidOf(fromAddr);
      const contact = contactIdOf(webid, persona);
      const me = await meFor(contact);
      if (webid === me || pairFounderOf(me, webid) !== me) return null;   // not mine to found — ignored
      return this.prepare(contact, { name, waitForCreate: true });
    },
    /** An invite arrived on a turn: join, if it is THE pair circle for these two and this side is not in it yet. */
    async onInvite(fromAddr, inviteUri, { persona: asked = null } = {}) {   // `persona`: which of mine they wrote to
      let invite = null;
      try { const st = {}; decodeInvite(inviteUri, st); invite = st.invite ?? null; } catch { invite = null; }
      let webid = await webidOf(fromAddr);
      // The sender may speak as a person address this side cannot place yet (they rotated; the contact book still
      // holds the version before) — then the invite's own `adminPeerAddr` names the founder, and it counts only
      // when it is a CONTACT of the persona written to: the join is a redeem round-trip to that very contact, who alone holds the
      // code, so a forged claim admits nobody anywhere.
      if (webid === fromAddr && typeof invite?.adminPeerAddr === 'string' && invite.adminPeerAddr && invite.adminPeerAddr !== selfWebid) {
        try {
          const rows = bookRowsOf(await callSkill('pinboard', 'listContacts', {}));
          if (contactRowNamed(rows, contactIdOf(invite.adminPeerAddr, asked))) webid = invite.adminPeerAddr;
        } catch { /* the address stands */ }
      }
      if (webid === selfWebid) return { joined: false, reason: 'not-our-pair' };
      const contact = contactIdOf(webid, asked);
      // THE DOOR, by lookup: a pair circle (its id says so). Which id it has is the founder's to mint; that it is THE one
      // with this person is settled by what I already hold (below). WHO may hand me one is the channel's door
      // (`decideAtDoor` drops the invite of a sender it refuses), not the book: a first turn carries the card AND the
      // invite, and the card is not in the book yet when the invite is read.
      const expected = typeof invite?.groupId === 'string' ? invite.groupId : null;
      if (!expected || !isPairCircleId(expected)) { logger?.warn?.(`[pair-roster] refused an invite from ${String(fromAddr).slice(0, 12)}…: not a pair circle`); return { joined: false, reason: 'not-our-pair' }; }
      if ((await myCircles()).has(expected)) {
        const held = await leftForOthers(contact, expected);
        if (held === 'left') return { joined: false, reason: 'pair-not-two', circleId: expected };
        if (held === 'not-theirs') return { joined: false, reason: 'not-our-pair' };   // not the sender's to name: no leave, no row
        await recordOnContact(contact, expected); return { joined: false, reason: 'already-in', circleId: expected };
      }
      // WHO HOLDS A PAIR CIRCLE WITH A CONTACT JOINS NO OTHER WITH THEM: the one held stays theirs, and my next turn
      // invites them into it ("whoever holds it invites", `prepare`). Only my own delete of it ends that.
      const held = await ourPairCircle(contact);
      if (held) { logger?.info?.(`[pair-roster] an invite into a second pair circle with ${String(webid).slice(0, 12)}…: joining none, the one held stays`); return { joined: false, reason: 'already-paired', circleId: held }; }
      // one join per CONTACT at a time: two invites at once (two circles) join the first; the second meets the rule above
      if (inFlight.has(contact)) return inFlight.get(contact).then((r) => (r?.circleId === expected ? r : { joined: false, reason: 'already-paired', circleId: r?.circleId ?? null }));
      // THE GUARD ENDS WHERE THE JOIN DOES. Once the join stands, its step after the join begins (register this device's
      // address, bind, pull, announce: it waits for the relay and for members), and from then on an invite is judged by what
      // I hold, as above. Held until that step ended, the guard answered an invite with a join that was over: a contact
      // deleted in those seconds (I left the pair circle) and writing again was told "joined", and nothing joined.
      // …AND THE ROW NAMES THE CIRCLE FROM THEN ON, not from when this device is reachable: a contact who leaves in those
      // seconds is no longer on the roster, so only their row still says which pair circle is ours (`findPairCircle`).
      // Without it my next turn found none, asked for one, and a contact who founds made a second pair circle.
      // The row is written BEFORE the guard ends: an invite that comes in between is judged by a row that is there.
      let run = null;
      let notTwo = false;     // it held someone besides the two of us: left at once, not made reachable
      let recorded = false;
      const joinStands = () => { if (inFlight.get(contact) === run) inFlight.delete(contact); };
      const afterTheJoin = async (a) => {
        if ((await leftForOthers(contact, expected)) === 'left') { notTwo = true; joinStands(); return undefined; }
        await recordOnContact(contact, expected);
        recorded = true;
        joinStands();
        return typeof onJoined === 'function' ? onJoined(a) : undefined;
      };
      run = (async () => {
        // looked at again, under the guard: the look above may be older than a join that stood meanwhile (its guard had
        // ended when this invite got here), and two invites would each join their own circle
        const heldNow = await ourPairCircle(contact);
        // …this very circle (the founder sends its invite again until I am in): in already, and its next code is not spent
        if (heldNow === expected) return { joined: false, reason: 'already-in', circleId: expected };
        if (heldNow) return { joined: false, reason: 'already-paired', circleId: heldNow };
        const { handle, own } = await handleFor();
        const persona = await personaOf(contact);   // the lens: join AS the persona this contact sees
        await levelOntoCircle(contact, expected);   // …at the level the row records for them, before the join says the release
        const r = await joinCircleFromInvite({
          inviteUri, callSkill, sendPeerRedeem, handle, profileHandle: own, persona,
          ...(typeof circleAddressFor === 'function' ? { circleAddressFor } : {}),
          ...(typeof signCircleLink === 'function' ? { signCircleLink } : {}),
          ...(typeof dialEndpoint === 'function' ? { dialEndpoint } : {}),
          ...(typeof activeEndpointUrl === 'function' ? { activeEndpointUrl } : {}),
          onJoined: afterTheJoin,
        });
        if (r?.error) { logger?.warn?.(`[pair-roster] the join failed: ${r.error}`); return { joined: false, reason: r.error, circleId: expected }; }
        // once more now the step after the join has read more of the roster
        if (notTwo || (await leftForOthers(contact, expected)) === 'left') {
          // the row named it when the join stood: it is not ours. Only while the row still names THIS circle
          if (recorded && (await rowOf(contact))?.pairCircleId === expected) await recordOnContact(contact, null);
          return { joined: false, reason: 'pair-not-two', circleId: expected };
        }
        if (!recorded) await recordOnContact(contact, expected);
        return { joined: true, circleId: expected };
      })().finally(joinStands);
      inFlight.set(contact, run);
      return run;
    },
    /** The admitting side (the redeem handler's seam): a member admitted into a pair circle is its co-admin. */
    async onAdmitted({ circleId, newMemberWebid } = {}) {
      if (!isPairCircleId(circleId) || typeof newMemberWebid !== 'string' || !newMemberWebid) return null;
      // the admitted member's pair circle with me is THIS one: the lookup the rest of the app uses (a second pair circle
      // with them, held beside the first, makes no co-admin)
      // (whichever of mine they are a contact of: the one whose pair circle this is)
      let contact = null;
      const theirs = bookRowsOf(await callSkill('pinboard', 'listContacts', {}).catch(() => null)).filter((c) => c?.webid === newMemberWebid);
      for (const id of new Set([newMemberWebid, ...theirs.map((c) => contactIdOf(c.webid, c.persona))])) {
        if ((await ourPairCircle(id)) === circleId) { contact = id; break; }
      }
      if (!contact) return null;
      let promoted = false;
      try { promoted = !!(await callSkill('pinboard', 'setMemberRole', { groupId: circleId, memberWebid: newMemberWebid, role: 'admin' }))?.ok; }
      catch (err) { logger?.warn?.(`[pair-roster] could not promote the co-member: ${err?.message ?? err}`); }
      await recordOnContact(contact, circleId);
      // …and tell the co-member where I answer, with my commitment — the fan reaches them now that they are on the row.
      if (typeof announceOwn === 'function') { try { await announceOwn(circleId); } catch { /* the next boot re-announces */ } }
      return { promoted };
    },
  };
}

/**
 * THE ROUTE (L105, the second half): where a message to `contactWebid` goes once the pair roster exists — their
 * PRIMARY per-circle address on that roster (the slot the member chose, or the address that joined), over the pair
 * circle (sent as MY per-circle address there), sealed to the person key the roster folded root-revealed. Null when
 * no pair roster is here yet (the message goes to the profile address, as before) or the contact is not on it.
 * This is what closes the window after a revoke for every contact written to: the ceremony retires a stolen
 * device's address from the pair roster and announces the rotation there, and the profile address is not used.
 *
 * …AND A MEMBER'S PER-CIRCLE ADDRESS (2026-11-11): a thread opened at an address that is a member's circle address in
 * one of my circles (the noticeboard's Ask does this by design) is CIRCLE traffic. The route is that circle: the turn
 * leaves as MY per-circle address there, scoped to the circle's connection points (architecture §4, "per-peer is not
 * enough for a circle"). Without it the turn left unscoped, signed with my canonical key: the member's device refused it
 * (inside a circle only the per-circle key may speak), or routing took a transport that cannot carry a per-circle
 * address (live NKN) and it was lost. ONE resolver for both: a pair roster when there is one, else the circle the
 * address belongs to; a person address with neither keeps the profile path.
 */
export async function pairRouteFor({ callSkill, selfWebid, contactWebid } = {}) {
  if (typeof callSkill !== 'function' || typeof selfWebid !== 'string' || typeof contactWebid !== 'string' || !contactWebid || contactWebid === selfWebid) return null;
  let mine;
  try { mine = (await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []; } catch { return null; }
  // the pair circle with this contact, when it exists
  try {
    const circleId = await findPairCircle({ callSkill, contactWebid, self: selfWebid, mine });
    if (circleId) {
      const row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []).find((m) => m?.webid === contactWebid);
      const to = typeof row?.circleAddress === 'string' && row.circleAddress ? row.circleAddress : null;
      if (to) return { to, circleId, personKey: row.personKey ?? null };
    }
  } catch { /* no pair route; the circle-address route below may still answer */ }
  // else: the address is a member's per-circle address in one of my circles → that circle is the route
  for (const circleId of mine) {
    if (isPairCircleId(circleId)) continue;   // a pair circle answered above or has no such row
    try {
      const row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [])
        .find((m) => m?.circleAddress === contactWebid);
      if (row) return { to: contactWebid, circleId, personKey: row.personKey ?? null };
    } catch { /* an unreadable roster says nothing */ }
  }
  return null;
}

/**
 * EVERY ADDRESS THE PAIR CIRCLE'S ROSTER KNOWS — for deciding whether an address a turn (or a receipt) came from
 * belongs to this pair circle. `routeFor` names ONE address, the one my router would pick; the contact's other device
 * writes from another per-circle address of the same circle, and a check against the one address alone calls it a
 * stranger. Every address field of every roster row (per-circle address, signing key, stable id, webid); null when no
 * pair circle is here or the roster cannot be read (no opinion — the caller decides what no opinion means).
 *
 * @returns {Promise<{ circleId: string, addresses: Set<string> }|null>}
 */
export async function pairRosterAddressesFor({ callSkill, selfWebid, contactWebid } = {}) {
  if (typeof callSkill !== 'function' || typeof selfWebid !== 'string' || typeof contactWebid !== 'string' || !contactWebid || contactWebid === selfWebid) return null;
  try {
    const circleId = await findPairCircle({ callSkill, contactWebid, self: selfWebid });
    if (!circleId) return null;
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
    const addresses = new Set();
    for (const m of rows) {
      for (const v of [m?.circleAddress, m?.pubKey, m?.signingPublicKey, m?.addr, m?.stableId, m?.webid]) {
        if (typeof v === 'string' && v) addresses.add(v);
      }
    }
    return addresses.size ? { circleId, addresses } : null;
  } catch { return null; }
}

/**
 * OUR PAIR CIRCLE IS A LOOKUP, never a sum. The pair circle with a contact is a pair circle (`pair-` id) this device
 * holds that names them: the one the contact's book row records (written at the join and the admission, so it still
 * answers after they left), else one with them on its roster (the lowest id when there are two). Null when there is
 * none. Nothing here derives an id from the two persons: the founder chooses the id it mints, and only a circle that
 * exists can be ours.
 *
 * ONLY THE TWO OF US: a circle with anyone on it besides me and them is nobody's pair, by either branch. A summed id
 * made that impossible; a minted one does not: a third contact could found a `pair-` circle, invite us both, and each
 * of us would take it for our pair with the other, so what I share with them would land where the third reads.
 *
 * @param {object} a
 * @param {Function} a.callSkill
 * @param {string} a.contactWebid
 * @param {string} a.self               the self this contact knows (my webid, or the persona's they are filed under)
 * @param {Iterable<string>} [a.mine]   the circles this device holds, when the caller has just read them
 * @param {object|null} [a.row]         the contact's book row, when the caller holds it
 * @returns {Promise<string|null>}
 */
export async function findPairCircle({ callSkill, contactWebid, self, mine = null, row = undefined } = {}) {
  if (typeof callSkill !== 'function' || typeof contactWebid !== 'string' || !contactWebid) return null;
  if (typeof self !== 'string' || !self || self === contactWebid) return null;
  let held = mine;
  if (!held) {
    try { held = ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))); } catch { return null; }
  }
  const pairs = [...held].filter((c) => isPairCircleId(c)).sort();
  if (!pairs.length) return null;
  // their row, or rows (a person two personas know): the one recorded with THIS self is told by who is in its circle
  let theirs = [row];
  if (row === undefined) {
    try { theirs = bookRowsOf(await callSkill('pinboard', 'listContacts', {})).filter((c) => c?.webid === contactWebid); } catch { theirs = []; }
  }
  /** The rows of a held circle's roster; null when it cannot be read. */
  const rowsOn = async (circleId) => {
    try { return (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { return null; }
  };
  const personsIn = (rows) => (rows ? new Set(rows.map((m) => m?.webid).filter((w) => typeof w === 'string' && w)) : null);
  const personsOn = async (circleId) => personsIn(await rowsOn(circleId));
  const onlyUs = (persons) => !!persons && [...persons].every((w) => w === self || w === contactWebid);
  for (const r of theirs) {
    if (typeof r?.pairCircleId === 'string' && pairs.includes(r.pairCircleId) && onlyUs(await personsOn(r.pairCircleId))) return r.pairCircleId;
  }
  const alone = [];
  for (const circleId of pairs) {
    const rows = await rowsOn(circleId);
    const persons = personsIn(rows);
    if (persons?.has(contactWebid) && onlyUs(persons)) return circleId;
    // I alone, and by FOUNDING it (my row's foundership, with the creation's nonce): one someone else founded "for" them,
    // let me into and left, is not ours, and sharing there would share with whoever made it
    const mine = rows?.find((m) => m?.webid === self);
    if (persons?.size === 1 && mine?.adminVia === 'founder' && typeof mine?.ceremonyNonce === 'string') alone.push(circleId);
  }
  // one I founded that they have not joined yet: its rules say whom it was founded for
  for (const circleId of alone) {
    let rules = null;
    try { rules = rulesDocFromAnswer(await callSkill('pinboard', 'getGroupRules', { groupId: circleId })); } catch { rules = null; }
    if (rules?.pairFor === contactWebid) return circleId;
  }
  return null;
}

/** The launcher's filter: a pair roster is a contact's, never a tile. */
export function withoutPairCircles(circles) {
  return (Array.isArray(circles) ? circles : []).filter((c) => !isPairCircleId(typeof c === 'string' ? c : c?.id));
}
