/**
 * WHAT THE NEARBY ROOM IS TOLD ABOUT YOU — decided once, for both shells (the box has no room).
 *
 * The FACE: derived from the room self's LEVEL (nearbyLevel.js — the person's, on the self's disclosure, not the
 * device's); a label only, never an identity. THE CARD ("share how to reach me", all-or-nothing by Frits' call): the
 * room self's own contact card, the one it hands out anywhere else, signed over the room key it is shared from; and a
 * card that arrives goes into the book through the one add. A shell hands in only how the room self signs.
 */
import { nearbyLevelFrom, nearbyLevelIsSet, NEARBY_CONTEXT } from './nearbyLevel.js';
import { decodeContactCard } from './contactCardLink.js';
import { ownNameOf } from './personLabel.js';

/**
 * @param {object} a
 * @param {(app: string, op: string, args: object) => Promise<any>} a.callSkill
 * @param {() => ({id: string, name?: string|null}|null)} [a.roomSelf]  the self this device enters the room as (`nearbyRoomSelf`)
 * @param {(selfId: string, roomKey: string, card: string) => string|null} [a.signAs]  the self's own chat key (the key
 *   its card names) signs this card for this room key, and nothing else (the agent builds the signed message); null when
 *   this device does not hold that self
 * @param {(m: {card: string, contactId: string, fromAddr: string, to: string|null, chosen: boolean}) => Promise<string>} [a.door]
 *   the contact channel's door for a room card (`cardAtDoor`, contactThreadChannel.js): 'known' or what kept it out
 * @param {(from: string, persona: string|null) => Promise<{accepted: boolean, reason?: string}>} [a.acceptRequest]  the
 *   message request's own accept (`acceptMessageRequest`, messageRequestAccept.js), as the shell composes it
 * @returns {{ myFace: () => Promise<{label: string}|null>, myReachCard: (roomKey: string) => Promise<{card: string, sig: string}|{reason: string}>, takeReachCard: (card: string, m?: object) => Promise<{ok: boolean, reason?: string}> }}
 */
export function createNearbyIdentity({ callSkill, roomSelf = () => null, signAs = () => null, door = null, acceptRequest = null } = {}) {
  // the room self's offerings as last read (the screen's shared-skills line reads them synchronously)
  let offeringsNow = [];
  return {
    /**
     * THE ROOM SELF's drivers, read on this device and never sent — what an ask arriving in the room is weighed against:
     * its EFFECTIVE drivers (its own and what it inherits; never the general persona's offerings when it said no —
     * `getProfileDrivers` resolves that). While the room asks who enters: none.
     * @returns {Promise<Record<string, object>>}
     */
    async getDrivers() {
      const self = roomSelf?.() ?? null;
      if (self?.asking === true) { offeringsNow = []; return {}; }
      let drivers = {};
      try { drivers = (await callSkill?.('agents', 'getProfileDrivers', { id: self?.id ?? 'default' }))?.drivers ?? {}; } catch { drivers = {}; }
      offeringsNow = Object.values(drivers).filter((d) => d && typeof d === 'object' && d.kind === 'offering');
      return drivers;
    },
    /** The room self's offerings, as the shared-skills line shows them (from the last `getDrivers`). */
    mySkills() { return offeringsNow; },
    /** The room self's Nearby level (its disclosure under `nearby`; nothing set → `none`). While the room asks: none. */
    async level() { return (await this.levelState()).level; },
    /** The level and whether the self chose one (`set`) — the first-use question asks only when it did not. */
    async levelState() {
      const self = roomSelf?.() ?? null;
      // no self entering (none held, or the room still asks): nothing is shown — never the general persona by default
      if (!self?.id || self.asking === true) return { level: 'none', set: false };
      try {
        const disclosure = (await callSkill?.('agents', 'getProfileDisclosure', { id: self.id }))?.disclosure;
        return { level: nearbyLevelFrom(disclosure), set: nearbyLevelIsSet(disclosure) };
      } catch { return { level: 'none', set: false }; }
    },
    /**
     * Set the room self's level — through the one writer (`setNearbyLevel`), for THAT self. While the room asks who
     * enters there is no self to set it for.
     * @returns {Promise<{ok: boolean, reason?: string}>}
     */
    async setLevel(level) {
      const self = roomSelf?.() ?? null;
      if (self?.asking === true) return { ok: false, reason: 'asking' };
      if (!self?.id) return { ok: false, reason: 'not-a-self-here' };
      try { return (await callSkill?.('household', 'setNearbyLevel', { personaId: self.id, level })) ?? { ok: false, reason: 'no-answer' }; }
      catch (err) { return { ok: false, reason: String(err?.message ?? err) }; }
    },
    /**
     * THE FACE the room is told — derived from the room self's level, never from anything else the app knows: `none` →
     * none; a PERSONA → its own name (its pseudonym) at every level; the general persona → its handle at `handle`, its
     * presented name above it. While the room asks who enters: none.
     */
    async myFace() {
      try {
        const self = roomSelf?.() ?? null;
        if (self?.asking === true) return null;
        const level = await this.level();
        if (level === 'none') return null;
        if (self && self.id !== 'default') return self.name ? { label: String(self.name) } : null;
        const e = (await callSkill?.('pinboard', 'getMyProfile', {}))?.entry ?? {};
        const label = level === 'handle' ? (e.handle ?? null) : ownNameOf(e);   // above `handle`: the own name, one rule
        return label ? { label: String(label) } : null;
      } catch { return null; }
    },
    /**
     * ONE PERSONA NAME, ASKED ONCE (Frits 2026-11-30): a name typed for the card names the GENERAL persona when it has
     * none, so the room's face and the persona say it too. A persona has its own name and a named general persona keeps
     * its name: nothing is written for them (the card still carries what was typed).
     * @param {string} label
     * @returns {Promise<{ok: true, name: string}|{ok: false, reason: string}>}
     */
    async nameRoomSelf(label) {
      const name = typeof label === 'string' ? label.trim() : '';
      const self = roomSelf?.() ?? null;
      if (!self?.id || self.asking === true) return { ok: false, reason: 'not-a-self-here' };
      if (self.id !== 'default') return { ok: false, reason: 'persona' };
      if (!name) return { ok: false, reason: 'no-name' };
      try {
        const e = (await callSkill?.('pinboard', 'getMyProfile', {}))?.entry ?? {};
        if ((typeof e.handle === 'string' && e.handle.trim()) || (typeof e.displayName === 'string' && e.displayName.trim())) return { ok: false, reason: 'named' };
        const r = await callSkill?.('pinboard', 'setMyHandle', { handle: name });
        return r?.handle ? { ok: true, name: r.handle } : { ok: false, reason: r?.reason ?? r?.error ?? 'not-named' };
      } catch (err) { return { ok: false, reason: String(err?.message ?? err) }; }
    },
    /**
     * A card PREFILL from the room self ("vul in vanuit <naam>"): ONLY what its `nearby` release gives — nothing of
     * another self, never a marker key. The person sees it and sends it (the card itself stays typed: authored).
     * @returns {Promise<{label?: string}>}
     */
    async cardPrefill() {
      const self = roomSelf?.() ?? null;
      if (!self?.id || self.asking === true) return {};
      let released = {};
      try { released = (await callSkill?.('agents', 'getPersonaRelease', { id: self.id, contextId: NEARBY_CONTEXT }))?.released ?? {}; } catch { released = {}; }
      const pick = (k) => (typeof released?.[k] === 'string' && released[k].trim() ? released[k].trim() : (typeof released?.[k]?.value === 'string' ? released[k].value : null));
      const label = pick('realName') ?? pick('handle');
      return label ? { label } : {};
    },
    /**
     * What 'deel je kaart' hands over: the CONTACT CARD of the self this device entered the room as (a persona's own
     * card when it is there as a persona, never the general persona's by default), signed by that card's key over the
     * room key it is shared from. Nothing to share comes back as `{ reason }`, so the person can be told the true one:
     * `no-self` (no self entered: none held, or the room still asks), `no-card` (the self has no card), `no-address`
     * (the card names no address to write to: the publication lock is closed, all-or-nothing), `cannot-sign` (this
     * device does not hold that self's key).
     * @param {string} roomKey  the room key the card will be sent from
     * @returns {Promise<{card: string, sig: string}|{reason: 'no-self'|'no-card'|'no-address'|'cannot-sign'}>}
     */
    async myReachCard(roomKey) {
      const self = roomSelf?.() ?? null;
      if (!self?.id || self.asking === true) return { reason: 'no-self' };
      if (typeof roomKey !== 'string' || !roomKey) return { reason: 'cannot-sign' };   // no room key to sign for
      const id = self.id;
      let card = null;
      try { card = (await callSkill?.('pinboard', 'getContactShareQr', id === 'default' ? {} : { persona: id }))?.payload ?? null; } catch { card = null; }
      if (typeof card !== 'string' || !card) return { reason: 'no-card' };
      if (!decodeContactCard(card)?.peerAddr) return { reason: 'no-address' };
      let sig = null;
      try { sig = signAs?.(id, roomKey, card) ?? null; } catch { sig = null; }
      return typeof sig === 'string' && sig ? { card, sig } : { reason: 'cannot-sign' };
    },
    /**
     * A card that arrived in the room (already checked against its sender, nearbyRoomBinding.js) is decided at THE
     * CONTACT DOOR first (Frits 2026-12-04: nothing writes by itself without the person's permission): from someone
     * known, or someone the person shared their own card with in the room (`chosen`), it goes INTO THE BOOK the way a
     * scanned card does, recorded as added through the self that was in the room (the self they met); from anyone else
     * it is held on their message request (the door's hold), and Accept there puts it in the book. No door: nothing is
     * taken (fail closed).
     * @param {string} card
     * @param {{contactId?: string|null, address?: string|null, chosen?: boolean}} [m]  who the card names, and whether I asked
     * @returns {Promise<{ok: true}|{ok: false, reason: string}>}  reason 'held' / 'member' / 'blocked' / 'dropped': the door's
     */
    async takeReachCard(card, { contactId = null, address = null, chosen = false } = {}) {
      const self = roomSelf?.() ?? null;
      const persona = self?.id && self.asking !== true ? self.id : null;   // no self here: left unrecorded, never defaulted
      if (typeof door !== 'function') return { ok: false, reason: 'no-door' };
      // the address the card is for: the room self's own (the door reads the persona's policy from it); none: the door
      // fails closed to 'request'
      let to = null;
      try { to = persona ? decodeContactCard((await callSkill?.('pinboard', 'getContactShareQr', persona === 'default' ? {} : { persona }))?.payload ?? '')?.peerAddr ?? null : null; } catch { to = null; }
      let verdict = null;
      try { verdict = await door({ card, contactId: contactId ?? address, fromAddr: address ?? contactId, to, chosen: chosen === true }); }
      catch (err) { return { ok: false, reason: String(err?.message ?? err) }; }
      if (verdict !== 'known') return { ok: false, reason: typeof verdict === 'string' ? verdict : 'no-verdict' };
      try {
        const r = await callSkill?.('pinboard', 'addContactFromQr', { payload: card, ...(persona ? { persona } : {}) });
        return r?.contact ? { ok: true } : { ok: false, reason: r?.error ?? 'not-added' };
      } catch (err) { return { ok: false, reason: String(err?.message ?? err) }; }
    },
    /**
     * Accept on the room screen for a card the door held: the message request's OWN accept (the card into the book as a
     * scanned card, the request gone), for the self that was in the room. No accept composed: nothing (fail closed).
     * @param {string} contactId  the identity the card names (the request's `from`)
     * @returns {Promise<{accepted: boolean, reason?: string}>}
     */
    async acceptReachCard(contactId) {
      if (typeof acceptRequest !== 'function') return { accepted: false, reason: 'no-accept' };
      const self = roomSelf?.() ?? null;
      const persona = self?.id && self.asking !== true && self.id !== 'default' ? self.id : null;
      try { return (await acceptRequest(contactId, persona)) ?? { accepted: false, reason: 'no-answer' }; }
      catch (err) { return { accepted: false, reason: String(err?.message ?? err) }; }
    },
  };
}

/**
 * WHO ENTERS THE ROOM — it follows the switcher's set: one self ticked enters, no question; several → the last answer
 * (kept per device) while it is still ticked, else the room asks once. Until the room has an address per self, this is a
 * LABEL: the room can still tell two faces come from one device (the screen says so).
 * @param {{active: string[], held?: Array<{id: string}>, remembered?: string|null}} a
 * @returns {{self: string|null, ask: boolean, choices: string[]}}
 */
export function nearbyRoomSelf({ active = [], held = [], remembered = null } = {}) {
  const ids = new Set((held ?? []).map((h) => h?.id));
  const choices = (Array.isArray(active) ? active : []).filter((id) => !held?.length || ids.has(id));
  if (choices.length === 1) return { self: choices[0], ask: false, choices };
  if (remembered && choices.includes(remembered)) return { self: remembered, ask: false, choices };
  return { self: null, ask: choices.length > 1, choices };
}

/**
 * The room self as a painter shows it: "Je verschijnt hier als <naam>" — the general persona by its handle (what the
 * room actually sees), or "jij (nog geen naam)" while it has none — or the one question when several selves are ticked
 * and none was chosen yet, each choice named the same way.
 * @param {{self: string|null, ask: boolean, choices: string[]}} r  `nearbyRoomSelf`'s answer
 * @param {Array<{id: string, name?: string|null}>} held
 * @param {{handle?: string|null}} [o]  the general persona's handle
 */
export function nearbyRoomSelfView(r, held = [], { handle = null } = {}) {
  const general = (id) => (typeof handle === 'string' && handle.trim() ? { id, name: handle.trim() } : { id, nameKey: 'circle.nearbyScreen.no_name_yet' });
  const named = (id) => (id === 'default' ? general(id) : { id, name: (held ?? []).find((h) => h?.id === id)?.name ?? id });
  return { ask: r?.ask === true, self: r?.self ? named(r.self) : null, choices: (r?.choices ?? []).map(named) };
}

/**
 * The own line in the room, one answer for every shell: the name the room sees (`where`: 'menu' for the menu row, 'face'
 * under the face picker), the one question while several selves are ticked, or, under the level Nobody, that the room
 * sees no name (the other phones show only a count). A level still being read (null) is not Nobody.
 * @param {{ask?: boolean, self?: object|null}|null} view  `nearbyRoomSelfView`'s answer
 * @param {{level?: string|null, where?: 'menu'|'face'}} [o]
 * @returns {{key: string, name?: object}|null}  `name` is the self as the view names it (`name` or `nameKey`)
 */
export function nearbyAppearLine(view, { level = null, where = 'face' } = {}) {
  if (!view?.self) return view?.ask ? { key: 'circle.nearbyScreen.as_self_pick' } : null;
  if (level === 'none') return { key: 'circle.nearbyScreen.as_self_nobody' };
  return { key: where === 'menu' ? 'circle.nearbyScreen.menu_appear_as' : 'circle.nearbyScreen.as_self', name: view.self };
}

/**
 * What a shell hands the face as its room self: the chosen self (`{id, name}`), `{asking: true}` while the room asks — an
 * explicit state, so the face says nothing rather than falling back to the general persona — or null (one self: the
 * general persona as before).
 * @param {{self: string|null, ask: boolean}} r  `nearbyRoomSelf`'s answer
 * @param {Array<{id: string, name?: string|null}>} held
 */
export function roomSelfFor(r, held = []) {
  if (r?.ask) return { asking: true };
  if (!r?.self) return null;
  const h = (held ?? []).find((p) => p?.id === r.self);
  return h ? { id: h.id, name: h.name ?? null } : { id: r.self };
}
