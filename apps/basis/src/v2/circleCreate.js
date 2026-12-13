/**
 * basis v2 — one-shot circle create (shared web + mobile).
 *
 * "+ new circle" wants a circle now, not a 5-step wizard. This reuses the EXISTING create path: it
 * fills the create wizard's `initialState` defaults, sets the name and an id, and runs the wizard's own
 * `finalSubmit` (which dispatches `createGroupV2`). So a quick-create sends exactly the payload the
 * wizard would with default choices.
 *
 * `callSkill` here is the host's RAW 3-arg form `(appOrigin, opId, args)` — `finalSubmit` calls
 * `callSkill('pinboard', 'createGroupV2', …)` itself.
 *
 * ── THE ID IS DERIVED FROM THE FOUNDER, NOT FROM THE NAME ────────────────────────────────────────────
 * It used to be `slugify(name)`. Two people who both call their circle "Proeftuin" — or "buurt", or
 * "thuis" — therefore both held `proeftuin`, and a device that learned of both MERGED them: one circle,
 * two unrelated groups of people, one roster. Frits and I walked into this twenty minutes into the first
 * session with a person on the real UI (2026-08-27), and it is a security shape rather than untidiness:
 * membership is meant to have exactly one door, and a name-derived id adds a second — pick the right
 * WORD and you are in someone's circle. Names are public and often obvious, so it is not a narrow one.
 *
 * `deriveCircleId` (in core, beside the per-circle address derivations) makes the class unrepresentable
 * instead of detectable: two founders collide only by finding two inputs with one SHA-256 digest.
 *
 * The name is not lost — it stays what people read, and the id becomes what machines match. The UI
 * already prefers the name and treats the id as a fallback, which is why this is cheap.
 */
import { initialState, finalSubmit, chooseKind } from '../core/wizards/createGroupState.js';

/**
 * @param {object} a
 * @param {Function} a.callSkill        the host's raw `(appOrigin, opId, args)`
 * @param {string} a.name               what people will read
 * @param {string} [a.id]               pin a STABLE id — for a SYSTEM circle only (the help circle),
 *   where every device must independently arrive at the same one. A person's circle never pins.
 * @param {string} [a.personaId]        the persona that founds it (the default without one): the id is minted for it
 * @param {string} [a.idPrefix]         `pair-` for a pair circle (the minted id carries it)
 * @param {string} [a.kind]            the circle's kind (the wizard asks it; a quick create names it): a household unless said
 * @returns {Promise<object>} `{ groupId, code, expiresAt, … }`
 */
export async function quickCreateCircle({ callSkill, name, id, personaId = null, idPrefix = '', relayUrl = null, rulesExtra = null, inviteMaxRedemptions = null, kind = 'household' } = {}) {
  const clean = String(name ?? '').trim();
  if (!clean) throw new Error('circle name required');
  // the kind, named: a new circle has none until someone picks one, and a quick create keeps the household it always
  // made (its invite ceiling, its rules) unless the caller says otherwise
  const state = chooseKind(initialState(), kind, null);
  state.name = clean;
  // A caller may pin fields the wizard never asks (the pair roster: `rules.pair`, no apps, one place on its invite).
  if (rulesExtra && typeof rulesExtra === 'object') state.rulesExtra = rulesExtra;
  if (Number.isInteger(inviteMaxRedemptions) && inviteMaxRedemptions >= 1) state.inviteMaxRedemptions = inviteMaxRedemptions;

  // a system circle pinned on purpose keeps its id; every other id is minted by the create, from the facts of its creation
  if (typeof id === 'string' && id.trim()) state.groupId = id.trim();
  if (typeof personaId === 'string' && personaId) state.persona = personaId;
  if (typeof idPrefix === 'string' && idPrefix) state.idPrefix = idPrefix;
  if (typeof relayUrl === 'string' && relayUrl) state.relayUrl = relayUrl;   // the persona dials it when bound

  const { result, state: after } = await finalSubmit({ state, callSkill });
  if (after.submitError) throw new Error(after.submitError);
  return result;
}
