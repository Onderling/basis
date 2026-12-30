/**
 * ENROLL OFFER — the add-a-device QR (`onderling-enroll://`): the transport bootstrap a fresh
 * install needs so the enrolled boot can reach the world without hand-carried knowledge.
 *
 * The ceremony itself is untouched: the recovery PHRASE is typed on the NEW device, never
 * transmitted — that is the enrollment authority, and it stays out of this offer entirely. What
 * the offer carries is the NON-SECRET context the new device cannot derive from the phrase:
 *
 *   • a relay hint — where this person's circles are reachable;
 *   • per circle: the id, the handle used there, and the EXISTING device's per-circle address —
 *     the SIBLING the new device announces its own fresh address to, and pulls membership +
 *     governance catch-up from (the roster rebuilds by fold admission; the rules doc arrives by
 *     the rules-update rider).
 *
 * Public by design, exactly like the connect offer: whoever holds it learns circle ids and one
 * member's per-circle addresses — the same facts every circle member already holds — and can DO
 * nothing with it: enrolling still takes the phrase. A DISTINCT scheme from `onderling-connect://`
 * on purpose (recorded rule): enrolling makes a DEVICE (keys, ceremony, phrase), connecting makes
 * a CONNECTION (ticks only), and a QR code is the one moment a person is choosing between them.
 *
 *   existing device                          new device (fresh install)
 *   ───────────────                          ──────────────────────────
 *   buildEnrollOffer → show QR / copy ──▶    scan or paste, STASH (plain storage — non-secret)
 *                                            type the PHRASE (the ceremony, unchanged) → reload
 *                                            boot: consumeEnrollOffer —
 *                                              registry membership records (future boots reopen)
 *                                              install per-circle identities
 *                                              announce own address to the sibling
 *                                              pull membership + governance catch-up from it
 */
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { CIRCLE_ADDRESS_ANNOUNCE_KIND, ownAnnouncementFor, announceOwnCircleAddress } from './circleAddressAnnounce.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from './membershipRail.js';
import { GOV_CATCHUP_REQUEST } from './governanceCatchUp.js';
import { KEY_CATCHUP_SUBTYPES } from './keyRail.js';
import nacl from 'tweetnacl';
import { secretboxSeal, secretboxOpen } from '@onderling/core';   // secretbox behind the port a shell may speed up (L619)
import { parseUntrustedJson, Bootstrap, verifyDeviceDelegation, authorityPubKeyB64Of,
  packValue, unpackValue, checksum, checkedBody, base32FromBytes, bytesFromBase32 } from '@onderling/core';
import { RECOVERY_SEAL_LABEL } from '../core/agent/personaVault.js';

/** A persona's id (a minted label, never a name). */
const PERSONA_ID = /^p-[0-9a-f]{12}$/;

/** The scheme. Distinct from `onderling-connect://` — see the header. */
/**
 * How long a new device waits for a sibling's roster seed before it says the circle is not complete. A FIRST contact
 * to a sibling's device address can take most of ten seconds on a busy device (measured: the answer at 5.7 s, the
 * parcel at 8.3 s), so ten was a race under load; the request is re-sent every 2.5 s meanwhile, so a sibling that is
 * there costs no extra time — only one that is truly absent makes the enrol wait this long.
 */
const ENROL_SEED_WAIT_MS = param({ key: 'enrol.seedWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });

export const ENROLL_SCHEME = 'onderling-enroll://';

/** Where a scanned/pasted offer waits out the ceremony reload (plain storage — it is public data). */
export const ENROLL_OFFER_STORAGE_KEY = storageName('enrollOffer');

// The wire form: the body packed losslessly (core `packValue`: a key or an id costs its bytes), a checksum, base32 —
// which a QR packs in alphanumeric mode. Add a device carries one record per circle, and at 23 circles the old
// base64-of-JSON was too big for any QR (the screen drew nothing, 2026-12-23).
const wire = {
  encode(obj) { const body = packValue(obj); return base32FromBytes([...body, ...checksum(body)]); },
  decode(str) {
    if (!/^[0-9A-Za-z]+$/.test(str)) throw new Error('not base32');
    const body = checkedBody(bytesFromBase32(str));
    if (!body) throw new Error('cut or altered');
    return unpackValue(body);
  },
};

/**
 * Build the offer URI the existing device shows.
 * @param {object} a
 * @param {string[]} [a.relays]   relay url hint(s)
 * @param {Array<{id: string, handle?: ?string, address: string}>} a.circles
 *   per circle: the id, the handle this person uses there (null when unknown — the registry write
 *   is then skipped at consume, the live bootstrap still runs), and the EXISTING device's proven
 *   per-circle address (the sibling target).
 * @returns {string} an `onderling-enroll://…` URI
 */
/** A restore's points on the offer: `[url, circleId]` pairs, both non-empty strings; anything else is dropped. */
const pointsOut = (points) => (Array.isArray(points) ? points : [])
  .filter((p) => p && typeof p.url === 'string' && p.url && typeof p.circleId === 'string' && p.circleId)
  .map((p) => [p.url, p.circleId]);
const pointsIn = (t) => (Array.isArray(t) ? t : [])
  .filter((p) => Array.isArray(p) && typeof p[0] === 'string' && p[0] && typeof p[1] === 'string' && p[1])
  .map(([url, circleId]) => ({ url, circleId }));

/** The name chosen for one circle only, compact on the offer: `n` = `[handle|null, at]` (a clear is a mark too). */
const chosenNameOut = (m) => (m && Number.isFinite(m.at) && (m.handle === null || (typeof m.handle === 'string' && m.handle)) ? { n: [m.handle, m.at] } : {});
const chosenNameIn = (n) => (Array.isArray(n) && Number.isFinite(n[1]) && (n[0] === null || (typeof n[0] === 'string' && n[0])) ? { chosenName: { handle: n[0], at: n[1] } } : {});

export function encodeEnrollOffer({ relays = [], circles = [], sealed = null, introduce = null, points = [] } = {}) {
  const c = (Array.isArray(circles) ? circles : [])
    .filter((x) => x && typeof x.id === 'string' && x.id && typeof x.address === 'string' && x.address)
    .map((x) => ({
      id: x.id,
      ...(typeof x.handle === 'string' && x.handle ? { h: x.handle } : {}),
      a: x.address,
      ...chosenNameOut(x.chosenName),
      // `m` — the address is ANOTHER MEMBER's, not a sibling's (the recovery file's bootstrap): the
      // roster came with the file, so there is nothing to seed; the device announces itself to the
      // members and pulls the lanes from them. `o` — the other members, for the same. Absent = a
      // sibling, as before.
      ...(x.member === true ? { m: 1 } : {}),
      ...(Array.isArray(x.others) && x.others.length ? { o: x.others.filter((u) => typeof u === 'string' && u) } : {}),
      // `s` — the persona this circle is joined as. Only ever on the NEW device's own stash (`offerWithPersonaCircles`): the
      // offer it was shown carries a persona's circles sealed, never in the clear.
      ...(typeof x.persona === 'string' && PERSONA_ID.test(x.persona) ? { s: x.persona } : {}),
    }));
  const hasSealed = typeof sealed === 'string' && sealed;
  const t = pointsOut(points);
  // a person whose circles are all under personas offers none in the clear: the sealed part carries them; a restore whose
  // circles have nobody else in them offers only the points to take up (`t`)
  if (c.length === 0 && !hasSealed && t.length === 0) throw new Error('encodeEnrollOffer: at least one circle with an address is required');
  const r = (Array.isArray(relays) ? relays : []).filter((u) => typeof u === 'string' && u);
  return ENROLL_SCHEME + wire.encode({
    v: 1, ...(r.length ? { r } : {}), c,
    // `t` — the points a RESTORE takes up, each `[url, circleId]` (recoveryBootstrap.js `restorePointsOf`): the circles no
    // entry above takes care of. Only ever on the restored device's own stash.
    ...(t.length ? { t } : {}),
    ...(hasSealed ? { s: sealed } : {}),
    // `i` — the offering device's records, opened and verified at the ceremony. Only ever on the NEW device's own stash.
    ...(Array.isArray(introduce) && introduce.length ? { i: introduce } : {}),
  });
}

/**
 * Parse an offer. Deny-safe: every failure is a REASON, never a partial object.
 * @param {string} uri
 * @returns {{ok:true, relays:string[], circles:Array<{id:string, handle:?string, address:string, member:boolean, others:string[]}>}
 *          |{ok:false, reason:'not-an-enroll-uri'|'unreadable'|'wrong-version'|'incomplete'}}
 */
export function parseEnrollOffer(uri) {
  if (typeof uri !== 'string' || !uri.trim().startsWith(ENROLL_SCHEME)) return { ok: false, reason: 'not-an-enroll-uri' };
  let body;
  try { body = wire.decode(uri.trim().slice(ENROLL_SCHEME.length)); }
  catch { return { ok: false, reason: 'unreadable' }; }
  if (!body || typeof body !== 'object') return { ok: false, reason: 'unreadable' };
  if (body.v !== 1) return { ok: false, reason: 'wrong-version' };
  const circles = (Array.isArray(body.c) ? body.c : [])
    .filter((x) => x && typeof x.id === 'string' && x.id && typeof x.a === 'string' && x.a)
    .map((x) => ({
      id: x.id,
      handle: typeof x.h === 'string' && x.h ? x.h : null,
      address: x.a,
      ...chosenNameIn(x.n),
      member: x.m === 1,
      others: (Array.isArray(x.o) ? x.o : []).filter((u) => typeof u === 'string' && u),
      ...(typeof x.s === 'string' && PERSONA_ID.test(x.s) ? { persona: x.s } : {}),
    }));
  const points = pointsIn(body.t);
  if (circles.length === 0 && !(typeof body.s === 'string' && body.s) && points.length === 0) return { ok: false, reason: 'incomplete' };
  const relays = (Array.isArray(body.r) ? body.r : []).filter((u) => typeof u === 'string' && u);
  return {
    ok: true, relays, circles, points,
    sealed: typeof body.s === 'string' && body.s ? body.s : null,
    introduce: (Array.isArray(body.i) ? body.i : []).filter((r) => r && typeof r === 'object' && typeof r.pubKey === 'string' && typeof r.profileId === 'string'),
  };
}

/** The enrol op's param the shells paint as the persona PICKER (checkboxes from `openOfferPersonas`), never a text field. */
export const ENROL_PERSONAS_PARAM = 'personas';
/** …and whether the general persona comes too (the picker's first row; off only when another self is ticked). */
export const ENROL_GENERAL_PARAM = 'withDefault';

/**
 * THE PICKER, one model both shells paint. The general persona is a row like any persona, ticked by default; a device
 * holds at least one self, so the LAST ticked self cannot be unticked. The device speaks as the first ticked (the
 * general persona whenever it is ticked) — its PRIMARY.
 * @param {Record<string, any>} values  the flow's drafts
 * @returns {{withDefault: boolean, personas: string[]}}
 */
export function enrolPickState(values = {}) {
  const personas = Array.isArray(values?.[ENROL_PERSONAS_PARAM]) ? values[ENROL_PERSONAS_PARAM].filter((id) => typeof id === 'string') : [];
  return { withDefault: values?.[ENROL_GENERAL_PARAM] !== false, personas };
}

/**
 * Tick or untick one self ('default' = the general persona). Unticking the last ticked self is refused.
 * @returns {{state: {withDefault: boolean, personas: string[]}, refused?: 'last-self'}}
 */
export function togglePick(state, id) {
  const on = id === 'default' ? state.withDefault : state.personas.includes(id);
  const count = (state.withDefault ? 1 : 0) + state.personas.length;
  if (on && count <= 1) return { state, refused: 'last-self' };
  if (id === 'default') return { state: { ...state, withDefault: !on } };
  return { state: { ...state, personas: on ? state.personas.filter((p) => p !== id) : [...state.personas, id] } };
}

/** The rows to paint: the general persona first (its name is the switcher's), then the offer's personas. */
export function pickerRows(listed = [], state) {
  return [
    { id: 'default', nameKey: 'circle.switcher.you', checked: state.withDefault },
    ...listed.map((p) => ({ id: p.id, name: p.name ?? p.id, checked: state.personas.includes(p.id) })),
  ];
}

/** The self this device will speak as: the general persona when ticked, else the first ticked persona. */
export function pickPrimary(state) { return state.withDefault ? 'default' : (state.personas[0] ?? null); }

/** What the picker hands the enrol ceremony. */
export function enrolPickArgs(state) { return { [ENROL_PERSONAS_PARAM]: [...state.personas], [ENROL_GENERAL_PARAM]: state.withDefault }; }

/**
 * The picker for a shell with no checkboxes (the box's command line): personas named by id or by name (any case), the
 * general persona unless left out. Same model: a device holds at least one self, so leaving the general persona out with
 * nothing else picked is refused. A name the offer does not hold is reported, never guessed.
 * @param {Array<{id: string, name: string|null}>} listed  `openOfferPersonas`
 * @param {string[]} names
 * @param {{withDefault?: boolean}} [o]
 * @returns {{state: {withDefault: boolean, personas: string[]}, unknown: string[], refused?: 'last-self'}}
 */
export function pickByNames(listed = [], names = [], { withDefault = true } = {}) {
  const personas = [];
  const unknown = [];
  for (const n of names) {
    const want = String(n ?? '').trim();
    const hit = listed.find((p) => p.id === want || (typeof p.name === 'string' && p.name.toLowerCase() === want.toLowerCase()));
    if (!hit) unknown.push(want);
    else if (!personas.includes(hit.id)) personas.push(hit.id);
  }
  if (!withDefault && personas.length === 0) return { state: { withDefault: true, personas: [] }, unknown, refused: 'last-self' };
  return { state: { withDefault, personas }, unknown };
}

/* ── The sealed part: the personas and the offering device, ONE box sealed to the phrase ─────────
 * The offer is public by design, so two things never ride it in the clear:
 * - the person's personas, each with its circles: a list of them in one offer would tell anyone who sees it that they
 *   are one person. Only the device the phrase is typed into reads which personas there are, and picks. A device that
 *   shows an offer without the root resident (delegation custody) runs no persona to offer: it seals none (`p` absent).
 * - the offering device's DELEGATION RECORD per self it runs (its device address there, signed by the persona's
 *   authority), with each persona's circle-root EPOCH. After the switch to one address per persona per circle the new
 *   device shares every circle address with the one showing the offer, so nothing in a circle introduces them; and a
 *   device address is on no roster. The epoch in the clear would tell anyone with a photo of the code how many full
 *   devices were ever revoked.
 * Both go in ONE box, packed (core `packValue`); two boxes, each JSON padded to 512 bytes, made the offer too big for any
 * QR at 23 circles (the phone walk, 2026-12-24). ITS KEY FOLLOWS THE LEVEL of what is in it:
 * - with the personas (the root resident): a key from the RECOVERY SEAL and the ROOT (`enroll-personas`) together. The
 *   seal alone is on every device, a lost delegated one too: with it and a photo of a later code anyone would read
 *   every persona. The personas stay at the root's level, where they were before the one box.
 * - without them (a delegated device offers no persona): the seal's key alone, so that device can still offer.
 * The new device has the phrase, derives both, and opens with the one that fits. */
const SEALED_LABEL = 'enroll-sealed';
const PERSONAS_LABEL = 'enroll-personas';
/** The sealed part's plaintext is padded to a multiple of this many bytes. 256: the code goes from the person's own
 *  screen to their own new device, and what a step of 256 tells a camera over the shoulder is a rough size (a few
 *  personas or many), never who; smaller would say more, and 512 made the code too big at 23 circles. */
const SEALED_STEP = 256;
const bytesB64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const bytesFrom = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
/** The box's key: the seal's alone, or (`rootPart`: the root's `enroll-personas` seed) the seal's and the root's together. */
const sealedKey = (sealSeed, rootPart = null) => nacl.hash(new Uint8Array([...sealSeed, ...(rootPart ?? []), ...new TextEncoder().encode(SEALED_LABEL)])).slice(0, 32);

/**
 * Seal the offer's private part.
 * @param {Uint8Array} sealSeed  the recovery seal's seed (`root.deriveAgentSeed(RECOVERY_SEAL_LABEL)`, or the device's copy)
 * @param {object} [o]
 * @param {Array<{id: string, name?: string, circles?: Array<{id: string, handle?: ?string, address: string, chosenName?: object}>}>|null} [o.personas]
 *   the person's personas, with the root resident; null on a device without it (none sealed)
 * @param {Record<string, object>} [o.records]  self id → this device's delegation record under it
 * @param {Record<string, number>} [o.epochs]  persona id → its current circle-root epoch (what a new device is handed)
 * @param {{deriveAgentSeed: Function}|null} [o.root]  the resident root: required with `personas` (the key is then the
 *   seal's and the root's), never asked without them
 * @returns {string|null}  null also for personas without the root: never sealed under the weaker key
 */
export function sealOfferPart(sealSeed, { personas = null, records = {}, epochs = {}, root = null } = {}) {
  if (!(sealSeed instanceof Uint8Array) || sealSeed.length < 32) return null;
  let rootPart = null;
  if (personas != null) {
    try { rootPart = root?.deriveAgentSeed?.(PERSONAS_LABEL) ?? null; } catch { rootPart = null; }
    if (!(rootPart instanceof Uint8Array) || rootPart.length < 32) return null;
  }
  const p = Array.isArray(personas) ? personas.filter((x) => x && typeof x.id === 'string' && x.id).map((x) => ({
    id: x.id, ...(typeof x.name === 'string' && x.name ? { name: x.name } : {}),
    // the persona's circles, as the clear part lists the default's: id, handle, this device's address there
    ...(Array.isArray(x.circles) && x.circles.length ? { c: x.circles.filter((c) => c && typeof c.id === 'string' && typeof c.address === 'string')
      .map((c) => ({ id: c.id, ...(c.handle ? { h: c.handle } : {}), a: c.address, ...chosenNameOut(c.chosenName) })) } : {}),
  })) : null;
  const body = packValue({
    ...(p ? { p } : {}),
    r: records && typeof records === 'object' ? records : {},
    e: epochs && typeof epochs === 'object' ? epochs : {},
  });
  // a length in front (4 bytes), then the body, then zeros to the step: the length of the box says only the step count
  const plain = new Uint8Array(4 + body.length + ((SEALED_STEP - ((4 + body.length) % SEALED_STEP)) % SEALED_STEP));
  new DataView(plain.buffer).setUint32(0, body.length);
  plain.set(body, 4);
  const nonce = nacl.randomBytes(24);
  const box = secretboxSeal(plain, nonce, sealedKey(sealSeed, rootPart));
  const out = new Uint8Array(nonce.length + box.length);
  out.set(nonce); out.set(box, nonce.length);
  return bytesB64(out);
}

/** The offer's sealed part, opened with the phrase: `{p?, r, e}`, or null when it carries none or the phrase is another. */
function openOfferPart(uri, mnemonic) {
  const parsed = typeof uri === 'string' ? parseEnrollOffer(uri) : uri;
  if (!parsed?.ok || !parsed.sealed) return null;
  try {
    const root = Bootstrap.fromMnemonic(String(mnemonic ?? '').trim());
    const raw = bytesFrom(parsed.sealed);
    const seal = root.deriveAgentSeed(RECOVERY_SEAL_LABEL);
    // the root's level first (a box with personas), then the seal's (a delegated device's): the one that fits opens it
    const opened = secretboxOpen(raw.slice(24), raw.slice(0, 24), sealedKey(seal, root.deriveAgentSeed(PERSONAS_LABEL)))
      ?? secretboxOpen(raw.slice(24), raw.slice(0, 24), sealedKey(seal));
    if (!opened || opened.length < 4) return null;
    const n = new DataView(opened.buffer, opened.byteOffset, opened.byteLength).getUint32(0);
    if (n > opened.length - 4) return null;
    const both = unpackValue(opened.slice(4, 4 + n));
    return both && typeof both === 'object' && !Array.isArray(both) ? both : null;
  } catch { return null; }
}

/**
 * Each persona's circle-root epoch the offering device holds, opened with the phrase — `{}` when none. The new device is
 * handed that epoch's root (the seed derives from the phrase; only the number travels).
 * @returns {Record<string, number>}
 */
export function openOfferEpochs(uri, mnemonic) {
  const e = openOfferPart(uri, mnemonic)?.e;
  if (!e || typeof e !== 'object' || Array.isArray(e)) return {};
  return Object.fromEntries(Object.entries(e).filter(([pid, n]) => (pid === 'default' || PERSONA_ID.test(pid)) && Number.isInteger(n) && n >= 0 && n < 1024));
}

/**
 * The offering device's records, opened with the phrase — `{}` when the offer carries none or the phrase is not the one
 * it was sealed to. Unverified here: the ceremony verifies each under the persona's authority before it keeps one.
 * @param {string|object} uri  the offer, or the offer as `parseEnrollOffer` returns it
 * @param {string} mnemonic
 * @returns {Record<string, object>}
 */
export function openOfferDevices(uri, mnemonic) {
  try {
    const map = openOfferPart(uri, mnemonic)?.r;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
    return Object.fromEntries(Object.entries(map).filter(([pid, r]) => (pid === 'default' || PERSONA_ID.test(pid)) && r && typeof r === 'object' && typeof r.pubKey === 'string'));
  } catch { return {}; }
}

/**
 * The words a shell shows for an offer that could not be built: its own line for a device without the recovery seal
 * (it cannot introduce a new device — a phrase ceremony on it leaves one), the general line for the rest.
 * @param {{ok?: boolean, error?: string}|null} built  what `buildEnrollOffer` returned
 * @returns {string}  a locale key
 */
export function enrollOfferErrorKey(built) {
  return built?.error === 'no-recovery-seal' ? 'circle.enroll.offer_no_seal' : 'circle.enroll.offer_error';
}


/**
 * The offering device's records this NEW device keeps, at its ceremony (the phrase in hand): opened from the offer, and
 * each kept only if it is signed by the AUTHORITY of a persona this device now holds — the phrase derives each authority,
 * so a record the offer could not have come by honestly is dropped here.
 * @param {string|object} uri  the offer
 * @param {string} mnemonic
 * @param {string[]} held  the personas this device holds after the ceremony ('default' included when it does)
 * @returns {object[]}  the records to introduce this device to, at its first boot
 */
export function offeredDevicesFor(uri, mnemonic, held = []) {
  const opened = openOfferDevices(uri, mnemonic);
  if (!Object.keys(opened).length) return [];
  let root;
  try { root = Bootstrap.fromMnemonic(String(mnemonic ?? '').trim()); } catch { return []; }
  const out = [];
  for (const pid of new Set(Array.isArray(held) ? held : [])) {
    const rec = opened[pid];
    if (!rec || rec.profileId !== pid || rec.revoked === true) continue;
    try {
      if (verifyDeviceDelegation(rec) && rec.by === authorityPubKeyB64Of(root.deriveProfileAuthority(pid))) out.push(rec);
    } catch { /* not this person's: not kept */ }
  }
  return out;
}


/**
 * The personas an offer names, opened with the phrase the person typed — `[]` when it names none, or the phrase is not
 * the one it was sealed to (never an error: the picker then offers the default only).
 * @param {string|object} uri  the offer, or the offer as `parseEnrollOffer` returns it
 * @param {string} mnemonic
 * @returns {Array<{id: string, name: string|null, circles: Array<{id: string, handle: string|null, address: string}>}>}
 */
export function openOfferPersonas(uri, mnemonic) {
  const list = openOfferPart(uri, mnemonic)?.p;
  return (Array.isArray(list) ? list : []).filter((p) => p && typeof p.id === 'string' && PERSONA_ID.test(p.id)).map((p) => ({
    id: p.id, name: typeof p.name === 'string' ? p.name : null,
    circles: (Array.isArray(p.c) ? p.c : []).filter((c) => c && typeof c.id === 'string' && c.id && typeof c.a === 'string' && c.a)
      .map((c) => ({ id: c.id, handle: typeof c.h === 'string' && c.h ? c.h : null, address: c.a, ...chosenNameIn(c.n) })),
  }));
}
/**
 * The offer as the NEW device keeps it after the ceremony: the picked personas' circles opened (the phrase is in hand
 * only now) and added to its own stash, each tagged with the persona it is joined as, so the boot's consume rejoins them
 * AS that persona. Never shown or shared: it is the device's own bootstrap.
 * @param {string|object} uri  the offer, or the offer as `parseEnrollOffer` / `pendingEnrollOffer` return it
 * @param {string} mnemonic
 * @param {string[]} picked
 * @returns {string|null}  the offer to stash, or null when it adds nothing
 */
export function offerWithPersonaCircles(uri, mnemonic, picked = []) {
  const parsed = typeof uri === 'string' ? parseEnrollOffer(uri) : uri;
  if (!parsed?.ok) return null;
  const want = new Set((Array.isArray(picked) ? picked : []).filter((id) => typeof id === 'string'));
  const added = openOfferPersonas(parsed, mnemonic).filter((p) => want.has(p.id))
    .flatMap((p) => p.circles.map((c) => ({ ...c, persona: p.id })));
  if (added.length === 0) return null;
  const have = new Set(parsed.circles.map((c) => c.id));
  return encodeEnrollOffer({
    relays: parsed.relays,
    circles: [...parsed.circles, ...added.filter((c) => !have.has(c.id))],
    sealed: parsed.sealed,
  });
}

/* ── The link form — the same offer as a clickable https URL ──────────────────────────────────
 * A custom scheme is scannable but not clickable in a browser; the LINK form wraps the identical
 * payload in the web app's own URL (`…/#enroll=<payload>`), so the person chooses how to share:
 * scan the QR, or send the link. The web app reads the hash at load, stashes the offer, and opens
 * the enroll flow. Same public-by-design posture — the link carries exactly what the QR carries. */

export const ENROLL_LINK_PARAM = 'enroll';

/**
 * The clickable form of an offer URI.
 * @param {string} appUrl  the web app's base URL (origin + path, no hash)
 * @param {string} uri     an `onderling-enroll://…` offer (validated)
 * @returns {{ok:true, link:string}|{ok:false, reason:string}}
 */
export function enrollOfferLink(appUrl, uri) {
  const parsed = parseEnrollOffer(uri);
  if (!parsed.ok) return parsed;
  if (typeof appUrl !== 'string' || !/^https?:\/\//.test(appUrl)) return { ok: false, reason: 'bad-app-url' };
  const base = appUrl.split('#')[0];
  return { ok: true, link: `${base}#${ENROLL_LINK_PARAM}=${uri.trim().slice(ENROLL_SCHEME.length)}` };
}

/**
 * Recover the offer from a link (or from a raw location hash). Accepts a full href, a bare
 * `#enroll=…` hash, or — for one paste box that takes anything — a raw `onderling-enroll://` URI.
 * @param {string} hrefOrHash
 * @returns {{ok:true, uri:string, relays:string[], circles:object[]}|{ok:false, reason:string}}
 */
export function enrollOfferFromLink(hrefOrHash) {
  if (typeof hrefOrHash !== 'string' || !hrefOrHash) return { ok: false, reason: 'not-an-enroll-link' };
  const s = hrefOrHash.trim();
  if (s.startsWith(ENROLL_SCHEME)) {
    const parsed = parseEnrollOffer(s);
    return parsed.ok ? { ...parsed, uri: s } : parsed;
  }
  const hashIdx = s.indexOf('#');
  const hash = hashIdx >= 0 ? s.slice(hashIdx + 1) : s;
  const m = new RegExp(`(?:^|&)${ENROLL_LINK_PARAM}=([^&]+)`).exec(hash);
  if (!m) return { ok: false, reason: 'not-an-enroll-link' };
  const uri = ENROLL_SCHEME + m[1];
  const parsed = parseEnrollOffer(uri);
  return parsed.ok ? { ...parsed, uri } : parsed;
}

/* ── The stash — the offer must survive the ceremony's reload ─────────────────────────────────
 * `storage` is duck-typed {getItem, setItem, removeItem} (localStorage on web, AsyncStorage on
 * mobile — both shapes work; results are awaited). Plain storage on purpose: the offer is public
 * data, and the sealed vaults are re-keyed mid-ceremony — exactly the wrong home for it. */

export async function stashEnrollOffer(storage, uriOrLink, { keepIntroduce = false, keepPoints = false } = {}) {
  // One paste box takes anything: the raw `onderling-enroll://` code OR the clickable link form.
  const parsed = enrollOfferFromLink(uriOrLink);
  if (!parsed.ok) return parsed;
  // The introduction (`i`) is the CEREMONY's to write — opened and verified with the phrase in hand. A scanned or pasted
  // offer never carries one into the stash: it would name devices to wait on from whoever made the code. The same for a
  // restore's points (`t`): the restore's own to write (`keepPoints`), never a code's way to set this device's relay.
  let uri = parsed.uri;
  const inner = parseEnrollOffer(uri);
  const dropIntroduce = !keepIntroduce && inner.ok && inner.introduce?.length > 0;
  const dropPoints = !keepPoints && inner.ok && inner.points?.length > 0;
  if (dropIntroduce || dropPoints) {
    try {
      uri = encodeEnrollOffer({
        relays: inner.relays, circles: inner.circles, sealed: inner.sealed,
        ...(dropIntroduce ? {} : { introduce: inner.introduce }), ...(dropPoints ? {} : { points: inner.points }),
      });
    } catch { return { ok: false, reason: 'incomplete' }; }
  }
  await storage.setItem(ENROLL_OFFER_STORAGE_KEY, uri);
  return uri === parsed.uri ? parsed : { ...parsed, uri };
}

/**
 * Does the restore-finish flow apply to this boot? Only after a RESTORE. Every phrase ceremony leaves the
 * `restore-pending` note — the add-a-device enrol too — but an offer waiting at boot means the ceremony was an ADD:
 * the offer brings the circles, and "your circles are not here / can anyone still use the old phone?" is wrong for a
 * person adding a device next to one they still hold (found 2026-09-24 by the own-devices browser walk).
 * @param {{restorePending: boolean, offerPending: boolean}} a
 */
export function restoreFinishApplies({ restorePending = false, offerPending = false } = {}) {
  return restorePending === true && offerPending !== true;
}

export async function pendingEnrollOffer(storage) {
  let raw = null;
  try { raw = await storage.getItem(ENROLL_OFFER_STORAGE_KEY); } catch { raw = null; }
  if (typeof raw !== 'string' || !raw) return null;
  const parsed = parseEnrollOffer(raw);
  return parsed.ok ? parsed : null;
}

export async function clearEnrollOffer(storage) {
  try { await storage.removeItem(ENROLL_OFFER_STORAGE_KEY); } catch { /* best-effort */ }
}

// `asPerson`: these are the enrolling device's FIRST words to its sibling — its per-circle address is on nobody's
// roster yet, so it speaks as the person's current key (never the static profile key, 2026-09-16).
const SEND = { guarantee: 'hold-forward', asPerson: true };

/**
 * ONE circle's bootstrap on this device — the per-circle step of the consume below, and (since 2026-09-21) what a
 * sibling's `device-circle-joined` carry runs when a device of the person founded or joined a circle after enrol
 * (`circleFollowSync`): the same steps, the same seams, no second copy. `entry` is the offer's circle shape —
 * `{id, handle, address, member, others, relays}` — where `address` is the SIBLING's per-circle address (the one
 * to seed the roster from) and `relays` the ones the circle rides. `claimPrimary`: a restore claims the primary
 * device once per consume (the caller says when). Returns the honest row `{circleId, ok, steps, error?}`.
 */
export async function consumeCircleEntry({ agent, callSkill, sendPeerMessage, registerCirclePresence = null, contentPulls = null, markPolicyPending = null, takeUpPoint = null } = {}, c, { claimPrimary = false } = {}) {
  const row = { circleId: c?.id ?? null, ok: true, steps: [] };
  if (!agent || typeof callSkill !== 'function' || typeof sendPeerMessage !== 'function') return { ...row, ok: false, error: 'unwired' };
  if (!c || typeof c.id !== 'string' || !c.id || typeof c.address !== 'string' || !c.address) return { ...row, ok: false, error: 'malformed-entry' };
  // The circle arrives WITHOUT its policy (an own device's carry, an enrolment, a restore): its posture is not known until
  // the policy arrives, so it is marked pending FIRST, as a join's post-step does (writes in it are refused until then)
  if (typeof markPolicyPending === 'function') { try { await markPolicyPending(c.id); } catch { /* the store says a failed mark itself */ } }
  const relays = Array.isArray(c.relays) ? c.relays.filter((u) => typeof u === 'string' && u) : [];
  // Be where the circle is, before asking anyone anything. Best-effort per url. The shell's `takeUpPoint` (the one way a
  // point is taken up, connectionPoints.js) makes it the relay on a device that has none, registers the circle addresses
  // and lists it as the circle's point; without it (a composition that hands none) it is added beside the primary.
  for (const url of relays) {
    try {
      if (typeof takeUpPoint === 'function') await takeUpPoint(url, c.id);
      // asked for even when a socket to it is there: a relay held only for a contact (their card named it) becomes one
      // of the person's own by being added as theirs (the secure agent drops its mark); for any other it is a no-op
      else await agent.addRelay?.(url, { awaitReady: true });
    } catch { /* an unreachable relay must not stop a circle that rides the one we are on */ }
  }
  // A circle the offer names FOR a persona (the picked personas' circles, opened at the ceremony) is bound to that persona
  // first — the same device op as joining as one — when this device runs it; one it does not run is skipped, never
  // rejoined as the default.
  let boundHere = false;
  // …and a circle it names in the clear is the GENERAL persona's: a device that does not hold it steps into none of them
  // (never its primary standing in for it, never a registry row written for it) — refused like a persona not run here
  if (!c.persona && typeof agent.persona === 'function' && !agent.persona('default')) return { ...row, ok: false, error: 'general-not-held' };
  if (c.persona) {
    if (!agent.persona?.(c.persona)) return { ...row, ok: false, error: 'persona-not-held' };
    if (agent.circleSelf?.(c.id)?.sendAs !== agent.persona(c.persona)?.chatId?.pubKey) {
      try {
        const b = await callSkill('household', 'bindCirclePersona', { circleId: c.id, personaId: c.persona });
        if (!b?.ok) return { ...row, ok: false, error: 'persona-bind-failed' };
        boundHere = true;
        row.steps.push('persona');
      } catch { return { ...row, ok: false, error: 'persona-bind-failed' }; }
    }
  }
  // WHO this device is in this circle: its persona there (a persona's circle rejoins AS the persona — recorded on its
  // profile, the sibling bound to its webid, its first words sent as it), else the default, as always
  const self = (() => { try { return agent.circleSelf?.(c.id) ?? null; } catch { return null; } })();
  const asPersona = typeof self?.sendAs === 'string' && self.sendAs ? self.sendAs : null;
  // the first words speak as the PERSON key of this circle's self (a persona's own, or the general persona's) — the agent
  // resolves which from the circle; never a persona's chat key, which the circle refuses once it has proved an address
  const send = { ...SEND, circleId: c.id };
  try {
    const ownAddress = agent.circleAddressFor?.(c.id) ?? null;
    // 1 — the registry record (what reopenMemberCircles reads on every future boot). The handle is optional
    // on the record since 2026-09-10 (a founder never chose one), and a sibling that FOLLOWS a founder's circle
    // has none either — the address alone re-opens a circle; the live bootstrap below runs regardless.
    if (ownAddress) {
      try {
        const r = await callSkill('agents', 'setProfileCircleMembership', {
          id: agent.profileIdOf?.(c.id) ?? 'default', circleId: c.id, address: ownAddress,
          ...(c.handle ? { handle: c.handle } : {}),
          ...(relays.length ? { relays } : {}),
          // the name chosen for this circle only rides the first write: a following device never holds the circle unmasked
          ...(c.chosenName && Number.isFinite(c.chosenName.at) ? { chosenName: { handle: c.chosenName.handle ?? null, at: c.chosenName.at } } : {}),
        });
        row.steps.push(r?.ok ? 'registry' : 'registry-skipped');
      } catch { row.steps.push('registry-skipped'); }
    }
    // 2 — identities + presence for THIS boot.
    try { await agent.installCircleIdentities?.([c.id]); row.steps.push('identity'); } catch { /* derive-only; boot heals */ }
    try { await registerCirclePresence?.([c.id]); } catch { /* alias binding is best-effort */ }
    // 2a — open the circle's STORE now (idempotent — the registry record above hands every
    // FUTURE boot to the standing restore path; this is that path's per-circle call, run early).
    // The content rails' storeFor only PEEKS: without an open store the pulled task snapshots
    // park on the device log until the next launch instead of merging into the visible head.
    try { await agent.ensureCircleSync?.(c.id); row.steps.push('store-open'); } catch { /* parked statements merge next boot */ }
    // 2c — THE OFFER INTRODUCES THE SIBLING. Its per-circle address IS its signing key, and the
    // owner handed this device the offer — so it is bound here as the roster binds every proven
    // address, before the first send. Without it that send opened with a greeting, and the sibling's
    // answer went to the PROFILE address, which every device of the person registers and the relay
    // maps to whichever registered last: this device, as often as not, greeting itself while the
    // send waited out its five seconds and was held (2026-09-14).
    const me = asPersona ?? agent.identity?.chat?.pubKey ?? null;
    // ONE ADDRESS PER PERSONA PER CIRCLE: when the offer's sibling address is this device's own, the sibling is reached
    // at its DEVICE address (learned from the offer at the top of the consume), and nothing is announced or bound to it.
    const shared = !!ownAddress && c.address === ownAddress && c.member !== true;
    let sibling = c.address;
    // who is asked for the roster seed: with a shared address EVERY live sibling of this persona, the device the offer was
    // shown on first (the one the person is holding) — one silent sibling must not hold the whole enrol; first answer wins
    let seedFrom = [c.address];
    if (shared) {
      const devices = (await Promise.resolve(agent.ownDeviceAddressesOf?.(c.persona ?? 'default')).catch(() => [])) ?? [];
      const profileId = agent.profileIdOf?.(c.id) ?? c.persona ?? 'default';
      const offering = (Array.isArray(c.offeredBy) ? c.offeredBy : []).find((r) => r?.profileId === profileId)?.pubKey ?? null;
      const mineHere = agent.ownDeviceAddress?.(c.persona ?? 'default') ?? null;
      seedFrom = [...new Set([...(offering && devices.includes(offering) ? [offering] : []), ...devices])].filter((a) => a && a !== mineHere);
      sibling = seedFrom[0] ?? null;
      if (!sibling) return { ...row, ok: false, error: 'no-sibling-device' };   // the offer named no device: the next boot asks again
    }
    if (!shared && me && typeof agent.registerPeerAddress === 'function') {
      try { agent.registerPeerAddress(c.address, me, { signingKey: c.address }); } catch { /* the greeting still works when the relay maps our way */ }
    }
    // 3 — announce our fresh per-circle address to the sibling (the proven-set growth) — BEFORE the
    // seed request, because landing it is what binds this address's key at the sibling's end, and the
    // seed reply needs that key: sent before it was bound, the reply opened with a greeting that the
    // relay handed to whichever device of ours held the profile address, and came ten seconds late.
    // A MEMBER entry (the file's bootstrap) announces to every member the file named.
    const targets = [sibling, ...(Array.isArray(c.others) ? c.others : [])];
    const mine = ownAnnouncementFor({ agent, circleId: c.id });
    if (mine) {
      for (const to of shared ? targets.slice(1) : targets) {
        await sendPeerMessage(to, {
          type: 'p2p-chat', subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId: c.id,
          // unique per send: a receiver keeps what it took per (sender, msgId), so a later announce from this
          // address (a changed primary, a retry with more in it) must not read as a repeat of this one
          msgId: `enroll-announce-${c.id}-${Date.now().toString(36)}`, ts: Date.now(), announcements: [mine],
        }, send);
      }
      row.steps.push('announce');
    }
    let derivedHere = c.member === true;   // a member entry brought its roster in the file
    // 2b — THE ROSTER SEED (pod-less enroll S1): ask the sibling for the circle's trail rows —
    // without them this device cannot project a roster, and the rails refuse every fanned
    // statement for want of binding rows. Then WAIT (briefly) for the roster to derive before
    // sending the pulls below, so the served statements bind on arrival instead of being
    // refused and re-pulled on some later reconnect. Best-effort with a bounded wait: a seed
    // that never comes must not hang the boot.
    // The roster seed is a SIBLING's to give (device-set trust). A MEMBER entry — the recovery file's
    // bootstrap — brought the roster in the file, so there is nothing to ask for here.
    if (agent.rosterSeed && ownAddress && c.member !== true) {
      try {
        // the answer comes to this device's own address — its DEVICE address when the circle address is shared
        const replyTo = shared ? (agent.ownDeviceAddress?.(c.persona ?? 'default') ?? ownAddress) : ownAddress;
        const req = await agent.rosterSeed.buildRequest(c.id, replyTo);
        if (req) {
          for (const to of seedFrom) { try { await sendPeerMessage(to, req, { ...send, circleId: c.id }); } catch { /* the next sibling, and the resend */ } }
          row.steps.push('seed-requested');
          // Wait for the SIBLING'S ADDRESS to be on my own row — the seed applied, and the sibling's
          // own announcement (it rides inside the parcel) recorded. That is the one fact the pulls
          // below depend on: every statement the sibling signed binds against it, and a pull that
          // leaves before it is refused. "Any member has an address" was the test until 2026-09-13,
          // and this device's OWN address satisfied it before the parcel had even arrived — so the
          // content pull raced the seed and lost, one enrol in four (the box's walk).
          // RE-SEND the request while waiting: a single packet on a busy boot is exactly the
          // kind of loss the first-write-wins ingest makes free to retry.
          const deadline = Date.now() + ENROL_SEED_WAIT_MS;
          let nextResend = Date.now() + 2500;
          let derived = false;
          while (Date.now() < deadline) {
            try {
              const r = await callSkill('pinboard', 'listGroupMembers', { groupId: c.id });
              const rows = Array.isArray(r?.members) ? r.members : [];
              const mine = me ? rows.find((m) => m?.webid === me) : null;
              const siblingKnown = !!mine && (mine.circleAddress === c.address || (Array.isArray(mine.circleAddresses) && mine.circleAddresses.includes(c.address)));
              if (siblingKnown || (!me && rows.some((m) => m?.circleAddress || m?.circleAddresses?.length))) {
                derived = true;
                break;
              }
            } catch { /* keep waiting */ }
            if (Date.now() >= nextResend) {
              nextResend = Date.now() + 2500;
              for (const to of seedFrom) { try { await sendPeerMessage(to, req, { ...send, circleId: c.id }); } catch { /* next tick */ } }
            }
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          if (derived) { row.steps.push('roster-derived'); derivedHere = true; }
          else {
            // The seed never came: the sibling that holds it was not there (a phone asleep, a tab off
            // the relay — the first personal box, 2026-09-18). "Requested" is not "received": without
            // the seed this device knows no sibling to ask anything of, ever, so the offer must stay
            // stashed and the next start must ask again. The pulls below still go out — they cost
            // nothing and land if the sibling appears meanwhile — but this circle is not complete.
            row.ok = false;
            row.error = 'seed-not-received';
          }
        }
      } catch { /* the pulls below still go out; the next boot retries the seed */ }
    }
    // 3a — now that this device knows who its sibling is, ask it what IT knows: the bindings and
    // contacts the person has, and the grants. The sibling's own push on the announce (its live half)
    // reached this device before the seed had landed, when its gate still knew nobody — refused as a
    // stranger's, as it must be. The pull, after the roster, is the half that lands (2026-09-14).
    // Kicked, not awaited: a sibling the roster still names but that is gone (a lost phone's, before
    // the ceremony that retires it) costs a greeting's timeout per lane, and this boot must not wait on it.
    if (derivedHere) {
      try { Promise.resolve(agent.knownPeersSync?.requestFromSiblings?.()).catch(() => {}); row.steps.push('known-peers'); } catch { /* the reconnect kick retries */ }
      try { Promise.resolve(agent.grantsCatchUp?.requestFromSiblings?.()).catch(() => {}); } catch { /* the reconnect kick retries */ }
    }
    // 3b — …and announce to everyone the seeded roster names. The offer named ONE device of mine
    // (the file, the members it listed); the circle is everyone on the roster, and a member who never
    // hears this address never fans to it — Bea's messages went to the sibling only, and this device
    // was a member of the circle on every lane but the wire. The boot re-announce closed that on the
    // NEXT start; a device enrolled today is a member today (2026-09-14). Idempotent at every receiver.
    // A RESTORE (the offer came from the recovery file, `member`) is a replacement: the device it replaces is
    // gone, so this one announces itself as the PRIMARY contact address — or every member would keep
    // delivering to the lost phone's queue (held counts as delivered) until the replace ceremony retires it.
    // A device added from a sibling's offer (a box) announces plainly: enrolling does not make it primary
    // by itself (sync-policy §12.3); that is the tap on Mij / My data.
    if (mine) {
      try {
        const r = await announceOwnCircleAddress({ agent, circleId: c.id, primary: c.member === true });
        if (r?.announced) row.steps.push(c.member === true ? 'announce-roster-primary' : 'announce-roster');
      } catch { /* the next boot re-announces */ }
      // …and a replacement is the primary DEVICE too (the DM half): claimed once, carried to any sibling left.
      if (c.member === true && claimPrimary) {
        try { await agent.claimPrimaryDevice?.(); row.steps.push('primary-device'); } catch { /* the tap on Mij / My data does it */ }
      }
    }
    // 4 — pull the circle's truth: membership, governance, and the KEY lane (the group-key chain
    // travels as signed statements like everything else — a sealed circle opens on this device once
    // the chain folds; no side-channel replay).
    // A MEMBER is asked from this circle's own address: they serve a live address on their roster, never a person key (a
    // restored device holds the one its retired devices hold too). Only the person's own device is asked as the person.
    const askOf = (to) => (to === sibling && c.member !== true ? send : { guarantee: SEND.guarantee, circleId: c.id });
    for (const to of targets) {
      for (const subtype of [MEMBERSHIP_CATCHUP_SUBTYPES.request, GOV_CATCHUP_REQUEST, KEY_CATCHUP_SUBTYPES.request]) {
        // held per lane per circle per peer — one that is offline meets one request, not one per attempt
        await sendPeerMessage(to, { subtype, circleId: c.id }, { ...askOf(to), holdKey: `${subtype}:${c.id}:${to}` });
      }
    }
    row.steps.push('catch-up');
    // 5 — the CONTENT pulls (tasks + chat), targeted by address — see the header. Best-effort: the
    // statements bind against the roster; the reconnect requestAll retries.
    if (typeof contentPulls === 'function') {
      for (const to of targets) {
        try { await contentPulls(c.id, to); } catch { /* reconnect retries */ }
      }
      row.steps.push('content');
    }
  } catch (err) {
    row.ok = false;
    row.error = err?.message ?? String(err);
    // bound here, and broken off before this device said anything in the circle: the binding is undone (as a failed
    // join undoes its own), so the next attempt starts where this one did
    if (boundHere && !row.steps.includes('announce')) {
      try { await callSkill('household', 'bindCirclePersona', { circleId: c.id, personaId: null }); } catch { /* the next consume binds again */ }
    }
  }
  return row;
}

/**
 * The consume half — run by the shells once per boot, AFTER the agent is up and the transport is
 * connected. A no-op when nothing is stashed. For each circle in the offer:
 *
 *   1. write the registry membership record (handle + THIS device's own derived address) through
 *      the waist — the standing reopenMemberCircles then owns every future boot;
 *   2. install the per-circle signing identity + open the circle STORE (this boot — what the
 *      restore path does on every later one), so pulled content merges into the head instead of
 *      parking on the log until the next launch; bind the sibling's address the offer named (an
 *      address is its key) so the first send needs no greeting;
 *   3. announce this device's own per-circle address to the SIBLING — the roster-set growth that
 *      makes this device reachable, and what binds this address at the sibling's end before the
 *      seed reply needs it; then ask the sibling for the ROSTER SEED and wait for it; then announce
 *      to every member the seeded roster names (a device enrolled today is a member today);
 *   4. pull membership + governance catch-up from the sibling — the roster folds in, and the
 *      rules doc arrives (live or from the preserved head);
 *   5. pull the CONTENT lanes (`contentPulls` — the shells hand in their task frontier-replay and
 *      chat catch-up `requestFrom`s), aimed at the sibling by ADDRESS: the boot-time `requestAll`
 *      kick walks the roster, which was still empty on this fresh device when it fired. Ordered
 *      after the seed so the served statements bind on arrival.
 *
 * Best-effort per circle; the stash is CLEARED only when every circle bootstrapped without error,
 * so a half-failed boot retries on the next one. Returns an honest per-circle report.
 */
export async function consumeEnrollOffer({ agent, callSkill, sendPeerMessage, storage, registerCirclePresence = null, contentPulls = null, takeUpPoint = null } = {}) {
  if (!agent || typeof callSkill !== 'function' || typeof sendPeerMessage !== 'function' || !storage) {
    return { consumed: false, reason: 'unwired' };
  }
  const offer = await pendingEnrollOffer(storage);
  if (!offer) return { consumed: false, reason: 'nothing-pending' };
  // the device the offer was shown on (verified at the ceremony): learned first — with one address per persona per
  // circle this device shares every circle address with it, and reaches it at its device address
  if (offer.introduce?.length && typeof agent.learnOfferedDevices === 'function') {
    try { await agent.learnOfferedDevices(offer.introduce); } catch { /* the next boot learns them again */ }
  }

  // A RESTORE'S POINTS first (the circles no entry below takes care of), by the shell's own take-up: with no relay yet
  // the first becomes the relay. Best-effort, and never what holds the stash: an unreachable point is said where the
  // circle is ("No connection point"), and a stash kept for it would read as a device offer waiting.
  const points = [];
  for (const p of (Array.isArray(offer.points) ? offer.points : [])) {
    let ok = false;
    try {
      if (typeof takeUpPoint === 'function') ok = (await takeUpPoint(p.url, p.circleId))?.ok !== false;
      else ok = (await agent.addRelay?.(p.url, { awaitReady: true }))?.ok !== false;
    } catch { ok = false; }
    points.push({ ...p, ok });
  }

  const report = [];
  let allOk = true;
  let claimedDevice = false;   // the DM half of the primary contact address: once per consume
  for (const c of offer.circles) {
    const row = await consumeCircleEntry({ agent, callSkill, sendPeerMessage, registerCirclePresence, contentPulls, takeUpPoint },
      { ...c, relays: offer.relays, offeredBy: offer.introduce ?? [] }, { claimPrimary: !claimedDevice });
    if (row.steps.includes('primary-device')) claimedDevice = true;
    if (!row.ok) allOk = false;
    report.push(row);
  }
  if (allOk) await clearEnrollOffer(storage);
  return { consumed: true, cleared: allOk, circles: report, points };
}

/**
 * STASH A RESTORE'S POINTS for the shell's consume (the pod's restore, which brings the circle list and no offer): kept
 * beside an offer already waiting, never in its place. False when there is nothing to stash or no storage.
 * @param {{getItem: Function, setItem: Function}} storage
 * @param {Array<{url: string, circleId: string}>} points
 */
export async function stashRestorePoints(storage, points = []) {
  if (!storage || !Array.isArray(points) || points.length === 0) return false;
  const pending = await pendingEnrollOffer(storage);
  const have = new Set((pending?.points ?? []).map((p) => `${p.circleId}\n${p.url}`));
  const merged = [...(pending?.points ?? []), ...points.filter((p) => !have.has(`${p?.circleId}\n${p?.url}`))];
  let uri;
  try {
    uri = encodeEnrollOffer({
      relays: pending?.relays ?? [], circles: pending?.circles ?? [], sealed: pending?.sealed ?? null,
      introduce: pending?.introduce ?? null, points: merged,
    });
  } catch { return false; }
  await storage.setItem(ENROLL_OFFER_STORAGE_KEY, uri);
  return true;
}
