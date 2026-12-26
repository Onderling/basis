/**
 * connectionCircleHold — a connection is held to the circles ticked for it, at the person's own A2A door.
 *
 * The pairing form shows the person's circles to tick beside the acts (`connectionSectionChoices`); the ticked circles
 * are in the signed grant statement on the grants lane (`reads.circles`). Before this, they only chose what the view's
 * mirror lane carries: the act tokens named no circle, so a program allowed to "list the open items" for Family could
 * name the work circle in its call and be answered. The door now reads the circles from the grant the call's token
 * belongs to (the ACTIVE lane entry, so a grant made before this check is held too) and:
 *   - a call naming a ticked circle as `circleId` goes on;
 *   - a call naming another circle, or none (the op would take a circle of its own choosing: the one open on the
 *     device, the tasks app's first circle, or the person's own agenda), is refused before the op runs,
 *     `circle-not-held`. The circle must be named as `circleId`, the name every connection act reads: the tasks and
 *     calendar ops do not read `groupId`, so a call naming a held circle only as `groupId` would pass here and run
 *     elsewhere; a `groupId` sent beside it must name the same circle;
 *   - an act on the person's own things or this device (`writes.scope` person · device · own; a read's
 *     `reads.scope` person · device) needs no circle;
 *   - a read that ranges over several circles (`reads.scope: 'circles'`, and a read that declares no scope) is refused,
 *     `across-circles`, unless every circle is ticked: it is never filtered to the ticked ones afterwards;
 *   - all circles is a tick of its own (`'*'`), made on purpose: it holds nothing;
 *   - NO circle ticked (acting only, or only this device) reaches no circle: only the acts on the person's own things
 *     and this device. The form must not promise less than the door does.
 * A call whose token belongs to no grant on the person's lanes (no token: an in-process call) is not a connection's.
 * No filtering of answers: an act is refused or runs whole.
 */
import { verbKind } from '@onderling/app-manifest';
import { refuse } from './refusal.js';

/** Scopes an act's writes may have that are no circle's: the person's own, this device's. */
const NOT_A_CIRCLES = new Set(['person', 'device', 'own']);

/**
 * The circles a grant holds its acts to: the ticked ones (none ticked = none), or null for all circles or no grant.
 * @param {{reads?: {circles?: string[]|'*'}|null}|null} entry  the active lane entry of the call's token
 * @returns {string[]|null}
 */
export function heldCirclesOf(entry) {
  if (!entry) return null;
  const circles = entry.reads?.circles;
  if (circles === '*') return null;
  return Array.isArray(circles) ? circles : [];
}

/**
 * What an op ranges over, for the hold: `circle`, `circles` or `own` (the person's own things, this device). A read
 * says it in `reads.scope` (none declared = `circles`, fail closed); a write in `writes.scope` (none = `circle`).
 * @param {object} manifest  the op's manifest (its `domainVerbs`)
 * @param {object} op        the op row
 * @returns {'circle'|'circles'|'own'}
 */
export function opReach(manifest, op) {
  if (op?.writes === undefined && verbKind(manifest, op?.verb) === 'read') {
    const scope = op?.reads?.scope;
    return scope === 'person' || scope === 'device' ? 'own' : scope === 'circle' ? 'circle' : 'circles';
  }
  return NOT_A_CIRCLES.has(op?.writes?.scope) ? 'own' : 'circle';
}

/**
 * Should a connection's call be refused for its circle? null = go on; else the refusal `{layer, code}`.
 * @param {object} a
 * @param {object|null} a.entry  the active lane entry of the call's token (`activeEntryOf`)
 * @param {object} a.manifest    the op's manifest
 * @param {object} a.op          the manifest op declaration
 * @param {object} [a.args]      the call's arguments
 * @returns {{layer: string, code: string}|null}
 */
export function connectionCircleRefusal({ entry, manifest = null, op, args = {} }) {
  const held = heldCirclesOf(entry);
  if (!held) return null;
  const reach = opReach(manifest, op);
  if (reach === 'own') return null;
  if (reach === 'circles') return refuse('grant', 'across-circles');
  const circleId = typeof args?.circleId === 'string' && args.circleId ? args.circleId : null;
  const sameGroup = args?.groupId === undefined || args.groupId === circleId;
  return circleId && sameGroup && held.includes(circleId) ? null : refuse('grant', 'circle-not-held');
}

/**
 * The token a call carries on its envelope (as the kernel hands it to a skill), parsed when it travels as JSON.
 * @param {object} hctx  the handler context
 * @returns {object|null}
 */
export function callTokenOf(hctx) {
  const t = hctx?.envelope?.payload?._token ?? null;
  if (typeof t !== 'string') return t && typeof t === 'object' ? t : null;
  try { return JSON.parse(t); } catch { return null; }
}
