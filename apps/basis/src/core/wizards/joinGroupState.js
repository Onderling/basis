/**
 * joinGroup — state-machine helpers lifted from
 * src/web/wizards/joinGroupWizard.js (2026-05-24).
 *
 * Zero DOM — pure parsing + validation + a multi-step substrate
 * chain.  The web wizard's render layer keeps the DOM construction;
 * basis-mobile's RN wizard can import these helpers verbatim.
 *
 * `globalThis.atob` is used in decodeInvite for base64 decoding —
 * present on both browser AND Hermes (RN), so this stays portable
 * without an explicit polyfill check.
 */

import { INVITE_REFUSALS, inviteRefusalOf, inviteRefusalKey } from '../../v2/inviteRefusals.js';
import { joinReaskKey, REASK } from '../../v2/joinReask.js';
import { normalizeDriverKind, REVEAL_PRESETS, isRevealPreset } from '@onderling/agent-registry';

// Re-export so the wizards render the reveal-level picker off ONE import (they already
// pull setJoinReveal/state from here) without reaching into @onderling/agent-registry
// directly (keeps the RN metro subpath surface small).
export { REVEAL_PRESETS };

import { buildJoinConsentModel, optOutsFromDeclined } from '../../v2/circleConsent.js';
import { circleAppsNarrowing } from '../../v2/circleCatalogueScope.js';
import { endpointToDialForInvite } from '../../v2/connectionPoints.js';
import { personaPresetKeys } from '../../v2/memberCards.js';
import { newPersonaArgs } from '../../v2/newPersona.js';
import { isKeyLike } from '../../v2/personLabel.js';
import { parseUntrustedJson, decodeInviteUri } from '@onderling/core';
import { validateHandle } from '@onderling-app/pinboard/lib/handle';


/* ─── The name a person uses in a circle ───────────────────── */

/**
 * Is this a name a person can use in a circle? The name is for people: any letters, spaces and capitals, 1 to 40
 * characters after trimming, no control characters, a leading `@` not part of it. ONE rule: the circle store's own
 * `validateHandle`, so what the wizard lets through is exactly what the store saves.
 */
export function isValidName(name) {
  return validateHandle(name).ok;
}

/**
 * Names to offer in the fold's name field: the names you used in your other circles (your own information, so
 * offering them leaks nothing), else your own name. As written, never lowercased or suffixed.
 *
 * @param {string[]} [priorNames]  names you use in circles you are already in (`loadPriorHandles`)
 * @param {string|null} [ownName]  your own name, offered when there are no prior names
 * @returns {string[]}  at most 8, no repeats
 */
export function handleSuggestions(priorNames = [], ownName = null) {
  const seen = new Set();   // 'Jan' and 'jan' are one name, offered once, as first written
  const prior = (Array.isArray(priorNames) ? priorNames : [])
    .map((h) => String(h ?? '').trim())
    .filter((h) => isValidName(h) && !seen.has(h.toLowerCase()) && seen.add(h.toLowerCase()));
  if (prior.length) return prior.slice(0, 8);
  const own = typeof ownName === 'string' ? ownName.trim() : '';
  return isValidName(own) ? [own] : [];
}

/**
 * Load the joiner's OWN prior handles for the suggestion dropdown — the distinct
 * handles they've used across the circles they belong to (`pinboard.listMyHandles`).
 * Pure read; on any failure returns `[]` so the field simply falls back to
 * display-name-derived candidates. Your own info only — nothing about anyone else.
 *
 * @param {{callSkill:Function}} a
 * @returns {Promise<string[]>}
 */
export async function loadPriorHandles({ callSkill } = {}) {
  if (typeof callSkill !== 'function') return [];
  try {
    const reply = await callSkill('pinboard', 'listMyHandles', {});
    const arr = Array.isArray(reply?.handles) ? reply.handles : [];
    return arr.filter((h) => typeof h === 'string' && h);
  } catch {
    return [];
  }
}


/* ─── Invite decoding ───────────────────────────────────────── */

/**
 * Decode an invite arg (URL form OR pre-decoded object) and write
 * the result into `state.invite` / `state.inviteParseError`, with `state.inviteErrorKey` the locale key of the reason
 * a person reads (both shells say it under "This invitation does not work"; the English line stays for logs).
 *
 * The code is read by `decodeInviteUri` (`../inviteWire.js`): `onderling-invite://<base32>`, also with `:` or `/` after
 * the scheme (slash-arg parsers sometimes mangle "://"). A cut or altered code is refused whole.
 *
 * And accepts a JSON-encoded invite directly (starts with `{`).
 *
 * Mutates state in place; no return value.
 */
export function decodeInvite(invite, state) {
  if (!invite) {
    state.inviteParseError = 'No invite supplied — type /join-group <invite-url>.';
    state.inviteErrorKey = 'circle.join.wizard.invite_none';
    return;
  }
  if (typeof invite === 'object') {
    state.invite = invite;
    return;
  }
  const str = String(invite).trim();
  if (str.startsWith('{')) {
    try { state.invite = parseUntrustedJson(str); } catch (err) { state.inviteParseError = `Bad invite: ${err.message ?? err}`; state.inviteErrorKey = 'circle.join.wizard.invite_unreadable'; }
    return;
  }
  const decoded = decodeInviteUri(str);
  if (decoded) { state.invite = decoded; return; }
  state.inviteParseError = 'Bad invite: the code is cut, altered or not an invite. Try copying the whole link again.';
  state.inviteErrorKey = 'circle.join.wizard.invite_unreadable';
}

/** The reason a person reads when the invitation does not work: its locale key, or the readable fallback. */
export function inviteErrorText(state, t) {
  if (!state?.inviteParseError) return null;
  return state.inviteErrorKey && typeof t === 'function' ? t(state.inviteErrorKey) : state.inviteParseError;
}

/* ─── Peer-address population from an invite ─────────────────── */

/**
 * Populate an app-owned PeerGraph with the ADMIN's per-transport wire
 * addresses carried in a decoded invite, so the secure router's
 * `addressesOf(adminPubKey)` resolves the transport-appropriate address for
 * the redeem handshake — the relay address (the Ed25519 pubKey) AND the NKN
 * native address — instead of the send path degrading to the bare pubKey (a
 * string NKN can't route). Call after `decodeInvite`, BEFORE the peer redeem
 * send, so `route → addressFor` picks the relay tier and addresses it right.
 *
 * The invite carries `adminPeerAddr` (the pubKey = relay wire address) and,
 * when the admin had NKN up at invite time, `adminNknAddr` (the native
 * address). The PeerGraph is keyed by `pubKey`, so the admin's canonical id
 * here is `adminPeerAddr`; `transports` shallow-merges on upsert and
 * `addressesOf` reads a string value directly, so we store the flat shape
 * `{ relay: <pubKey>, nkn: <native> }` (nkn omitted for a relay-only admin).
 *
 * Additive + best-effort: no invite / no adminPeerAddr / no graph → no-op
 * (returns null); never throws into the join flow.
 *
 * @param {{ peerGraph:{upsert:Function}, invite:object }} a
 * @returns {Promise<object|null>} the merged peer record, or null when skipped
 */
export async function populateAdminAddressesFromInvite({ peerGraph, invite } = {}) {
  const adminPeerAddr = invite?.adminPeerAddr;
  if (!adminPeerAddr || !peerGraph || typeof peerGraph.upsert !== 'function') return null;
  const transports = { relay: adminPeerAddr };
  if (invite?.adminNknAddr) transports.nkn = invite.adminNknAddr;
  try {
    return await peerGraph.upsert({ pubKey: adminPeerAddr, transports });
  } catch {
    return null;   // population must never block the join
  }
}

/* ─── Rules text ────────────────────────────────────────────── */

/**
 * 5.5b — extract a v2 structured rules doc from an embedded rules
 * blob, OR null when the blob carries no structured fields (older
 * invites that only set `rulesText`).  When non-null, the renderer
 * surfaces the doc as per-section answers; when null, it
 * falls back to `state.rulesText` (the summary).
 */
export function extractRulesDoc(rules) {
  if (!rules || typeof rules !== 'object') return null;
  const docFields = ['purpose', 'admins', 'agreements', 'conflict', 'admission', 'leaving', 'responsibility'];
  const hit = docFields.some(
    (k) => typeof rules[k] === 'string' && rules[k].trim() !== '',
  );
  if (!hit) return null;
  const out = {};
  for (const k of docFields) out[k] = typeof rules[k] === 'string' ? rules[k] : '';
  return out;
}

/**
 * Format a rules object as readable text — same layout the
 * getGroupRules adapter uses.  Pure transform; keeps the joiner's
 * pre-join display consistent with what /group-rules shows post-join.
 */
export function summariseEmbeddedRules(r) {
  if (r?.rulesText && String(r.rulesText).trim()) return String(r.rulesText);
  const parts = [];
  if (r?.purpose)        parts.push(`Purpose: ${r.purpose}`);
  if (r?.accessPolicy)   parts.push(`Access: ${r.accessPolicy}`);
  if (r?.leavePolicy)    parts.push(`Leave: ${r.leavePolicy}`);
  if (r?.conflictPolicy) parts.push(`Conflict resolution: ${r.conflictPolicy}`);
  if (Array.isArray(r?.tags) && r.tags.length)
    parts.push(`Tags: ${r.tags.join(', ')}`);
  return parts.length > 0
    ? parts.join('\n')
    : '(no rules set; defaults apply)';
}

/**
 * Fetch the group rules — embedded in the invite first, then fall
 * back to the substrate getGroupRules.  Mutates state.rulesText
 * (or state.rulesError on failure); returns the mutated state.
 */
export async function fetchGroupRules({ state, callSkill }) {
  const embedded = state.invite?.rules;
  if (embedded && typeof embedded === 'object') {
    // 5.5b — surface the v2 structured doc when the invite carries it.
    state.rulesDoc  = extractRulesDoc(embedded);
    state.rulesText = summariseEmbeddedRules(embedded);
    return state;
  }
  try {
    const reply = await callSkill('pinboard', 'getGroupRules', { groupId: state.invite.groupId });
    state.rulesDoc  = extractRulesDoc(reply?.rules ?? reply ?? null);
    state.rulesText = reply?.rules ?? reply?.message ?? '(no rules set for this group)';
  } catch (err) {
    state.rulesError = err?.message ?? String(err);
  }
  return state;
}

/* ─── Consent-at-join (B) ─────────────────────────── */

/**
 * build the join-time capability CONSENT MODEL from the invite's embedded freedom
 * template (`invite.capabilities` + `invite.apps`) and the host-injected manifest `sources`. Sets
 * `state.consentModel` (the opt-outable caps the joiner reviews) and resets `state.capabilityOptOuts`
 * to whatever the model already records. Pure — the shared model both web + RN wizards render.
 *
 * Additive: with no embedded template OR no sources, the model is empty and the consent step is a
 * no-op (a joiner who opts out of nothing behaves exactly as before).
 *
 * @param {{state:object, sources?:Array<{manifest:object}>}} a
 * @returns {object} the mutated state
 */
export function buildJoinConsent({ state, sources } = {}) {
  const inv = state?.invite;
  const template = (inv?.capabilities && typeof inv.capabilities === 'object' && !Array.isArray(inv.capabilities))
    ? inv.capabilities : {};
  // Consent-at-join surfaces the admin's PER-CAP freedom choices. With no authored template there is
  // nothing template-driven to review — stay a no-op (an un-configured circle is default-on today).
  if (Object.keys(template).length === 0) {
    state.consentModel = { items: [], keys: [] };
    state.capabilityOptOuts = [];
    return state;
  }
  // an older invite without the field reads as every app; an embedded [] as none (circleAppsNarrowing)
  const policy = { apps: circleAppsNarrowing(inv), capabilities: template };
  state.consentModel = buildJoinConsentModel(Array.isArray(sources) ? sources : [], policy, {
    optOuts: state.capabilityOptOuts,
  });
  // Keep only still-valid opt-outs (a template change could have made a previously-declined cap mandatory).
  state.capabilityOptOuts = optOutsFromDeclined(state.consentModel, state.capabilityOptOuts);
  return state;
}

/**
 * record/clear the joiner's decision for one capability. `declined === true` opts out
 * (adds the key); `false` opts back in (removes it). Only opt-outable keys in the consent model survive
 * (`optOutsFromDeclined` drops anything mandatory/unknown), so a mandatory cap can never be declined.
 */
export function setConsentDecline(state, key, declined) {
  const cur = new Set(Array.isArray(state?.capabilityOptOuts) ? state.capabilityOptOuts : []);
  if (declined) cur.add(key); else cur.delete(key);
  state.capabilityOptOuts = optOutsFromDeclined(state.consentModel, [...cur]);
  return state;
}

/* ─── Persona selection (property layer · join-with-persona) ── */

/**
 * Load the user's personas for the join picker — the registry profiles
 * (`role: 'profile'`, incl. the always-present `default`). Pure read; on any
 * failure returns `[]` so the picker simply offers nothing (join minimally).
 * The shape is `[{ id, name }]`, freshest curation surfaced by the agents skill.
 *
 * @param {{callSkill:Function}} a
 * @returns {Promise<Array<{id:string,name:string}>>}
 */
export async function loadPersonas({ callSkill } = {}) {
  try {
    const reply = await callSkill('agents', 'listAgents', {});
    // BOTH shapes. The registry core answers `{agents:[…]}`, but the one route the shells reach `agents` ops
    // through adapts it to the chat renderer's `{items:[{id,label}]}` — a presentation adapter in the routing
    // path, so a programmatic caller gets the presentation shape too. Reading only `agents` meant this list
    // was ALWAYS empty on web and mobile, and a picker that renders only when it is non-empty was invisible
    // from the day it was written. Its own tests never caught it: they hand it personas directly.
    const rows = Array.isArray(reply?.agents) ? reply.agents
      : (Array.isArray(reply?.items) ? reply.items : []);
    return rows
      .filter((a) => a && a.role === 'profile')
      .map((a) => ({ id: a.agentId, name: a.name || a.agentId }));
  } catch {
    return [];
  }
}

/**
 * How a persona reads in a picker or on Review — ONE answer for both wizards on both shells. The default persona is
 * marked as the default; when it has no name of its own (its list entry falls back to its id, `default`), it reads as
 * the person's default persona in their language — a persona id never meets a person.
 * @param {{id: string, name?: string}} p
 * @param {(key: string, vars?: object) => string} t
 */
/**
 * The sentence a failed join shows: its locale key with what the key names (the persona already there), or the raw
 * failure when the cause had no key. Both wizards render this one.
 * @param {object} state  the join wizard's state after a failed submit
 * @param {Function} t     the translator
 * @returns {string|null}
 */
export function submitErrorText(state, t) {
  if (!state?.submitErrorKey) return state?.submitError ?? null;
  const pid = state.submitErrorParams?.personaId;
  if (!pid) return state.submitErrorParams ? t(state.submitErrorKey, state.submitErrorParams) : t(state.submitErrorKey);
  const held = (state.personas ?? []).find((p) => p?.id === pid) ?? { id: pid };
  return t(state.submitErrorKey, { persona: personaLabel(held, t) });
}

export function personaLabel(p, t) {
  const own = typeof p?.name === 'string' && p.name && p.name !== p.id ? p.name : null;
  if (p?.id !== 'default') return own ?? String(p?.id ?? '');
  return own ? t('circle.join.wizard.persona.default_suffix', { name: own }) : t('circle.persona_default_name');
}

/**
 * Record the joiner's persona choice. `null` (the protective default) means
 * "join minimally — disclose no background"; a profile id means "join AS this
 * persona, sharing what it discloses in THIS circle" (finalSubmit computes the
 * release). Only the identity part; the disclosure itself stays default-withhold.
 */
export function setPersona(state, personaId) {
  state.persona = (typeof personaId === 'string' && personaId.length) ? personaId : null;
  return state;
}

/* ─── Who joins: one line, and a fold for another name or more privacy ─────────────────────────────────────
 *
 * Step 3 used to ask a name (with a format rule) and then three groups of choices before the person had anything
 * to decide about (the 2026-11-05 walk). Now it names who joins in one line, "You join as Frits.", and keeps the
 * rest in a fold: another name in this circle (an optional mask; empty = the persona's name), the persona, how
 * much you show, the address, and the real separation, joining as a new persona. `state.handle` is the mask. */

/**
 * The persona's own name (Frits 2026-11-05: you join under your persona's NAME), in this order: a named persona's
 * name; for the default persona (or joining minimally) your profile name, what the name card saved. Only when there
 * is no name: the name the persona already goes by in circles (its stored handle, which a save of a name writes onto
 * the persona), and only if it is not a piece of a key (early handles were made from one: 'pzwopwk1'). Else ''.
 */
function personaNameOf(state) {
  const id = typeof state?.persona === 'string' && state.persona ? state.persona : 'default';
  const p = (state?.personas ?? []).find((x) => x?.id === id) ?? null;
  if (p && p.id !== 'default' && typeof p.name === 'string' && p.name.trim() && p.name !== p.id) return p.name.trim();
  if (id === 'default') {
    const own = typeof state?.profileName === 'string' ? state.profileName.trim() : '';
    if (own) return own;
  }
  const stored = state?.personaHandles?.[id];
  if (typeof stored === 'string' && isValidName(stored) && !isKeyLike(stored, state?.ownIds ?? [])) return stored.trim();
  return '';
}

/**
 * The name members of this circle will see: the other name typed in the fold, else the persona's name.
 * @returns {string}  '' when there is none (the fold opens with the name field)
 */
export function joinName(state) {
  const typed = typeof state?.handle === 'string' ? state.handle.trim() : '';
  return typed || personaNameOf(state);
}

/** True when there is no name to join under yet: the one line cannot be said, the fold must ask. */
export function joinNeedsName(state) {
  return !isValidName(joinName(state));
}

/**
 * The fold starts open when it holds the one thing left to do: a name to give, or a name the circle refused. "A name
 * to give" is read from the PERSONA, not from the field: the first typed letter is already a valid name, and a fold
 * that shut on it took the field away mid-word (the phone joined as "S" when "Sam" was being typed).
 */
export function joinFoldStartsOpen(state) {
  return !isValidName(personaNameOf(state)) || state?.handleRejected === true;
}

/**
 * A name typed (or picked) in the fold's name field. The fold that holds the field stays open from then on: a field
 * must not vanish while someone is typing in it. Both shells call this for every keystroke and every chip.
 * @returns {object} the same state, changed
 */
export function typeJoinName(state, value) {
  state.handle = typeof value === 'string' ? value : '';
  state.foldOpen = true;
  state.handleTyped = true;   // a name the PERSON typed in the fold: the only one that can be another name for this circle
  return state;
}

/** The one line naming who joins, or the request for a name when there is none. */
export function joinAsLine(state, t) {
  const name = joinName(state);
  return isValidName(name)
    ? t('circle.join.wizard.join_as.line', { name })
    : t('circle.join.wizard.join_as.no_name');
}

/**
 * Join as a NEW persona: the real separation (a new persona is a different person to everyone, members included,
 * where a new address only hides the link from other relays and members of one circle). Makes the persona (`agents.createProfile`, the same op
 * Mij uses), adds it to the picker and chooses it.
 *
 * The persona is made when this is pressed, before the join is sent. A wizard cancelled afterwards leaves it in Mij,
 * where the person sees it and can remove it: accepted, rather than a persona that exists only inside a wizard.
 *
 * @param {{state: object, callSkill: Function, name: string}} a
 * @returns {Promise<{ok: true, personaId: string}|{ok: false}>}
 */
export async function joinAsNewPersona({ state, callSkill, name } = {}) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!state || typeof callSkill !== 'function' || !isValidName(n)) return { ok: false };
  const before = new Set((state.personas ?? []).map((p) => p?.id));
  let reply = null;
  try { reply = await callSkill('agents', 'createProfile', newPersonaArgs(n)); } catch { return { ok: false }; }
  const personas = await loadPersonas({ callSkill });
  const replyId = reply?.profileId ?? reply?.agentId ?? reply?.entry?.agentId ?? null;
  const made = personas.find((p) => p.id === replyId)
    ?? personas.find((p) => !before.has(p.id) && p.name === n)
    ?? (replyId ? { id: replyId, name: n } : null);
  if (!made) return { ok: false };
  state.personas = personas.some((p) => p.id === made.id) ? personas : [...personas, made];
  setPersona(state, made.id);
  state.handle = '';   // the new persona's own name is the name
  return { ok: true, personaId: made.id };
}

/* ─── Reveal-state default at join (C7 · NOTE-reveal-state-and-profile-updates §1.6) ─ */

/** The personal-default fallback when the joiner has set no usual level yet. */
export const REVEAL_JOIN_FALLBACK = 'profile';

/**
 * Resolve the reveal preset the join starts at (§1.6): a per-circle `override`
 * wins; else the joiner's `personalDefault` ("your usual level") is honoured;
 * else the fallback. The circle-suggested level is NEVER an input here — it is
 * shown as a non-binding hint (`state.circleSuggestedReveal`), never forced.
 *
 * @param {{personalDefault?:string, override?:string}} a
 * @returns {'handle'|'profile'|'full'}
 */
export function resolveJoinRevealPreset({ personalDefault, override } = {}) {
  if (isRevealPreset(override)) return override;
  if (isRevealPreset(personalDefault)) return personalDefault;
  return REVEAL_JOIN_FALLBACK;
}

/**
 * Load the joiner's personal-default reveal level from their `default` profile
 * (`reveal.default` property). Best-effort; falls back to the join fallback.
 * This is your own usual level — read-only here (a settings surface sets it).
 *
 * @param {{callSkill:Function}} a
 * @returns {Promise<'handle'|'profile'|'full'>}
 */
export async function loadPersonalRevealDefault({ callSkill } = {}) {
  if (typeof callSkill !== 'function') return REVEAL_JOIN_FALLBACK;
  try {
    const props = (await callSkill('agents', 'getProfileProperties', { id: 'default' }))?.properties ?? {};
    const entry = props['reveal.default'];
    const preset = typeof entry === 'string' ? entry : entry?.value;
    return isRevealPreset(preset) ? preset : REVEAL_JOIN_FALLBACK;
  } catch {
    return REVEAL_JOIN_FALLBACK;
  }
}

/** Record the joiner's per-circle reveal-preset choice (adjustable, floors at `handle`). */
export function setJoinReveal(state, preset) {
  if (isRevealPreset(preset)) {
    state.revealPreset = preset;
    state.revealPicked = true;   // the PERSON's choice: a background read that lands later never replaces it
  }
  return state;
}

/**
 * Enact the chosen reveal preset for `contextId` (the joined circle) onto the
 * effective persona's per-circle disclosure BEFORE the join release is computed,
 * so the release honours the preset. ENABLE every attribute in tiers ≤ the chosen
 * preset, DISABLE those above (the same amount-cumulative rule as
 * `applyRevealPreset`, applied over the persona tier keys). Only the `enabled`
 * axis is touched. Best-effort per key. No-op when no preset is set.
 *
 * @param {{state:object, callSkill:Function, contextId:string}} a
 * @returns {Promise<{applied:boolean, preset?:string}>}
 */
export async function applyJoinRevealState({ state, callSkill, contextId } = {}) {
  const preset = state?.revealPreset;
  if (!isRevealPreset(preset) || typeof callSkill !== 'function' || !contextId) return { applied: false };
  const personaId = state.persona ?? 'default';
  const idx = REVEAL_PRESETS.indexOf(preset);
  const seen = new Set();
  for (let i = 0; i < REVEAL_PRESETS.length; i++) {
    for (const key of personaPresetKeys(REVEAL_PRESETS[i])) {
      if (typeof key !== 'string' || !key || seen.has(key)) continue;
      seen.add(key);
      try {
        await callSkill('agents', 'setProfileDisclosure', {
          id: personaId, contextId, key, enabled: i <= idx,
        });
      } catch { /* best-effort — one failed key must not block the join */ }
    }
  }
  return { applied: true, preset };
}

/* ─── Cross-circle linkability — the KEY choice (NOTE-identity-and-linkability, Decision B) ─
 *
 * SENSITIVE — this touches key custody. Linkability is a conscious JOIN-TIME choice:
 * present a FRESH per-circle key (unlinkable coincidence — the DEFAULT), or CONTINUE as
 * one of your existing selves by presenting the SAME per-circle key you use in another
 * circle (provably the same person to anyone in BOTH circles). No new crypto: the key you
 * present is `deriveCircleAddress(profileSeed, <sourceCircleId>)`, the spine's existing
 * per-circle address — "continue as self in circle X" = present circle X's address here.
 * A fresh key is `deriveCircleAddress(profileSeed, <this circle>)`, which the callSkill seam
 * derives by default; presenting a chosen existing key is the explicit opt-in that OVERRIDES it.
 */

/**
 * Build the "continue as an existing self?" option list from the circles the joiner
 * already belongs to (each circle you're in is one existing self, labelled by where
 * it lives). Excludes the circle being joined. `[{ circleId, name }]`.
 *
 * @param {Array<{id:string,name?:string}>} circles  the joiner's existing circles
 * @param {string} joiningCircleId                    the circle being joined (excluded)
 * @returns {Array<{circleId:string,name:string}>}
 */
export function existingSelvesFrom(circles, joiningCircleId) {
  if (!Array.isArray(circles)) return [];
  return circles
    .filter((c) => c && typeof c.id === 'string' && c.id && c.id !== joiningCircleId)
    .map((c) => ({ circleId: c.id, name: c.name || c.id }));
}

/**
 * Record the linkability choice. `'fresh'` (the default) = a fresh, unlinkable key;
 * any other string = a source circleId whose key to CONTINUE presenting (linkable to
 * that circle). Guarded so only a known existing-self circleId can be chosen.
 */
export function setLinkChoice(state, choice) {
  if (typeof choice !== 'string' || !choice || choice === 'fresh') {
    state.linkChoice = 'fresh';
    return state;
  }
  const known = Array.isArray(state.existingSelves)
    && state.existingSelves.some((s) => s.circleId === choice);
  state.linkChoice = known ? choice : 'fresh';
  return state;
}

/**
 * The sentence under the address choice, true for what is chosen: a new address hides the link from other relays and
 * from members of one circle, not from a relay both circles share (it sees one socket, the per-relay concession) nor
 * from members of both; the same address as in another circle shows every relay and those members that this is one
 * person.
 */
export function addressHintKey(state) {
  return isLinkableChoice(state) ? 'circle.join.wizard.link.hint_same' : 'circle.join.wizard.link.hint';
}

/** True when the joiner chose to continue as an existing self (a linkable key). */
export function isLinkableChoice(state) {
  return typeof state?.linkChoice === 'string' && state.linkChoice !== 'fresh';
}

/**
 * The per-circle ADDRESS the join should present, given the link choice. `undefined`
 * for the fresh/unlinkable default (the callSkill seam then derives this circle's own
 * address); for "continue as self in X" it is `circleAddressFor(X)` — the SAME key X
 * already records, which is what makes the two circles linkable. No new derivation.
 *
 * @param {object} state
 * @param {(circleId:string)=>(string|null)} circleAddressFor  the spine presenter
 * @returns {string|undefined}
 */
export function presentedCircleAddress(state, circleAddressFor) {
  if (!isLinkableChoice(state) || typeof circleAddressFor !== 'function') return undefined;
  try { return circleAddressFor(state.linkChoice) ?? undefined; }
  catch { return undefined; }
}

/**
 * Bootstrap the join-time identity inputs in the background so step 3 is ready:
 * the joiner's prior handles (suggestion source), their personal-default reveal
 * level (→ the starting preset, honouring §1.6), the non-binding circle-suggested
 * level from the invite, and the existing-selves list for the key choice. Mutates
 * + returns state. Every part is best-effort — a failure just leaves a safe default.
 *
 * @param {{state:object, callSkill:Function, circles?:Array}} a
 * @returns {Promise<object>} the mutated state
 */
/**
 * Your own name and the names your personas already go by. `name` is the profile's display name (what the name card
 * on Today saves); `handles` maps a persona id to its stored name in circles: the default persona's from your own
 * profile, each other persona's from its persona view. Best-effort: anything unreadable is simply absent.
 *
 * @returns {Promise<{name: string, handles: Record<string, string>, ids: string[]}>}
 */
export async function loadOwnNames({ callSkill, personas = null } = {}) {
  const out = { name: '', handles: {}, ids: [] };
  if (typeof callSkill !== 'function') return out;
  try {
    const entry = (await callSkill('pinboard', 'getMyProfile', {}))?.entry ?? null;
    if (typeof entry?.displayName === 'string') out.name = entry.displayName.trim();
    if (typeof entry?.webid === 'string' && entry.webid) out.ids.push(entry.webid);   // to refuse a stored name made from it
    if (typeof entry?.handle === 'string' && isValidName(entry.handle)) out.handles.default = entry.handle.trim();
  } catch { /* no profile: no name */ }
  const list = Array.isArray(personas) && personas.length ? personas : await loadPersonas({ callSkill });
  await Promise.all(list.filter((p) => p?.id && p.id !== 'default').map(async (p) => {
    try {
      const h = (await callSkill('agents', 'getPersonaView', { id: p.id }))?.properties?.handle;
      if (typeof h === 'string' && isValidName(h)) out.handles[p.id] = h.trim();
    } catch { /* offline: this persona's label stands */ }
  }));
  return out;
}

export async function prepareJoinIdentity({ state, callSkill, circles, profileIdOf = null } = {}) {
  const [priorHandles, personalDefault, own] = await Promise.all([
    loadPriorHandles({ callSkill }),
    loadPersonalRevealDefault({ callSkill }),
    loadOwnNames({ callSkill, personas: state.personas }),
  ]);
  state.priorHandles = priorHandles;
  state.profileName = own.name;          // the name the one line says when no persona or other name is chosen
  state.personaHandles = own.handles;    // the names your personas already go by in circles
  state.ownIds = own.ids;                // your own ids: a stored name that is a piece of one is not a name
  state.personalRevealDefault = personalDefault;
  // Circle-suggested level rides the invite; shown, NEVER forced.
  const suggested = state.invite?.suggestedReveal;
  state.circleSuggestedReveal = isRevealPreset(suggested) ? suggested : null;
  // Starting preset = personal default (override is null on first resolve) — a level the person already picked stands.
  if (!state.revealPicked) state.revealPreset = resolveJoinRevealPreset({ personalDefault });
  // Existing selves = the circles you're already in (each a presentable key).
  state.existingSelves = existingSelvesFrom(Array.isArray(circles) ? circles : [], state.invite?.groupId ?? null);
  // The persona this device is ALREADY in the invited circle as, if it is in it (`secondPersonaRefusal`).
  state.heldAs = heldPersonaIn(circles, state.invite?.groupId ?? null, profileIdOf);
  return state;
}

/** The persona list as read, plus a persona made in the wizard while the read ran (`joinAsNewPersona`). */
export function landedPersonas(state, read) {
  const ids = new Set(read.map((p) => p.id));
  return [...read, ...(state.personas ?? []).filter((p) => p && !ids.has(p.id))];
}

/**
 * The wizard's background reads (the rules, the personas, your names and circles) into an object of their own, for a
 * shell that renders state snapshots. It holds only what was read; `withJoinLate` lays it over the state of the moment.
 */
export async function loadJoinLate({ invite, callSkill, circles, profileIdOf = null } = {}) {
  const read = { invite };
  await fetchGroupRules({ state: read, callSkill });
  read.personas = await loadPersonas({ callSkill });
  try { await prepareJoinIdentity({ state: read, callSkill, circles, profileIdOf }); } catch { /* safe defaults */ }
  delete read.invite;
  return read;
}

/** The state as it is NOW with the background reads in it: the step, the typed name and every choice made stand. */
export function withJoinLate(state, read) {
  const next = { ...state, ...read, personas: landedPersonas(state, read.personas ?? []) };
  if (state.revealPicked) next.revealPreset = state.revealPreset;
  return next;
}

/**
 * The persona this device is already a member of `circleId` as — null when it is not in that circle, or when the
 * shell cannot say which persona a circle is (no `profileIdOf`): never a guess.
 */
function heldPersonaIn(circles, circleId, profileIdOf) {
  if (!circleId || typeof profileIdOf !== 'function' || !Array.isArray(circles)) return null;
  if (!circles.some((c) => c && (c.id ?? c.groupId) === circleId)) return null;
  try { return profileIdOf(circleId) ?? 'default'; } catch { return null; }
}

/**
 * ONE SELF PER CIRCLE ON A DEVICE. Two personas of one person cannot be told apart on the wire (unlinkability, by
 * design), so the circle cannot refuse a person's second persona; only the person's own device knows both are theirs.
 * A device holds a circle as one self, so when the circle being joined is one this device is already in as ANOTHER
 * persona, the join is refused before it is made (from another device it can be done). `{ personaId }` = the persona
 * already there; null = nothing in the way.
 * @param {object} state  the join wizard's state, after `prepareJoinIdentity`
 * @returns {{personaId: string}|null}
 */
export function secondPersonaRefusal(state) {
  const held = state?.heldAs;
  if (typeof held !== 'string' || !held) return null;
  const joining = typeof state.persona === 'string' && state.persona ? state.persona : 'default';
  return held === joining ? null : { personaId: held };
}

/* ─── Charter-driven skill-sharing default (fold-in phase C) ──── */

/**
 * Skills→property fold-in phase C (NOTE-skills-properties-audit, "charter-driven
 * default"). When the joined circle is ABOUT skills-matching — signalled by
 * `invite.offeringsMatching: true`, embedded at invite-build from the circle's board-8
 * skill record (`offeringsMatchingEnabled`, @onderling/kring-host/circleOfferings) — the
 * disclosure default for the persona's skill keys flips from withhold to enabled at
 * the COARSE rung `'category'` (only the taxonomy category is released, never the
 * text/tags). NEVER silent: the wizard renders this as a visible pre-checked line
 * the joiner can uncheck. Circles without the signal (incl. all older invites)
 * keep the protective default-withhold.
 *
 * Call after decodeInvite; mutates + returns state.
 */
export function applyCharterOfferingsDefault(state) {
  // Read-accept: new invites carry `offeringsMatching`; older invites embed
  // the legacy `skillsMatching` field. Both mean the same charter signal.
  const on = state?.invite?.offeringsMatching === true
          || state?.invite?.skillsMatching   === true;
  state.offeringsMatching = on;
  state.shareOfferingsAtJoin = on;
  return state;
}

/** Record the joiner's (un)check of the pre-checked skill-sharing line. */
export function setShareOfferingsAtJoin(state, on) {
  state.shareOfferingsAtJoin = on === true;
  return state;
}

/** The coarse rung the join-time default discloses offerings at (OFFERING_LADDER's coarsest). */
export const OFFERINGS_JOIN_RUNG = 'category';

/**
 * Enact the accepted skill-sharing default for `contextId` (the joined circle):
 * enable disclosure at the coarse `'category'` rung for every skill-kind driver
 * key on the effective persona (the chosen one, else `'default'` — the charter
 * default must also work for a first-join user who never made personas). No-op
 * unless `state.shareOfferingsAtJoin` is true. Best-effort per key; returns the
 * keys enabled so finalSubmit can fold them into the join release.
 *
 * @param {{state:object, callSkill:Function, contextId:string}} a
 * @returns {Promise<string[]>} the enabled skill keys
 */
export async function applyOfferingsDisclosureAtJoin({ state, callSkill, contextId } = {}) {
  if (state?.shareOfferingsAtJoin !== true || typeof callSkill !== 'function' || !contextId) return [];
  const personaId = state.persona ?? 'default';
  let drivers = {};
  try { drivers = (await callSkill('agents', 'getProfileDrivers', { id: personaId }))?.drivers ?? {}; }
  catch { return []; }
  const keys = Object.entries(drivers)
    // offering-kind drivers (legacy `skill` kind read-accepted / normalized)
    .filter(([, v]) => normalizeDriverKind(v?.kind) === 'offering')
    .map(([k]) => k);
  const enabled = [];
  for (const key of keys) {
    try {
      const r = await callSkill('agents', 'setProfileDisclosure', {
        id: personaId, contextId, key, enabled: true, rung: OFFERINGS_JOIN_RUNG,
      });
      if (r?.ok !== false) enabled.push(key);
    } catch { /* best-effort — one failed key must not block the join */ }
  }
  return enabled;
}

/* ─── Initial state + final-submit chain ───────────────────── */

/**
 * The join flow's DECLARED steps (batch 6) — the first flow to live on a manifest (`pinboard`'s
 * `flows: [{ id: 'joinGroup', … }]`), and this export is what keeps that declaration honest: the
 * flow-integrity guard (G-S3, `scripts/flowIntegrity.test.js`) asserts declared ids ≡ these ids and
 * that the `next` chain is acyclic and fully reachable. The wizard's own machine still runs on the
 * numeric `state.step` 1..3 below — this is a DECLARATION of that existing flow, not a rewrite —
 * and the index of each entry is its numeric step minus one.
 */
export const JOIN_FLOW_STEPS = Object.freeze([
  // step 1 — paste/scan the invite; decode + validate it (`decodeInvite`).
  Object.freeze({ id: 'invite',   next: 'consent' }),
  // step 2 — the rules gate: circle rules + privacy notice + the join-time capability consent.
  Object.freeze({ id: 'consent',  next: 'identity' }),
  // step 3 — who joins: handle, persona, reveal preset, the key/link choice; then `finalSubmit`.
  Object.freeze({ id: 'identity', next: null }),
]);

/**
 * Has the person put anything INTO this wizard yet?
 *
 * Shared because both shells ask it and neither should answer it its own way: a dismissal that throws
 * away a read set of rules, an acknowledged privacy notice and a typed handle is the same loss on a
 * phone and in a browser. It is deliberately generous — anything that took a decision counts, including
 * turning the address-sharing default OFF, which is a choice even though it leaves no text behind.
 *
 * Step 1 with nothing touched is NOT dirty: opening an invite and immediately backing out should cost
 * no dialog. (Found 2026-08-31: hardware back and a tap outside the sheet both discarded a half-filled
 * join silently — three times in one sitting, twice mid-typing.)
 *
 * @param {object} state — a `joinGroupState` shape
 * @returns {boolean}
 */
export function isJoinDirty(state) {
  if (!state || typeof state !== 'object') return false;
  if (state.submitting) return true;              // mid-flight: never drop it on a stray tap
  if (Number(state.step) > 1) return true;
  if (state.rulesAccepted === true) return true;
  if (state.privacyAccepted === true) return true;
  if (typeof state.handle === 'string' && state.handle.trim() !== '') return true;
  if (state.persona != null) return true;
  if (Array.isArray(state.capabilityOptOuts) && state.capabilityOptOuts.length > 0) return true;
  if (state.shareAddress === true) return true;   // the address share starts OFF, so ON is a choice
  return false;
}

export function initialState() {
  return {
    step:             1,            // 1..3 — JOIN_FLOW_STEPS[step - 1] is the declared name
    invite:           null,         // decoded invite object
    inviteParseError: null,
    inviteErrorKey:   null,         // the locale key of why the invitation does not work (decodeInvite)
    rulesText:        null,
    rulesDoc:         null,      // 5.5b — structured v2 doc; null → fallback to rulesText
    rulesError:       null,
    rulesAccepted:    false,
    privacyAccepted:  false,
    shareAddress:     false,        // strict by default (the sitting): other members reach you directly only when you tick it
    // the join-time capability consent (opt-outable caps + this joiner's declines).
    consentModel:     { items: [], keys: [] },
    capabilityOptOuts: [],
    handle:           '',           // the other name for this circle, typed in the fold ('' = the persona's name)
    profileName:      '',           // your own name (prepareJoinIdentity), what the one line says by default
    personaHandles:   {},           // persona id → the name it already goes by in circles (prepareJoinIdentity)
    ownIds:           [],           // your own ids (prepareJoinIdentity), to refuse a stored name made from one
    // Property layer — join-with-persona. `null` = join minimally (disclose no
    // background); a profile id = join AS that persona (its per-circle disclosure
    // applies). `personas` is the picker's option list, lazily loaded. Protective
    // default: null (first join discloses nothing regardless — this is the label).
    persona:          null,
    personas:         [],
    // Fold-in phase C — charter-driven skill-sharing default. `offeringsMatching`
    // mirrors the invite's embedded circle signal; `shareOfferingsAtJoin` is the
    // joiner's decision on the visible pre-checked line (applyCharterOfferingsDefault
    // pre-checks it ONLY for a matching circle; otherwise both stay false =
    // default-withhold).
    offeringsMatching:    false,
    shareOfferingsAtJoin: false,
    // Wave B — prior-handle suggestions (your own handles; loadPriorHandles).
    priorHandles:     [],
    // Wave B — handle-uniqueness rejection surfaced back on the handle step so the
    // joiner can pick another. `handleRejected` flags it; `submitErrorKey` is the
    // localisable key the shell renders via t() (invariant #8), null = no i18n key.
    handleRejected:   false,
    submitErrorKey:   null,
    /** Machine-readable failure reason — see the catch in `finalSubmit` for why both exist. */
    submitErrorReason: null,
    /** What the error key names (`{ personaId }` for the persona a circle is already held as), or null. */
    submitErrorParams: null,
    // Wave B — reveal-state default (C7 · §1.6). `revealPreset` = the chosen
    // in-circle disclosure level (handle|profile|full), starting at the personal
    // default; `personalRevealDefault` = your usual level (loaded, overridable);
    // `circleSuggestedReveal` = the admin's NON-BINDING hint from the invite (shown).
    revealPreset:            null,
    personalRevealDefault:   REVEAL_JOIN_FALLBACK,
    circleSuggestedReveal:   null,
    // Wave B — cross-circle linkability key choice (SENSITIVE). `'fresh'` (default) =
    // a fresh, unlinkable per-circle key; a circleId = continue as the self living
    // there (present that circle's key → provably linkable). `existingSelves` = the
    // circles you're already in, each a presentable existing self.
    linkChoice:       'fresh',
    existingSelves:   [],
    submitting:       false,
    submitError:      null,
  };
}

/**
 * Final submission chain.  ONE path: `kind:'membershipCode'`.
 * Mutates state.submitting / state.submitError.  Returns
 * `{result?, state}` so the caller can react to success.
 *
 * setMyHandle → redeemMembershipCode → (on invalid-or-expired-code)
 *   sendPeerRedeem fallback → recordRemoteRedemption mirror.
 *
 * A second path used to sit here for the old GroupManager invite
 * (`redeemInviteWithGate` → setMyHandle → redeemInvite). It was removed
 * 2026-08-19: BOTH halves of that mechanism were already gone. `issueInvite`
 * and `redeemInvite` live in `@onderling/identity-resolver` and are wired only
 * by the retired tasks-v0 app, so this app could neither mint such an invite nor
 * redeem one — the branch ended in a call that threw `Unknown skill`. Anything
 * that is not a membership code is now refused by NAME instead.
 *
 * `circleAddressFor(circleId)` (optional) is the spine's per-circle address
 * presenter; it lets the SENSITIVE "continue as an existing self" choice present a
 * chosen existing key instead of the fresh (this-circle) default. Absent → fresh.
 */
export async function finalSubmit({
  state, callSkill, sendPeerRedeem, circleAddressFor, signCircleLink,
  dialEndpoint = null, activeEndpointUrl = null, onJoined = null,
  // Called when the chain moves to a new stage, so a wizard that renders from a state SNAPSHOT can
  // repaint mid-submit. Cosmetic by contract: the stage is on `state` either way.
  onStage = null,
}) {
  // A join that stands but whose chosen name was not kept: the button writes the record again, never the redeem.
  if (state?.nameNotKept === true && state.joined) return retryKeepName({ state, callSkill, circleAddressFor });
  // the same join, as asked, for a try the device makes itself when the admin did not answer (joinReask.js)
  const asked = { state, callSkill, sendPeerRedeem, circleAddressFor, signCircleLink, dialEndpoint, activeEndpointUrl, onJoined, onStage };
  let asPersona = null;   // the persona this circle is being joined AS (bound before the redeem), if any
  state.submitting    = true;
  state.submitStage   = 'redeeming';
  state.submitError   = null;
  state.submitErrorKey = null;
  state.submitErrorParams = null;
  state.handleRejected = false;
  // The name the circle will hold: the other name from the fold, else the persona's (or your own) name. Resolved
  // once here, so everything below sends the name the one line said. The fold's own field is given back on a failure
  // (below), except when the circle refused that name: then the name it refused is in the field, to change.
  const ownField = state.handle;
  state.handle = joinName(state);
  // ANOTHER NAME IN THIS CIRCLE ONLY (decision 2026-11-06, the fold's optional mask; Frits 2026-11-30: one persona name
  // everywhere, another only by choice): a name typed in the fold that differs from the persona's own name is this
  // circle's alone. It rides the redeem and the circle's record, and the persona is not renamed by it. A persona with
  // no name takes the typed name as its name (below, `setMyHandle`).
  const personaName = personaNameOf(state);
  // Only a name the person TYPED in the fold (`typeJoinName`), on a join that may name the persona at all: a pair
  // roster's join (profileHandle false, its own handle) and a programmatic join with a given handle are not a name
  // chosen for this circle, and must never wait on (or fail by) the chosen name's record (development, 2026-11-30).
  state.chosenHandle = (state.handleTyped === true && state.profileHandle !== false
    && isValidName(personaName) && state.handle !== personaName) ? state.handle : null;
  try {
    // THE PERSON'S ONE ACT (actState.js `asOneAct`): from here to the redeem's answer is one tap, so the act strip paints
    // its real end. Step by step it painted the local redeem's invalid-or-expired-code, which is how a join from another
    // device is MEANT to begin (it sends the wizard to the admin over the peer path), on a join that then worked. The
    // steps make their calls through the waist the act hands them (`cs`), so only THESE calls are inside the act.
    const joinSteps = async (cs = callSkill) => {
    // J-CP1 (S4, 2026-07-29) — be ON the circle's endpoint before asking its admin for anything.
    // Best-effort: a join that would have worked over a shared transport must not start failing
    // because a relay was unreachable, so a dial failure is logged and the chain continues.
    await dialInviteEndpoint({ invite: state.invite, dialEndpoint, activeEndpointUrl });
    // JOINING AS A PERSONA: bind the circle to the persona the joiner picked BEFORE the redeem — the address, the link
    // proof and the redeem's sender computed below are then the persona's, and the persona is on the invite's relay on
    // its own socket. (A join without a persona, or as the default, is exactly as before.)
    asPersona = typeof state.persona === 'string' && state.persona && state.persona !== 'default' ? state.persona : null;
    // ONE SELF PER CIRCLE ON A DEVICE: a circle this device is already in as another persona is refused before anything
    // is sent — what the wizard already knows (`secondPersonaRefusal`), and what the device's own bind says.
    const refused = secondPersonaRefusal(state);
    if (refused) throw alreadyInAsError(refused.personaId);
    if (asPersona && state.invite?.groupId) {
      const bound = await cs('household', 'bindCirclePersona', {
        circleId: state.invite.groupId, personaId: asPersona,
        ...(typeof state.invite.relayUrl === 'string' && state.invite.relayUrl ? { relayUrl: state.invite.relayUrl } : {}),
      }).catch((err) => ({ ok: false, reason: err?.message ?? 'bind-failed' }));
      if (bound?.reason === 'already-in-as') throw alreadyInAsError(bound.personaId);
      if (!bound?.ok) throw Object.assign(new Error(`persona-not-bound: ${bound?.reason ?? 'unknown'}`), { reason: 'persona-not-bound' });
    }
    return runFinalSubmitChain(state, cs, sendPeerRedeem, circleAddressFor, signCircleLink);
    };
    const result = typeof callSkill?.asOneAct === 'function'
      // `failureSaid`: the wizard tells a failed join itself, in words beside its button (submitErrorText)
      ? await callSkill.asOneAct({ appOrigin: 'pinboard', opId: 'redeemMembershipCode', args: { groupId: state.invite?.groupId ?? null }, failureSaid: true }, joinSteps)
      : await joinSteps();
    // carry the joiner's declined caps out with the success envelope so the host records
    // them into the member's prefs (`override.capabilityOptOuts`), feeding the gate's admin ∩ user set.
    if (result && Array.isArray(state.capabilityOptOuts) && state.capabilityOptOuts.length) {
      result.capabilityOptOuts = [...state.capabilityOptOuts];
    }
    // `submitting` stays TRUE across the reachability work below: the wizard is still open and the
    // person is still waiting on it, so hiding the status there left them looking at a finished-looking
    // form that did not close. What changes is WHAT it says — see the stage set below.
    // A joined circle is not yet a REACHABLE one (found on hardware 2026-07-30).
    //
    // Before anyone can message a new member, their device must register its per-circle address for the
    // circle and bind the other members' circle addresses to their keys from the roster. Both existed;
    // neither was reached from the join. They hung off `CircleLauncherScreen`'s load and circle-open
    // effects, so a join that happened anywhere else -- a tapped invite link opens this wizard over
    // whatever screen you were on -- left the member on the roster at an address their own device had
    // never registered. Confirmed by experiment: the roster had the address, the relay did not, and a
    // restart fixed it. A new member was unreachable until they relaunched the app, which is exactly
    // when someone is most likely to message them.
    //
    // The seam lives HERE rather than only in `joinCircleFromInvite` because the wizard calls
    // `finalSubmit` directly -- this is the one choke point the UI and the programmatic path share.
    // Best-effort and after the fact: the join has already succeeded, and failing it here would turn a
    // completed join into a reported failure.
    // The membership is REAL from here on; what follows is reachability + bookkeeping. Say which of the
    // two the person is waiting on. On a phone the redeem answered in about a second and the wizard then
    // sat on one undifferentiated "Joining…" for ~40 s while `makeCircleReachable` registered this
    // device's address across every circle it is in and re-read the roster — work that grows with how
    // many circles you have and says nothing about whether the join worked. The stage lives here, where
    // the chain is; both wizards render it (`joinSubmitLabelKey`), neither decides it.
    // "Connecting" waits for this device's address on the relay and the members' addresses bound, NOT for the
    // circle's lanes: `makeCircleReachable` starts that pull and settles without it (an open circle repaints when
    // the answer lands, however late the other members answer).
    state.submitStage = 'connecting';
    if (typeof onStage === 'function') { try { onStage(state.submitStage); } catch { /* cosmetic */ } }
    // Record this circle membership into the profile registry (restore-data) so a restored device knows its circles + the
    // handle it used there: the one choke point both the UI and the programmatic path share. Only when handle + a resolved
    // address are present (the registry setter requires both). The wrapped-key ref is written later (group-key event).
    // STARTED here, beside the reachability work: after it, the sheet stood on "connecting" for about 7 s more on a phone.
    let nameKept = null;
    if (result && result.groupId && state.handle && typeof circleAddressFor === 'function') {
      // Under the persona it was joined AS: the circle was bound to it before the redeem, so the address computed here IS
      // that persona's (a join without a persona is the default's, as before).
      state.joined = { result, asPersona };
      if (state.chosenHandle) {
        // A NAME CHOSEN FOR THIS CIRCLE is no longer restore data only: without it on the record the next rename says the
        // persona's names here. So the join never ends without it: tried again, and a write that still fails is said
        // (`name_not_kept`); the wizard's button then tries the write again, never the redeem (`retryKeepName`).
        state.chosenNameAt = Date.now();
        nameKept = keepChosenName(state, callSkill, circleAddressFor);
      } else {
        recordJoinedCircle(state, callSkill, circleAddressFor);
      }
    }
    if (result && result.groupId && typeof onJoined === 'function') {
      // …with the invite it redeemed: the circle's connection point is recorded there, before presence and the pull.
      try { await onJoined({ circleId: result.groupId, invite: state.invite ?? null }); }
      catch { /* reachability is repaired on the next circles load either way */ }
    }
    if (nameKept) await nameKept;
    state.submitting = false;
    state.submitStage = null;
    state.reasking = false;
    // joined: the device asks this join no more, whoever's try it was
    try { sendPeerRedeem?.reask?.cancel?.(joinReaskKey(state.invite, state.persona)); } catch { /* none kept */ }
    // the chosen name not kept: no result yet, so both wizards stay open and say it (their failure path paints the key)
    return { result: state.nameNotKept === true ? null : result, state };
  } catch (err) {
    // The join did not happen: a circle bound to a persona for it goes back to the default.
    if (asPersona && state.invite?.groupId && err?.reason !== 'already-in-as-another-persona') {
      await callSkill('household', 'bindCirclePersona', { circleId: state.invite.groupId, personaId: null }).catch(() => {});
    }
    // Handle-uniqueness rejection (Decision C): surface it as a localisable prompt to
    // pick another handle, and keep the joiner on the handle step. Any other error is
    // reported verbatim (raw substrate string) as before.
    //
    // `submitErrorReason` is the MACHINE-readable half, and it is why this block changed (2026-07-30).
    // The typed reason exists right here — the throw sites mint `admin-unreachable` and `handle-taken`
    // deliberately — and it used to be spent entirely on choosing a locale key. A programmatic caller
    // (`joinCircleFromInvite`) reads `submitError`, which these branches never set, so every typed failure
    // reached it as a bare `join-failed`. That made "this invite expired" indistinguishable from "the admin
    // is offline" — a distinction that matters to the person joining, and one that made the invite-expiry
    // bug found the same week harder to diagnose than it needed to be.
    if (err?.reason === 'already-in-as-another-persona') {
      // This device is in the circle already, as another of the person's personas — one self per circle on a device.
      state.submitError = err.message;
      state.submitErrorKey = 'circle.join.wizard.persona.already_in';
      state.submitErrorParams = { personaId: err.personaId ?? null };
      state.submitErrorReason = 'already-in-as-another-persona';
    } else if (err?.reason === 'handle-taken' || /handle-taken/.test(String(err?.message ?? ''))) {
      // People may share a name now; the one name a circle still refuses is a current bot's (the admin's redeem).
      state.handleRejected = true;
      state.submitErrorKey = 'circle.errors.invalid_handle.handle-taken';
      state.submitErrorReason = 'handle-taken';
      state.step = 3;
    } else if (/invite-redemption-limit-reached/.test(String(err?.message ?? ''))) {
      // B5 — the ISSUER refused: this invite has admitted everyone it may. A different failure from
      // an expired code (a fresh one from the same admin fixes it) and from an offline admin (waiting
      // fixes it), so it gets its own typed reason and its own sentence rather than a raw substrate
      // string. The joiner is told the invite is spent, never the circle's limit.
      state.submitError = err?.message ?? String(err);
      state.submitErrorKey = 'circle.invite.limit_reached';
      state.submitErrorReason = 'invite-redemption-limit-reached';
    } else if (/removed-from-circle/.test(String(err?.message ?? ''))) {
      // The admin removed this person from the circle; the invite they kept does not undo that. A new invite from an
      // admin is the way back — said, never "joined".
      state.submitError = err?.message ?? String(err);
      state.submitErrorKey = 'circle.invite.removed_from_circle';
      state.submitErrorReason = 'removed-from-circle';
    } else if (err?.reason === 'admin-unreachable') {
      // J-NP2 — a notice, not a failure verdict: no admin was online, the invitation stays valid, try
      // again later. The state keeps the decoded invite, so retrying is the same wizard, same step.
      state.submitErrorKey = 'circle.nearbyScreen.join_no_admin';
      state.submitErrorReason = 'admin-unreachable';
      // …and the device asks again by itself, with a growing wait, until the invite ends: the admin may have counted
      // this person in already while her answer was lost (joinReask.js). Said so, beside "try again later".
      if (keepAsking(asked)) { state.reasking = true; state.submitErrorKey = 'circle.nearbyScreen.join_no_admin_reasking'; }
    } else if (err?.reason === 'no-own-route') {
      // the redeem found no route that carries this self's own address (no relay, no local network up): it was held
      // and withdrawn, never sent another way. Said as it is, with the fix the joiner has: a connection point.
      state.submitErrorKey = 'circle.nearbyScreen.join_no_own_route';
      state.submitErrorReason = 'no-own-route';
    } else if (/rules-acceptance-required/.test(String(err?.message ?? ''))) {
      // The admitting device's rules gate: this circle's agreements must be accepted before joining.
      // The wizard's consent step normally guarantees the acceptance rides the redeem, so this reaches
      // a person only via a programmatic join (or a modified client) — still a sentence, not a raw
      // substrate string, and typed so `joinCircleFromInvite` callers can act on it.
      state.submitError = err?.message ?? String(err);
      state.submitErrorKey = 'circle.errors.rules_acceptance_required';
      state.submitErrorReason = 'rules-acceptance-required';
    } else if (INVITE_REFUSALS.includes(err?.reason) || /invalid-or-expired-code/.test(String(err?.message ?? ''))) {
      // The inviter refused, with any other code of the closed set: an expired or rotated-away code ("ask for a fresh
      // invite", not "try again later"), a request without what the joiner brings, or a refusal it did not name. Every
      // one is said in words (inviteRefusals.js), never as the wire's code.
      const code = INVITE_REFUSALS.includes(err?.reason) ? err.reason : 'invalid-or-expired-code';
      state.submitError = err?.message ?? String(err);
      state.submitErrorKey = inviteRefusalKey(code);
      state.submitErrorReason = code;
    } else {
      state.submitError = err?.message ?? String(err);
      state.submitErrorReason = 'join-failed';
    }
    if (state.submitErrorReason !== 'handle-taken') state.handle = ownField;
    state.submitting = false;
    state.submitStage = null;
    return { state };
  }
}

/**
 * Connect to the endpoint the invite names, before the redeem that needs it.
 *
 * The ordering bug this fixes (J-CP1, walked on hardware 2026-07-29): the only consumer of an invite's
 * `relayUrl` ran from the join callback, which needs a circle id — which only exists once the join has
 * already succeeded. So a joiner adopted the circle's relay strictly AFTER the redeem that had to travel
 * over it. With a relay-only admin and a joiner on defaults, the redeem went out over NKN, waited 15s for
 * an HI that could never arrive, and the join died holding an invite that named the relay it needed.
 *
 * Best-effort on purpose. The decision is `endpointToDialForInvite`; connecting belongs to the host, so it
 * arrives as a seam. A missing seam is not an error — the programmatic path (`joinCircleFromInvite`) is
 * used by callers that manage their own transport.
 */
async function dialInviteEndpoint({ invite, dialEndpoint, activeEndpointUrl }) {
  if (typeof dialEndpoint !== 'function') return { dialled: null };
  const active = typeof activeEndpointUrl === 'function' ? activeEndpointUrl() : activeEndpointUrl;
  const url = endpointToDialForInvite({ invite, activeUrl: active ?? null });
  if (!url) return { dialled: null };
  try {
    await dialEndpoint(url);
    return { dialled: url };
  } catch (err) {
    // Not fatal: the admin may still be reachable another way, and a hard failure here would turn a
    // working join into a broken one.
    if (typeof console !== 'undefined') {
      console.warn(`[join] could not connect to the invite's endpoint ${url}:`, err?.message ?? err);
    }
    return { dialled: null, error: err?.message ?? String(err) };
  }
}

/**
 * Keep a join whose admin did not answer, to be asked again by the device (joinReask.js). One try is the same
 * `finalSubmit`, as the person asked it: done when it joins or is refused for another reason, again when the admin is
 * silent once more. A try is skipped (asked later) while the person's own try runs. False: no re-ask on this sender.
 */
function keepAsking(asked) {
  const { state, sendPeerRedeem } = asked;
  const reask = sendPeerRedeem?.reask;
  const key = joinReaskKey(state?.invite, state?.persona);
  if (typeof reask?.keep !== 'function' || !key) return false;
  const until = Number.isFinite(state.invite?.expiresAt) ? state.invite.expiresAt : null;
  return reask.keep(key, async () => {
    if (state.submitting) return REASK.AGAIN;
    const out = await finalSubmit(asked);
    if (out?.result) return REASK.DONE;
    return state.submitErrorReason === 'admin-unreachable' ? REASK.AGAIN : REASK.DONE;
  }, { until });
}

/**
 * Typed admin-unreachable error (J-NP2). The invite is NOT consumed by this failure — the state keeps it,
 * so "try again later" is literally a retry of the same wizard.
 */
function adminUnreachableError() {
  const e = new Error('admin-unreachable');
  e.reason = 'admin-unreachable';
  return e;
}

/**
 * The joined circle on the restore list. NOT waited for, as a circle just made is not: the membership stands without it,
 * and a circle missing from the list is put there at the next boot (restoreListHeal.js), then without the name used there.
 */
function recordJoinedCircle({ joined: { result, asPersona }, handle }, callSkill, circleAddressFor) {
  Promise.resolve().then(() => {
    const address = circleAddressFor(result.groupId);
    return address ? callSkill('agents', 'setProfileCircleMembership', { id: asPersona ?? 'default', circleId: result.groupId, handle, address }) : null;
  }).catch((err) => {
    if (typeof console !== 'undefined') console.warn(`[restore-data] the joined circle ${String(result.groupId).slice(0, 12)}… is not in the restore list yet (the next boot retries): ${err?.message ?? err}`);
  });
}

/** How often the record of a name chosen for one circle is tried before the person is told (and the pause before each). */
const KEEP_NAME_PAUSES_MS = Object.freeze([0, 400, 1500]);

/**
 * Write the circle's record WITH the name chosen for it (a dated mark), tried up to three times. Sets
 * `state.nameNotKept` and the notice key when every try failed; clears both when one succeeded.
 * @returns {Promise<boolean>} whether the record now holds the mask
 */
async function keepChosenName(state, callSkill, circleAddressFor, { pauses = KEEP_NAME_PAUSES_MS } = {}) {
  const { result, asPersona } = state.joined ?? {};
  let kept = false;
  for (const ms of pauses) {
    if (ms) await new Promise((r) => setTimeout(r, ms));
    try {
      const address = circleAddressFor?.(result?.groupId) ?? null;
      if (!address) continue;
      const r = await callSkill('agents', 'setProfileCircleMembership', {
        id: asPersona ?? 'default', circleId: result.groupId, handle: state.handle, address,
        // the name chosen for this circle only: the roster writer says it here and the persona's names nowhere here
        chosenName: { handle: state.chosenHandle, at: state.chosenNameAt },
      });
      if (r?.ok === true) { kept = true; break; }   // only a write that says so: an answer without `ok` (a refusal, an error) is not kept
    } catch { /* tried again */ }
  }
  state.nameNotKept = !kept;
  state.submitErrorKey = kept ? null : 'circle.join.wizard.name_not_kept';
  state.submitErrorParams = kept ? null : { name: state.chosenHandle };
  return kept;
}

/**
 * The wizard's button after a join that stands but whose chosen name was not kept: the record's write again, never the
 * redeem. Both shells call this in place of `finalSubmit` while `state.nameNotKept` is set.
 * @returns {Promise<{result: object|null, state: object}>}
 */
export async function retryKeepName({ state, callSkill, circleAddressFor, pauses = KEEP_NAME_PAUSES_MS }) {
  state.submitting = true;
  const kept = await keepChosenName(state, callSkill, circleAddressFor, { pauses });
  state.submitting = false;
  return { result: kept ? state.joined?.result ?? null : null, state };
}

/** Throw a typed handle-taken error the finalSubmit catch maps to the localised prompt. */
/** The refusal of a second persona's join of a circle this device is already in (`personaId` = the one it is in as). */
function alreadyInAsError(personaId) {
  return Object.assign(new Error(`already-in-as-another-persona: ${personaId ?? '?'}`), { reason: 'already-in-as-another-persona', personaId: personaId ?? null });
}

function handleTakenError() {
  const e = new Error('handle-taken');
  e.reason = 'handle-taken';
  return e;
}

async function runFinalSubmitChain(state, callSkill, sendPeerRedeem, circleAddressFor, signCircleLink) {
  const inv = state.invite;
  // SENSITIVE — the presented per-circle KEY. undefined = fresh/unlinkable (the seam
  // derives this circle's own address); a value = the chosen existing self's key.
  const circleAddress = presentedCircleAddress(state, circleAddressFor);
  // Signing PROOF that the joiner controls that key (Decision B — the "continue as an
  // existing self" claim must be PROVABLE, not merely asserted: a co-member who has seen
  // the source address cannot forge this signature). Signed by the SOURCE circle's identity
  // (state.linkChoice) over a challenge bound to the JOINING circle. The admin verifies it
  // and drops the linkage if it's missing/invalid. Absent seam ⇒ no proof ⇒ admin drops it.
  let circleAddressProof = null;
  if (circleAddress && typeof signCircleLink === 'function') {
    try { circleAddressProof = (await signCircleLink(state.linkChoice, inv?.groupId, circleAddress)) ?? null; }
    catch { circleAddressProof = null; }
  }
  const circleAddressArg = circleAddress
    ? { circleAddress, ...(circleAddressProof ? { circleAddressProof } : {}) }
    : {};

  if (inv?.kind === 'membershipCode' && inv.code && inv.groupId) {
    // ONE SELF PER CIRCLE ON A DEVICE, for a join as the general persona too: the device's bind says whether this circle
    // is held here by another self (a persona join asked it already, binding the circle to that persona).
    const asPersona = typeof state.persona === 'string' && state.persona && state.persona !== 'default';
    if (!asPersona) {
      const held = await callSkill('household', 'bindCirclePersona', { circleId: inv.groupId, personaId: null })
        .catch(() => null);
      if (held?.reason === 'already-in-as') throw alreadyInAsError(held.personaId);
    }
    // Path A — membershipCode. The join handle becomes the person's handle — unless the caller said it is for this
    // circle's row only (`profileHandle: false`: the pair roster's derived placeholder for a person without one).
    // A name chosen for this circle only never touches the persona (`state.chosenHandle`, set in finalSubmit).
    if (state.profileHandle !== false && !state.chosenHandle) {
      // Named by its circle, so the handle lands on the self this circle is bound to. A join AS a persona must never
      // touch the default self: without the circle the call acts as the general self, renaming it — and the default's
      // name then reaches every circle the default is in, tying the persona to it there. (No circle = the Mij path,
      // renaming the general self on purpose.)
      const handle = await callSkill('pinboard', 'setMyHandle', { handle: state.handle, groupId: inv.groupId });
      if (handle?.reason === 'handle-taken') throw handleTakenError();
      if (handle?.ok === false || handle?.error) {
        throw new Error(handle.error ?? "Couldn't set handle.");
      }
    }
    // Fold-in phase C — enact the ACCEPTED charter-driven skill-sharing default BEFORE the
    // release is computed, so the coarse (category-rung) skill keys ride the same join release.
    // The effective persona falls back to 'default' when joining minimally: the accepted skills
    // default must still work for a joiner who never made personas (setShareOfferingsAtJoin(false)
    // — unchecking the visible line — keeps everything withheld, exactly as before).
    await applyOfferingsDisclosureAtJoin({ state, callSkill, contextId: inv.groupId });
    // Wave B — enact the chosen reveal preset (C7 · §1.6) onto the persona's per-circle
    // disclosure BEFORE the release, so the join release honours the reveal-state default.
    await applyJoinRevealState({ state, callSkill, contextId: inv.groupId });
    // Property layer — join AS a chosen persona: release what that persona discloses in THIS circle
    // (getPersonaRelease) and carry it so the roster records it. No persona / nothing disclosed → absent (withhold).
    let personaProperties;
    const releasePersona = state.persona
      ?? ((state.shareOfferingsAtJoin === true || isRevealPreset(state.revealPreset)) ? 'default' : null);
    if (releasePersona) {
      try { personaProperties = (await callSkill('agents', 'getPersonaRelease', { id: releasePersona, contextId: inv.groupId }))?.released; }
      catch { personaProperties = undefined; }
    }
    const personaArg = (personaProperties && Object.keys(personaProperties).length) ? { personaProperties } : {};
    // Rules acceptance (task #80, sitting-A decision): the wizard's tick becomes the CURRENT rules
    // version as a string on the redeem — the writer records it verbatim onto the SIGNED join
    // statement, and every receiving device's fold is what judges it. Unticked (a programmatic caller
    // that did not pass acceptance) sends nothing, and a rules-gated fold refuses the join — the
    // statement is the record, never the tick-box. Versions are monotonic integers from 1
    // (createGroupV2 / updateGroupRules), so an invite without an embedded rules doc means v1.
    const rulesArg = state.rulesAccepted === true
      ? { rulesAccepted: String(inv.rules?.version ?? 1) }
      : {};
    const redeem = await callSkill('pinboard', 'redeemMembershipCode', {
      groupId: inv.groupId, code: inv.code,
      ...(state.handle ? { peerDisplay: state.handle } : {}),
      ...personaArg, ...circleAddressArg, ...rulesArg,
    });
    if (redeem?.error === 'handle-taken') throw handleTakenError();
    // Cross-instance fallback.
    if (redeem?.error === 'invalid-or-expired-code' && inv.adminPeerAddr && typeof sendPeerRedeem === 'function') {
      // J-NP2 — the admin-offline case gets its own TYPE. The peer redeem reaching nobody (a transport
      // throw, a timeout, an empty reply) is not a broken invite: the code may be perfectly valid and the
      // admin's phone simply off. Reported generically, this failure is indistinguishable from a bad
      // invite, people conclude the app does not work, and the retry that would have succeeded never
      // happens. Same pattern as handle-taken: typed here, mapped to a localisable key in the catch.
      let peerReply;
      try {
        peerReply = await sendPeerRedeem({
          adminPeerAddr:    inv.adminPeerAddr,
          groupId:     inv.groupId,
          code:        inv.code,
          // Over the relay the invite names — the one the dial above put this device on (2026-09-08).
          ...(typeof inv.relayUrl === 'string' && inv.relayUrl ? { relayUrl: inv.relayUrl } : {}),
          // a pod-backed circle: the sender adds this device's pod WebID for the admin's read grant
          ...(inv.podBacked === true ? { podBacked: true } : {}),
          // where the admin is on NKN: a persona may ask there to join a circle its pod will reach it through
          ...(typeof inv.adminNknAddr === 'string' && inv.adminNknAddr ? { nknAddr: inv.adminNknAddr } : {}),
          shareCard:   !!state.shareAddress,
          peerDisplay: state.handle,
          ...personaArg,
          ...circleAddressArg,
          ...rulesArg,   // the remote path carries the SAME acceptance (task #80) — the admin forwards it onto the join it signs
        });
      } catch (err) {
        // no route that carries this self's own address: not the admin's absence, and the joiner can fix it
        if (err?.reason === 'no-own-route') throw err;
        throw adminUnreachableError();     // could not even reach them — the clearest offline signal
      }
      if (peerReply?.error === 'handle-taken') throw handleTakenError();
      if (!peerReply) throw adminUnreachableError();   // reached out, heard nothing
      if (peerReply.error) {
        // A real REJECTION from a live admin device — not "offline". Its code is read through the closed set (the
        // wire is not trusted to stay inside it) and said in words below.
        const code = inviteRefusalOf(peerReply.error);
        const e = new Error(code);
        e.reason = code;
        throw e;
      }
      await callSkill('pinboard', 'recordRemoteRedemption', {
        groupId:     inv.groupId,
        code:        inv.code,
        codeId:      peerReply.codeId ?? null,
        expiresAt:   peerReply.validUntil ?? null,
        confirmedBy: inv.adminPeerAddr,
        // The ADMIN's own per-circle address for this circle, riding back on the redeem response
        // (2026-07-30). Forwarded raw WITH its proof: the substrate verifies it (`verifyCircleLink`) and
        // records it only if the proof holds, exactly as the admin does with ours on the way in. Without
        // this the joiner knows the admin only as `confirmedBy` — a global signing key — and a send to
        // them is refused whenever the per-user address-fallback setting is off.
        // …only from the admin's OWN reply: the proof is checked against the invite's admin as its member, and a reply
        // is matched by its request id alone, so a reply someone else sent does not get to place an address on the
        // admin's row (the join itself goes on; the admin's address then arrives by their announce)
        ...(peerReply.repliedBy === inv.adminPeerAddr && peerReply.circleAddress ? { confirmedByCircleAddress: peerReply.circleAddress } : {}),
        ...(peerReply.repliedBy === inv.adminPeerAddr && peerReply.circleAddressProof ? { confirmedByCircleAddressProof: peerReply.circleAddressProof } : {}),
        ...(typeof peerReply.confirmedByDisplay === 'string' && peerReply.confirmedByDisplay ? { confirmedByDisplay: peerReply.confirmedByDisplay } : {}),
        // the admin's signed join for this redeem — ingested on this side's own membership rail, which judges it
        ...(peerReply.joinStatement?.body && peerReply.joinStatement?.sig ? { joinStatement: peerReply.joinStatement } : {}),
        // The joiner's OWN per-circle address + proof (batch 5) — the same pair just presented to the
        // admin, so the LOCAL mirror row is complete at redeem too (the substrate re-verifies the
        // proof; an unproven address is dropped there, never recorded).
        ...circleAddressArg,
        ...(state.handle ? { peerDisplay: state.handle } : {}),
        ...(inv.rules && typeof inv.rules === 'object' ? { rules: inv.rules } : {}),
        ...(typeof inv.name === 'string' && inv.name.trim() ? { name: inv.name.trim() } : {}),
      });
      return {
        ok:      true,
        message: `✓ Joined circle "${inv.groupId}" as ${state.handle} (confirmed by admin over peer-bridge).`,
        groupId: inv.groupId,
        handle:  state.handle,
      };
    }
    if (redeem?.ok === false || redeem?.error) {
      // a refusal of the closed set keeps its code, so it is said in words like the inviter's own
      const err = new Error(redeem.error ?? "Couldn't redeem code.");
      if (INVITE_REFUSALS.includes(redeem.error)) err.reason = redeem.error;
      throw err;
    }
    return {
      ok:      true,
      message: `✓ Joined circle "${inv.groupId}" as ${state.handle}.`,
      groupId: inv.groupId,
      handle:  state.handle,
    };
  }

  // Not a membership code. REFUSE BY NAME rather than falling off the end: a bare `return`
  // here would hand the caller `undefined`, and every caller reads a missing result as "nothing
  // went wrong", which is how an unjoined circle would report itself as joined.
  throw new Error(
    `This invite is not a membership code (kind: ${inv?.kind ?? 'none'}) — ask for a new invite link.`,
  );
}

/**
 * Which line the wizard shows while a join is in flight. Two stages, because they are two different
 * waits: `redeeming` is the join itself, `connecting` is the reachability work that follows a join
 * that has ALREADY succeeded (registering this device's per-circle address, binding the roster's).
 * The second is the long one and used to be invisible — see `finalSubmit`.
 *
 * @param {object} state  the join wizard state
 * @returns {string} a locale key
 */
export function joinSubmitLabelKey(state) {
  return state?.submitStage === 'connecting'
    ? 'circle.join.wizard.submitting_connecting'
    : 'circle.join.wizard.submitting';
}
