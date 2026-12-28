/**
 * WHAT A CONTACT SEES OF YOU — chosen when you add them, changeable on their thread (L125, Frits 2026-09-24: "both").
 *
 * Every add path recorded the default persona and none let a person choose. The paths a person is PRESENT for —
 * a scan, a link, the add box — now ask first, with the default persona and your usual level prefilled; the thread
 * header can change either later. A card arriving with a message still records the default: nobody is there to ask.
 * This module is the whole of the logic; the shells paint a sheet and a control over it.
 *
 * A second you (see `contactPersona.js`): the PERSONA picks WHO this contact talks to — its own key, card, seal and
 * pair circle — and the LEVEL sets that persona's disclosure for the pair circle's context. Say it that way on every
 * surface: "dit contact kent een andere jij".
 *
 * The pair circle is founded only at the first exchange, and its id is the founder's to mint, so at the add there is
 * usually no circle to set the level for: the contact ROW records it (`revealPreset`), and the founding and the join
 * set it for the circle before its release is said (`pairRoster.js`). A pair circle that already exists gets it here.
 */
import { contactIdOf, contactParts, contactRowNamed } from './contactId.js';
import { decodeContactCard, contactCardFromLink, CONTACT_SCHEME } from './contactCardLink.js';

/** The card a payload is: the payload itself, or the card a shared link carries. */
const cardOf = (p) => {
  if (typeof p !== 'string' || p.trim().startsWith(CONTACT_SCHEME)) return p;
  const o = contactCardFromLink(p);
  return o.ok ? o.payload : p;
};
import { findPairCircle } from './pairRoster.js';
import { DEFAULT_PERSONA, personaOfContact } from './contactPersona.js';
import { personaPresetKeys } from './memberCards.js';
import { bookRowsOf } from './contactsSource.js';
import { loadOwnName } from './personLabel.js';
import { isKeylessContact, KEYLESS_REFUSAL } from '@onderling/item-types';
import {
  loadPersonas, loadPersonalRevealDefault, applyJoinRevealState, REVEAL_PRESETS,
} from '../core/wizards/joinGroupState.js';

/**
 * The pair circle with a contact, when this device holds one; null before it is founded. The shell hands in the pair
 * roster's own `pairCircleIdFor`; without it, the same lookup (`findPairCircle`), so the two never disagree.
 */
async function pairIdFor(contactWebid, { pairCircleIdOf = null, callSkill } = {}) {
  if (typeof contactWebid !== 'string' || !contactWebid) return null;
  if (typeof pairCircleIdOf === 'function') { try { return (await pairCircleIdOf(contactWebid)) ?? null; } catch { return null; } }
  let self = null;
  try { self = (await callSkill('pinboard', 'whoAmI', {}))?.webid ?? null; } catch { self = null; }
  return findPairCircle({ callSkill, contactWebid: contactParts(contactWebid).webid, self });
}

/**
 * The level a persona's disclosure for one context amounts to: the highest preset whose keys (and every lower
 * tier's) are all enabled. Nothing enabled is the floor, `handle` — the level a pseudonym is always at. A tier with
 * no persona keys of its own (`full` today) cannot be told from the one below it, so the read stops there: that is
 * why the contact row RECORDS the chosen level, and this is only the fallback for a row that records none.
 * @param {Record<string, {enabled?: boolean}>} ctx  `disclosure.perContext[contextId]`
 */
export function presetFromDisclosure(ctx) {
  const on = (k) => ctx?.[k]?.enabled === true;
  let level = REVEAL_PRESETS[0];
  for (let i = 0; i < REVEAL_PRESETS.length; i += 1) {
    const keys = personaPresetKeys(REVEAL_PRESETS[i]);
    if (!keys.length || !keys.every(on)) break;
    level = REVEAL_PRESETS[i];
  }
  return level;
}

/**
 * What the add sheet shows: who the card names, the personas to choose from, and the two prefills — the default
 * persona and your usual level. `null` when the payload is not a contact card (the shell adds nothing).
 * @returns {Promise<null|{payload: string, webid: string, name: string, personas: Array<{id,name}>, persona: string, revealPreset: string, presets: string[]}>}
 */
export async function contactAddSheetModel({ payload: given, callSkill, cardPointOf = null } = {}) {
  // a shared link (card + one-time token) is read as its card here; the add keeps the token (`addContactAs`)
  const payload = cardOf(given);
  const card = decodeContactCard(payload);
  if (!card) return null;
  const [personas, revealPreset] = await Promise.all([
    loadPersonas({ callSkill }).catch(() => []),
    loadPersonalRevealDefault({ callSkill }),
  ]);
  // the card's local points the person chose for this contact (her tap, `takeUpCardPointOnSheet`); the add records them
  const chosen = [];
  const pointNow = () => { try { return typeof cardPointOf === 'function' ? (cardPointOf(card.relays ?? [], { chosen: [...chosen] }) ?? null) : null; } catch { return null; } };
  const point = pointNow();
  return {
    payload,
    webid: card.webid,
    name: card.displayName || card.handle || card.webid,
    personas,
    persona: DEFAULT_PERSONA,
    revealPreset,
    presets: [...REVEAL_PRESETS],
    // where the first message to them will go, named before the add (the host's `agent.cardPointFor`); null: the card
    // names no connection point, or the host cannot say
    point,
    pointNow,
    chosen,
    // her own tap on a point left out as local: chosen for this contact only (`takeUpCardPointOnSheet`)
    canChoosePoint: point?.state === 'local',
  };
}

/**
 * THE PERSON CHOOSES THE CARD'S LEFT-OUT POINT FOR THIS CONTACT, on the add sheet (Frits 2026-12-27: a stranger's point
 * serves that one contact only). Nothing of hers changes: the point is not listed as one of her own and no circle
 * address is registered there. The choice rides the add onto the contact's row (`pointsChosen`), which is what lets the
 * send to them use it; the point is read again so the line says what is true now. Both shells call this and paint it.
 * @returns {Promise<{point: object|null, errorKey: string|null}>}
 */
export async function takeUpCardPointOnSheet(model) {
  if (model?.point?.state !== 'local' || !Array.isArray(model.chosen)) return { point: model?.point ?? null, errorKey: null };
  if (!model.chosen.includes(model.point.url)) model.chosen.push(model.point.url);
  const point = model.pointNow?.() ?? model.point;
  model.point = point;
  model.canChoosePoint = point?.state === 'local';
  return { point, errorKey: null };
}

/** The words for the card's point on the add sheet, as a locale key and its values: both shells say the same line. */
const CARD_POINT_LINE_KEYS = Object.freeze({
  known: 'circle.contacts.add_sheet.point_known',
  new:   'circle.contacts.add_sheet.point_new',
  local: 'circle.contacts.add_sheet.point_local',
  chosen: 'circle.contacts.add_sheet.point_chosen',
});
export function cardPointLine(point, name = '') {
  const key = point?.host ? CARD_POINT_LINE_KEYS[point.state] : null;
  return key ? { key, params: { point: point.host, name } } : null;
}

/**
 * A CONTACT WAS ADDED THROUGH THE SHEET: told to whoever shows the book. The add runs outside the Contacts list (the
 * scan route's painter, a link, the sheet's own hook), so the open list would keep showing the book as it was: it
 * listens here and reads again. A repaint signal on this device only: it carries nothing anywhere.
 * @param {(contact: object) => void} fn
 * @returns {() => void} stop listening
 */
const contactAddedListeners = new Set();
export function onContactAdded(fn) {
  if (typeof fn !== 'function') return () => {};
  contactAddedListeners.add(fn);
  return () => { contactAddedListeners.delete(fn); };
}
function tellContactAdded(contact) {
  for (const fn of [...contactAddedListeners]) { try { fn(contact); } catch { /* a screen that went away */ } }
}

/**
 * Add the contact AS the chosen persona, at the chosen level. The row records both; a pair circle already held with
 * them gets the level FIRST (a new contact has none yet: the founding sets it from the row). A level that fails to set
 * does not stop the add — the default disclosure is strict.
 */
export async function addContactAs({ callSkill, payload: given, persona = DEFAULT_PERSONA, revealPreset = null, pairCircleIdOf = null, adoptPoint = null, checkPoint = null, linkToken: tokenGiven = null, pointsChosen = null } = {}) {
  // a shared link: its card is added, its one-time token kept with the contact (L806); a bare card carries none
  const opened = typeof given === 'string' && !given.trim().startsWith(CONTACT_SCHEME) ? contactCardFromLink(given) : null;
  const payload = opened?.ok ? opened.payload : given;
  const linkToken = tokenGiven ?? (opened?.ok ? opened.token ?? null : null);
  const card = decodeContactCard(payload);
  const chosen = typeof persona === 'string' && persona ? persona : DEFAULT_PERSONA;
  const pairId = card ? await pairIdFor(contactIdOf(card.webid, chosen), { pairCircleIdOf, callSkill }) : null;
  if (pairId && revealPreset) {
    await applyJoinRevealState({ state: { persona: chosen, revealPreset }, callSkill, contextId: pairId }).catch(() => {});
  }
  // a card that came from a shared link keeps its one-time token: the first turn to them carries it (L806)
  // the card's local points she chose on the sheet, for this contact only (`takeUpCardPointOnSheet`)
  const picked = Array.isArray(pointsChosen) ? pointsChosen.filter((u) => typeof u === 'string' && u) : [];
  const r = await callSkill('pinboard', 'addContactFromQr', { payload, persona: chosen, ...(revealPreset ? { revealPreset } : {}), ...(typeof linkToken === 'string' && linkToken ? { linkToken } : {}), ...(picked.length ? { pointsChosen: picked } : {}) });
  if (r?.contact) tellContactAdded(r.contact);   // the open Contacts list reads again (`onContactAdded`)
  // a device with no relay of its own adopts the point the card brought (the host's `adoptInheritedPoint`), said once
  let adoptedSay = null;
  if (r?.contact && typeof adoptPoint === 'function') {
    try { adoptedSay = (await adoptPoint(r.contact))?.say ?? null; } catch { /* the contact is added regardless */ }
  }
  // the card's point is tried now that the contact is added (the add is the approval; the host's
  // `agent.cardPointAnswers`). Not awaited: the add is done, `pointChecked` resolves to the line a shell says when the
  // point did not answer, or to null.
  const pointChecked = r?.contact && card && typeof checkPoint === 'function'
    ? Promise.resolve().then(() => checkPoint(card.relays ?? [], { chosen: picked })).then((a) => cardPointSilentLine(a, card.displayName || card.handle || card.webid), () => null)
    : undefined;
  return (adoptedSay || pointChecked) ? { ...r, ...(adoptedSay ? { adoptedSay } : {}), ...(pointChecked ? { pointChecked } : {}) } : r;
}

/** The line for a card's point that did not answer when it was tried at the add; null when it answered or was not tried. */
export function cardPointSilentLine(checked, name = '') {
  return checked?.answers === false && checked.point?.host
    ? { key: 'circle.contacts.add_sheet.point_silent', params: { point: checked.point.host, name } }
    : null;
}

/**
 * What the thread header shows: the persona the row records (a row that records none shows the default — the
 * value the backfill writes where it can prove it) and the level that persona's disclosure for the pair circle
 * amounts to. A contact with no key (a person a hosting bot admitted through a keyless door) has no pair circle and
 * never will while it is keyless, so no pair circle's disclosure is read for it.
 */
export async function contactLensModel({ callSkill, row, pairCircleIdOf = null } = {}) {
  const webid = row?.webid ?? row?.contactId ?? null;
  const persona = personaOfContact(row) ?? DEFAULT_PERSONA;
  const personas = await loadPersonas({ callSkill }).catch(() => []);
  const pairId = isKeylessContact(row ?? { webid }) ? null : await pairIdFor(contactIdOf(contactParts(webid).webid, contactParts(webid).persona ?? row?.persona), { pairCircleIdOf, callSkill });
  let revealPreset = REVEAL_PRESETS.includes(row?.revealPreset) ? row.revealPreset : null;
  if (!revealPreset && pairId) {
    try {
      const view = await callSkill('agents', 'getPersonaView', { id: persona });
      revealPreset = presetFromDisclosure(view?.disclosure?.perContext?.[pairId] ?? {});
    } catch { revealPreset = null; }
  }
  if (!revealPreset) revealPreset = await loadPersonalRevealDefault({ callSkill });
  return { webid, persona, personas, revealPreset, presets: [...REVEAL_PRESETS] };
}

/**
 * Change what a contact sees: record the persona on the row (it travels to the person's other devices), set the
 * level for the pair circle, and — when the pair circle exists — say the new persona's release there. A release
 * replaces the previous one whole (`member-props` clears what the new release does not say), so a narrower persona
 * narrows what the roster shows. What the contact already saw, they saw.
 * @param {object} a
 * @param {boolean} [a.pairCircleExists]  whether this device holds the pair circle; asked of `listMyCircles` when not said
 * @param {(circleId: string, personaId: string) => Promise<*>} [a.shareRelease]
 */
export async function changeContactLens({
  callSkill, contactId, persona, revealPreset = null, shareRelease = null, pairCircleExists = undefined, pairCircleIdOf = null,
} = {}) {
  const chosen = typeof persona === 'string' && persona ? persona : DEFAULT_PERSONA;
  // A contact with no key sees no persona of yours: there is no pair circle to say a release on. Refused, nothing written.
  let held = null;
  try { held = contactRowNamed(bookRowsOf(await callSkill('pinboard', 'listContacts', {})), contactId); } catch { held = null; }
  if (isKeylessContact(held ?? { webid: contactParts(contactId).webid })) return { error: KEYLESS_REFUSAL, releaseShared: false };
  const row = await callSkill('pinboard', 'setContactPersona', { webid: contactParts(contactId).webid, from: contactParts(contactId).persona ?? held?.persona ?? DEFAULT_PERSONA, persona: chosen, ...(revealPreset ? { revealPreset } : {}) });
  if (row?.error) return { error: row.error, releaseShared: false };
  const now = contactIdOf(contactParts(contactId).webid, chosen);   // the contact it is from here on
  const pairId = await pairIdFor(now, { pairCircleIdOf, callSkill });
  if (pairId && revealPreset) {
    await applyJoinRevealState({ state: { persona: chosen, revealPreset }, callSkill, contextId: pairId }).catch(() => {});
  }
  let exists = pairCircleExists;
  if (exists === undefined && pairId) {
    try {
      const r = await callSkill('pinboard', 'listMyCircles', {});
      exists = (Array.isArray(r?.circles) ? r.circles : []).some((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id)) === pairId);
    } catch { exists = false; }
  }
  let releaseShared = false;
  if (pairId && exists && typeof shareRelease === 'function') {
    try { await shareRelease(pairId, chosen); releaseShared = true; } catch { releaseShared = false; }
  }
  return { contact: row?.contact ?? null, contactId: now, releaseShared };
}

/**
 * Who you are in a contact's thread: the persona this contact knows (the row records it; none recorded is the
 * default), named as the header's avatar shows it: a persona by its name, the default persona by the profile's display
 * name (`ownName`), never the word "You" while there is a name. Tapping that avatar opens the lens.
 * @param {object|null} row  the contact's book row
 * @param {Array<{id: string, name: string}>} personas
 * @param {{t?: Function, ownName?: string|null}} [o]
 * @returns {{id: string, name: string}}
 */
export function contactThreadSelf(row, personas = [], { t = (k) => k, ownName = null } = {}) {
  const id = personaOfContact(row) ?? DEFAULT_PERSONA;
  const p = (Array.isArray(personas) ? personas : []).find((x) => x?.id === id);
  if (id !== DEFAULT_PERSONA) return { id, name: p?.name || id };
  // the default persona is the person under their own name (the profile's display name), never the word "You"; only a
  // profile with no name at all yet leaves the word as the one thing to say
  const own = typeof ownName === 'string' ? ownName.trim() : '';
  return { id, name: own || t('circle.switcher.you') };
}

/**
 * The same, reading the personas and the person's own name through the waist (both shells' header). The own name is
 * `loadOwnName`'s: the card's name, else the name they joined with (the join's fold saves only that one).
 */
export async function contactThreadSelfFor({ callSkill, row, t } = {}) {
  const [personas, ownName] = await Promise.all([
    loadPersonas({ callSkill }).catch(() => []),
    loadOwnName({ callSkill }),
  ]);
  return contactThreadSelf(row, personas, { t, ownName });
}

