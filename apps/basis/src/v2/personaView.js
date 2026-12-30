/**
 * personaView — the pure read-model behind the "About me" persona surface
 * (personas #1).  Turns a `getPersonaView` reply (a persona's own/inherit
 * properties + its per-context disclosure policy) plus the user's circle list
 * into a render-ready model that the web AND mobile shells project identically
 * (invariant #1: logic lives once, in shared code; invariant #2: web ≡ mobile
 * by construction from ONE source).
 *
 * The privacy framing is baked into the MODEL, not the shells: sharing is
 * OPT-IN (default WITHHOLD).  A disclosure row is `enabled` only when the
 * persisted policy explicitly enabled it; every other property in every circle
 * reads as withheld.  `sharedKeys` reports what a circle would ACTUALLY see —
 * a property is only shared when it is both toggled on AND has a value — so the
 * shells can show an honest "in this circle you share: …" line with no
 * dark-pattern gap between the toggle and the effect.
 *
 * The editable value vocabulary is the coarse `@onderling/attribute-charter`
 * (buckets → a button picker; `place` is open-coarse → a free-text field).  The
 * charter is the ONLY source of keys, so a shell can never offer to set a finer
 * value than the charter permits.
 *
 * Pure — zero DOM, zero RN, no transport.  The shells own only the widgets +
 * the op calls (`setProfileProperty` / `setProfileDisclosure`); this module
 * owns the shape.
 */

import { firstContactRows, FIRST_CONTACT_CONTROLS } from './firstContact.js';
import { plusCeilingRow } from './plusCeilingRow.js';
import { sentUnaskedRow } from './sentUnaskedRow.js';

const FIRST_CONTACT_KEYS = new Set(FIRST_CONTACT_CONTROLS.map((c) => c.key));
import { attributeKeys, bucketsFor } from '@onderling/attribute-charter';
import { isDriverValue, OFFERINGS_INHERIT_KEY, normalizeDriverKind, deriveOfferingCategory, OFFERINGS_TAXONOMY, AVAILABILITY_STATES, availabilityState, locationLabel, isPresentedAttributeKey, chosenHandleOf, circleMembershipsOf, onDeviceMatchMode, chosenMatchMode, isDisclosed, isRequestable } from '@onderling/agent-registry';

/** The free-text "when" note of a structured availability value ({ state, when }), or null. */
function availabilityWhen(value) {
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.when === 'string' && value.when.trim()) {
    return value.when.trim();
  }
  return null;
}

/* ── availability — the ONE unified reachability property (decision) ───────
 * Not a charter key: a person-level coarse-enum (open/limited/away) that folds
 * the old per-offering availability sub-field AND the holidayMode boolean. Rendered
 * as a normal property ROW in the general-persona section; disclosure-controlled
 * per circle like every other key. The `l10n` prefix tells the shells to localise
 * the value + the bucket options (charter buckets stay raw domain tokens). Its
 * DISPLAY ladder is `state → detail → ∅`: the descriptor's finest 'detail' rung
 * is the free-text "when" note — a value-localised state PLUS an optional free
 * phrase ("weekends", "na 18u") that only the 'detail' rung releases (availability
 * polish item 1; the descriptor + fail-closed coarsen already ship the
 * `{ state, when }` value model). The row carries `whenField:true` + the current
 * `when` so the shells offer an optional "when" input alongside the state buckets. */
export const AVAILABILITY_KEY = 'availability';
const AVAILABILITY_DISPLAY_LADDER = Object.freeze(['state', 'detail', 'none']);
const AVAILABILITY_L10N = 'circle.mij.availability';

/* Keys whose OPAQUE value is a localised domain TOKEN (not a real name): the shells
 * localise it via `<l10n>.<value>` everywhere it renders — the general row already did,
 * this hint carries the same to the persona cards + the per-circle released column so a
 * shared availability never shows a raw `away`/`open` token (availability polish item 2). */
const VALUE_L10N = Object.freeze({ [AVAILABILITY_KEY]: AVAILABILITY_L10N });
/** The value-l10n prefix for a key (e.g. availability), or null when its value is a real string. */
export function valueL10nFor(key) { return VALUE_L10N[key] ?? null; }

/* ── location — the folded-in coarse PLACE property (audit §4, design's canonical ladder) ──
 * Not a charter key: a person-level property that folds the bespoke pinboard `profile.location`
 * geo field into ONE disclosure-controlled property on the truth layer. Rendered like `place`
 * — an OPEN coarse label (free-text editor; the value is a real place name, so no value
 * l10n) — while being wired like availability for everything else (migration + disclosure +
 * ladder + row). Its DISPLAY ladder is finest→coarsest ending in ∅: coords → district →
 * municipality → region → in-area → ∅. `coords`/`in-area` are the semantically distinct
 * extremes; the finer per-rung geo-coarsening is a descriptor TODO (see location.js). */
export const LOCATION_KEY = 'location';
const LOCATION_DISPLAY_LADDER = Object.freeze(['coords', 'district', 'municipality', 'region', 'in-area', 'none']);

/* ── How coarse (Mij → persona's) ────────────────────────────────────────────
 * Rung KEYS per charter attribute, finest→coarsest ending in the empty rung
 * ('none': not shared). The shells say them in words on a fact's own page
 * (`coarsenessLine`), each rung through t('circle.mij.rung.<rung>').
 *
 * TODO(vocabulary): source these from a registered `propertyVocabulary`
 * (createVocabulary + descriptors) once the base descriptors for the charter
 * attributes land in @onderling/agent-registry — today no concrete ladder
 * descriptors are registered anywhere reachable from the basis app, so this is
 * a static label map (labels only; the coarsen() semantics stay server of the
 * disclosure layer).
 */
export const PROPERTY_LADDERS = Object.freeze({
  place:     Object.freeze(['district', 'municipality', 'region', 'none']),
  ageBand:   Object.freeze(['band', 'adult', 'none']),
  role:      Object.freeze(['category', 'none']),
  tenure:    Object.freeze(['band', 'none']),
  household: Object.freeze(['category', 'none']),
});

/** A driver/offering has NO coarseness ladder — it is shared whole or not at all. */
export const DRIVER_LADDER = Object.freeze(['all', 'none']);

/** The ladder rung keys for a charter attribute, or null when none is known. */
export function ladderFor(key) { return PROPERTY_LADDERS[key] ?? null; }

/**
 * How coarsely a circle may see a fact, in words, finest first, on the fact's own page (both shells): "A circle can see
 * this as: district, municipality, region or not shared". No ladder, no arrow, no ∅ (the design of 2026-12-24, rule 9).
 * Empty for a fact with fewer than two choices.
 * @param {string[]|null} ladder   the rung keys (`ladderFor`)
 * @param {(k: string, v?: object) => string} t
 */
export function coarsenessLine(ladder, t) {
  if (!Array.isArray(ladder) || ladder.length < 2 || typeof t !== 'function') return '';
  const words = ladder.map((r) => t(`circle.mij.rung.${r}`));
  const last = words.pop();
  return t('circle.mij.coarseness', { choices: t('circle.mij.coarseness_or', { rest: words.join(', '), last }) });
}

/* ── own / inherit resolution ────────────────────────────────────────────────
 * The registry stores a profile's properties as MODE ENTRIES:
 *   { mode:'own', value } | { mode:'inherit', from? }
 * (packages/agent-registry/src/profileProperties.js). An undeclared key
 * IMPLICITLY inherits from the default profile. Older fixtures / the standalone
 * agents app hand PLAIN values — both shapes are accepted everywhere here.
 */
function isModeEntry(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v) && (v.mode === 'own' || v.mode === 'inherit');
}

/** The plain value a raw entry holds itself (own or plain), else undefined. */
function ownValueOf(entry) {
  if (entry === undefined || entry === null) return undefined;
  if (isModeEntry(entry)) return entry.mode === 'own' ? entry.value : undefined;
  return entry;
}

/**
 * Unwrap a raw (possibly mode-shaped) properties map to the profile's OWN plain
 * values. Declared-inherit entries are dropped — a single-profile view can't
 * resolve them; buildMijViewModel (which holds the default profile too) can.
 */
export function unwrapOwnProperties(raw) {
  const out = {};
  for (const [key, entry] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    const v = ownValueOf(entry);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/**
 * The own/inherit/absent STATE of `key` on a persona, resolved against the
 * default (root/general) persona's raw map:
 *   • 'own'     — the persona holds its own value (an override),
 *   • 'inherit' — declared OR implicit inherit, and the default resolves a value,
 *   • 'absent'  — nothing resolves anywhere (∅).
 */
export function propertyStateFor(rawSelf, rawDefault, key) {
  const entry = (rawSelf && typeof rawSelf === 'object') ? rawSelf[key] : undefined;
  const ownV = ownValueOf(entry);
  if (ownV !== undefined) return { state: 'own', value: ownV };
  const dfltV = ownValueOf((rawDefault && typeof rawDefault === 'object') ? rawDefault[key] : undefined);
  // a persona that did not take the general offerings (its own marker, asked at creation) does not hold them
  if (dfltV !== undefined && isDriverValue(dfltV) && dfltV.kind === 'offering' && ownValueOf(rawSelf?.[OFFERINGS_INHERIT_KEY]) === false) {
    return { state: 'absent', value: undefined };
  }
  if (dfltV !== undefined) return { state: 'inherit', value: dfltV };
  return { state: 'absent', value: undefined };
}

/** A render-ready display string for an opaque property value (driver → its text). */
function displayValue(v) {
  if (v === undefined || v === null) return null;
  if (isDriverValue(v)) return v.text || v.tags.join(', ');
  // availability {state,when} (or a coarsened bare state) → the state TOKEN; the shells
  // localise it via the value-l10n hint. Kept before the string checks so the object form
  // (the 'detail' rung's released value) renders its state, not empty.
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const st = availabilityState(v);
    if (st != null) return st;
  }
  if (typeof v === 'string') return v.length ? v : null;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return null;
}

/** The driver-shaped entries of a raw properties map, unwrapped: [{key, kind, text, tags}].
 *  Offering-kind entries also carry `categoryId` — the taxonomy bucket the offering
 *  coarsens to under disclosure (a user-picked id wins over derivation). Legacy `skill`-kind
 *  values are normalized to `offering` on read. */
function driverEntries(raw) {
  return Object.entries(unwrapOwnProperties(raw))
    .filter(([, v]) => isDriverValue(v))
    .map(([key, v]) => {
      const kind = normalizeDriverKind(v.kind);
      const entry = { key, kind, text: v.text, tags: [...v.tags] };
      if (kind === 'offering') {
        entry.categoryId = v.categoryId || deriveOfferingCategory({ text: v.text, tags: v.tags });
        const cat = entry.categoryId
          ? OFFERINGS_TAXONOMY.categories.find((c) => c.id === entry.categoryId)
          : null;
        if (cat) entry.categoryLabel = { ...cat.label }; // {nl, en} — renderer picks by lang
      }
      return entry;
    });
}

/* ── Mij → persona's (the bulletin surface) ─────────────────────────────────
 * The read-model behind the three stacked sections:
 *   1. the GENERAL persona (the default profile — the truth layer): its charter
 *      properties with ladder hints + its offerings/drivers as chips,
 *   2. every persona as a card — per key own ("EIGEN") / inherit ("volgt
 *      algemeen") / absent (∅) against the general persona,
 *   3. per circle: who sees what — persona × key × rung × released value, plus
 *      the circle's charter requests when the host has them.
 * Pure — zero DOM; web + mobile project this one model (invariants #1/#2).
 */

/** The facts besides the charter attributes a person sets themselves and a card may show. */
const PERSON_FACING_EXTRA_KEYS = new Set([AVAILABILITY_KEY, LOCATION_KEY]);

/**
 * Is `key` a fact a person said, one a persona card may show as a row? The charter attributes, availability, the place,
 * and a driver or offering (a driver-shaped value under any key). Everything else in a profile's properties map is the
 * registry's own (device delegations, circle memberships, the picture, markers, the first-contact choices, the name and
 * the handle) and is never a row.
 * @param {string} key
 * @param {*} [rawEntry]  the key's raw (possibly mode-shaped) entry on the persona
 */
export function isPersonFacingKey(key, rawEntry) {
  if (typeof key !== 'string' || !key || key.startsWith('_') || isPresentedAttributeKey(key) || FIRST_CONTACT_KEYS.has(key)) return false;
  if (attributeKeys().includes(key) || PERSON_FACING_EXTRA_KEYS.has(key)) return true;
  return isDriverValue(ownValueOf(rawEntry));
}

/**
 * The title a persona is shown under, in both shells: the name a person gave it (a persona's own name, else the name
 * the person saved, the `name` property), never its id. The general persona without one is titled by the shared word
 * (`nameKey`, said through t()); a shell paints `name ?? t(nameKey)`.
 * @param {{id: string, name?: string, properties?: object}} p
 * @param {string} [defaultId='default']
 * @returns {{name: string|null, nameKey: string|null}}
 */
export function personaTitle(p, defaultId = 'default') {
  const given = typeof p?.name === 'string' && p.name.trim() && p.name !== p.id ? p.name.trim() : null;
  const saved = ownValueOf(p?.properties?.name);
  const name = given ?? (typeof saved === 'string' && saved.trim() ? saved.trim() : null);
  if (name) return { name, nameKey: null };
  if (p?.id === defaultId) return { name: null, nameKey: 'circle.persona_default_name' };
  return { name: String(p?.id ?? ''), nameKey: null };
}

/** Normalise a circle's charter (when the host has one) to {requests:[{key,maxRung,purpose}]}. */
function normaliseCharter(charter) {
  const items = Array.isArray(charter?.requests) ? charter.requests : null;
  if (!items || !items.length) return null;
  const requests = items
    .map((r) => ({
      key:     (typeof r?.key === 'string' && r.key) ? r.key : (typeof r?.property === 'string' ? r.property : null),
      maxRung: (typeof r?.maxRung === 'string' && r.maxRung) ? r.maxRung : null,
      purpose: (typeof r?.purpose === 'string' && r.purpose) ? r.purpose : null,
    }))
    .filter((r) => r.key);
  return requests.length ? { requests } : null;
}

/**
 * @param {object} args
 * @param {Array<{id:string, name?:string, properties?:object, disclosure?:object}>} [args.personas]
 *   every profile-role registry entry, RAW ({mode:'own'|'inherit'} maps accepted; plain values too)
 * @param {string} [args.defaultId='default']  the root/general persona's profile id
 * @param {Array<{id:string, name?:string, charter?:object}>} [args.circles]
 * @param {Record<string, Record<string, Record<string, any>>>} [args.releases]
 *   personaId → circleId → the getPersonaRelease `released` map
 */
export function buildMijViewModel({ personas, defaultId = 'default', circles, releases } = {}) {
  const list = (Array.isArray(personas) ? personas : []).filter((p) => p && typeof p.id === 'string' && p.id);
  const dflt = list.find((p) => p.id === defaultId) ?? null;
  const defaultRaw = dflt?.properties ?? {};
  const rel = (releases && typeof releases === 'object') ? releases : {};

  // ── 1 · the general persona (truth layer) ────────────────────────────────
  const generalProperties = attributeKeys().map((key) => {
    const buckets = bucketsFor(key) ?? null;
    const value = displayValue(ownValueOf(defaultRaw[key]));
    return { key, value, buckets, free: buckets == null, set: value != null, ladder: ladderFor(key) };
  });
  // availability — the unified reachability property (decision): a coarse-enum row
  // with a LOCALISED value set (l10n prefix), rendered like place/ageBand.
  const availabilityRaw = ownValueOf(defaultRaw[AVAILABILITY_KEY]);
  const availabilityValue = availabilityState(availabilityRaw);
  generalProperties.push({
    key: AVAILABILITY_KEY,
    value: availabilityValue,
    buckets: [...AVAILABILITY_STATES],
    free: false,
    set: availabilityValue != null,
    ladder: AVAILABILITY_DISPLAY_LADDER,
    l10n: AVAILABILITY_L10N,
    // polish item 1 — the 'detail' rung: an optional free-text "when" note the shells offer
    // alongside the state buckets (stored as { state, when }; released only at the 'detail' rung).
    whenField: true,
    when: availabilityWhen(availabilityRaw),
  });
  // location — the folded-in coarse place property (audit §4): an OPEN coarse label (free
  // like `place`) with the design's canonical ladder; disclosure-controlled per circle.
  const locationValue = locationLabel(ownValueOf(defaultRaw[LOCATION_KEY]));
  generalProperties.push({
    key: LOCATION_KEY,
    value: locationValue,
    buckets: null,
    free: true,
    set: locationValue != null,
    ladder: LOCATION_DISPLAY_LADDER,
  });
  const generalDrivers = driverEntries(defaultRaw).map((d) => ({ ...d, ladder: DRIVER_LADDER }));
  // the place is one fact: the person sets it in "Your place" on top of the editor (the same `location` property), so it
  // is no second row under "About you"; it stays among what a circle may be offered (`addable`)
  const generalRows = generalProperties.filter((gp) => gp.key !== LOCATION_KEY);
  const generalPlace = generalProperties.find((gp) => gp.key === LOCATION_KEY);

  // ── 2 · persona cards ────────────────────────────────────────────────────
  // Row keys = the charter attributes + the person-facing facts any persona holds (availability, place, its drivers and
  // offerings), so an override never disappears from its card. An ALLOW-list (`isPersonFacingKey`): the same properties
  // map also holds the registry's own fields (device delegations, circle memberships, the picture, markers, the
  // first-contact choices, the name), and a field nobody can say must never become a row.
  const keyOrder = [...attributeKeys()];
  for (const p of list) {
    for (const k of Object.keys(p.properties ?? {})) if (!keyOrder.includes(k) && isPersonFacingKey(k, p.properties[k])) keyOrder.push(k);
  }
  const personaCards = list.map((p) => {
    const isDefault = p.id === defaultId;
    const entries = keyOrder.map((key) => {
      const { state, value } = isDefault
        ? propertyStateFor(p.properties ?? {}, null, key)      // the root inherits from nobody
        : propertyStateFor(p.properties ?? {}, defaultRaw, key);
      // polish item 2 — carry the value-l10n hint (availability) so the card shows the
      // localised state token, not a raw `away`/`open`.
      return { key, state, value: displayValue(value), l10n: valueL10nFor(key) };
    });
    // who may write to this persona first: its two first-contact controls (firstContact.js), with the values in force
    // and how far the person's own "+" goes for it (plusCeilingRow.js), inherited from the general persona
    return { id: p.id, ...personaTitle(p, defaultId), isDefault, entries, firstContact: firstContactRows(p), plusCeiling: plusCeilingRow(p, { general: dflt }), sentUnasked: sentUnaskedRow(p, { general: dflt }) };
  });

  // ── 3 · per circle: who sees what ────────────────────────────────────────
  const generalShareable = [
    ...generalProperties.filter((gp) => gp.set).map((gp) => gp.key),
    ...generalDrivers.map((d) => d.key),
  ];
  const circleRows = (Array.isArray(circles) ? circles : [])
    .filter((c) => c && typeof c.id === 'string' && c.id)
    .map((c) => {
      const rows = [];
      for (const p of list) {
        const policy = p.disclosure?.perContext?.[c.id];
        if (!policy || typeof policy !== 'object') continue;
        const released = rel[p.id]?.[c.id] ?? null;
        for (const [key, entry] of Object.entries(policy)) {
          if (entry?.enabled !== true) continue;
          rows.push({
            personaId:   p.id,
            ...(({ name, nameKey }) => ({ personaName: name, personaNameKey: nameKey }))(personaTitle(p, defaultId)),
            key,
            rung: (typeof entry.rung === 'string' && entry.rung) ? entry.rung : null,
            released: (released && released[key] !== undefined) ? displayValue(released[key]) : null,
            // polish item 2 — value-l10n hint so a released availability shows the localised token.
            l10n: valueL10nFor(key),
          });
        }
      }
      // Dashed add-affordance data: general-persona keys with a value that the
      // GENERAL persona doesn't share here yet (opt-UP, default withhold).
      const defaultEnabled = new Set(rows.filter((r) => r.personaId === defaultId).map((r) => r.key));
      const addable = generalShareable.filter((k) => !defaultEnabled.has(k));
      // TAKING IT BACK (2026-09-23). A circle with nothing disclosed shows "nothing shared" — and until
      // today that row had no action at all, so a person who unticked their last property could not push the
      // withdrawal: every co-member kept the old value for ever. The mechanism was already right (the writer
      // emits `personaProperties: {}` and the fold treats an empty release as a clear); only the affordance was
      // missing. It is offered when the release is empty AND the LANE still holds something for me here
      // (`sharedOnLane` = my own roster row's `said.personaProperties`) — the truth rather than a device-local
      // memo, so a second device that never shared can still stop it.
      const onLane = (c.sharedOnLane && typeof c.sharedOnLane === 'object' && !Array.isArray(c.sharedOnLane))
        ? Object.keys(c.sharedOnLane).length > 0 : false;
      // the name chosen for this circle only (the join's mask), off the record of the self that is in it: the person's
      // own view says what this circle calls them, where it is not the persona's name (one name everywhere otherwise)
      const chosenName = list.map((p) => chosenHandleOf(p, c.id)).find(Boolean) ?? null;
      // "USE FOR MATCHING", a line per driver: the drivers of the self that is in this circle (a persona's circle is
      // the persona's; its own drivers over the general ones), each with its value here and whether the person chose
      // it or it is the kind's default. Listed whether the circle sees the driver or not: matching is not showing.
      const self = list.find((p) => p.id !== defaultId && circleMembershipsOf(p)?.[c.id]) ?? dflt;
      const selfDrivers = new Map(generalDrivers.map((d) => [d.key, d]));
      if (self && self !== dflt) for (const d of driverEntries(self.properties ?? {})) selfDrivers.set(d.key, d);
      const matching = self ? [...selfDrivers.values()].map((d) => ({
        personaId: self.id,
        key: d.key,
        kind: d.kind,
        text: d.text || d.tags.join(', '),
        mode: onDeviceMatchMode(self.disclosure, c.id, d.key, d.kind),
        chosen: chosenMatchMode(self.disclosure, c.id, d.key) != null,
      })) : [];
      // "PEOPLE MAY ASK ME", a line per offering this circle SEES: asking needs showing, so an offering that is not
      // shown has no line
      const asking = self ? [...selfDrivers.values()]
        .filter((d) => d.kind === 'offering' && isDisclosed(self.disclosure, c.id, d.key))
        .map((d) => ({ personaId: self.id, key: d.key, text: d.text || d.tags.join(', '), on: isRequestable(self.disclosure, c.id, d.key) })) : [];
      return {
        circleId: c.id,
        name: (typeof c.name === 'string' && c.name) ? c.name : c.id,
        chosenName,
        rows,
        matching,
        matchingPersonaId: self?.id ?? null,   // the self whose disclosure holds the matching choice here
        asking,
        addable,
        canWithdraw: rows.length === 0 && onLane,
        charter: normaliseCharter(c.charter),
      };
    });

  return {
    ok: !!dflt,
    defaultId: dflt?.id ?? null,
    general: { id: dflt?.id ?? null, ...(dflt ? personaTitle(dflt, defaultId) : { name: null, nameKey: null }), properties: generalRows, place: generalPlace, drivers: generalDrivers },
    personas: personaCards,
    circles: circleRows,
  };
}

/**
 * What the persona panel shows for its model, in both shells: `loading` while no model came yet (the first load still
 * runs), `unavailable` for a model that is not ok (the load failed), `panel` otherwise. A slow load never reads as a
 * failed one.
 * @param {object|null|undefined} model  buildMijViewModel's result, or nothing yet
 * @returns {{show: 'loading'|'unavailable'|'panel', key: string|null}}
 */
export function personaPanelState(model) {
  if (model == null) return { show: 'loading', key: 'circle.loading' };
  if (model.ok !== true) return { show: 'unavailable', key: 'circle.mij.unavailable' };
  return { show: 'panel', key: null };
}
