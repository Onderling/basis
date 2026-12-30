/**
 * HOW HEAVY AN ACT A CONNECTION MAY DO, AND WHEN IT ASKS THE PERSON FIRST (the op weight, `opWeight`: 1 read · 2 own content
 * · 3 circle content · 4 own control · 5 circle control · 6 keys). A connection acts without its person at hand:
 * - **never:** keys (weight 6) and an act that says no weight. The form does not offer it (`connectionOpChoices`) and the
 *   person's own device refuses it before a token is read (`never`, renderA2A), so a grant made before does not reach it.
 * - **its ceiling:** the weight up to which its acts run without asking, picked by the person when they connect the
 *   program (reading only, their own things, circle content), at most `connections.maxWeight`. It is part of the signed
 *   grant on the grants lane, so every own device judges it the same.
 * - **above the ceiling, up to circle control:** the act asks the person first. Until that yes exists, the door refuses
 *   it as `needs-yes`.
 * One answer for the form and the door, from the weight, never from a list of names.
 */
import { opWeight } from '@onderling/app-manifest';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The highest ceiling a person may pick, and the ceiling of a grant that names none. */
export const CONNECTION_MAX_WEIGHT = param({ key: 'connections.maxWeight', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });
/** The heaviest act a connection may do at all, after a yes: circle control. Keys are never a program's. */
export const CONNECTION_YES_LIMIT = 5;

/** Is this act too heavy for any connection, with or without a yes? */
export function tooHeavyForConnection(manifest, op) {
  const w = opWeight(manifest, op);
  return !(typeof w === 'number' && w <= CONNECTION_YES_LIMIT);
}

/** The ids (`app.op`) of the acts in these manifests no connection may do. */
export function heavyConnectionOps(manifests = []) {
  return manifests.flatMap((m) => (m?.operations ?? []).filter((o) => o?.id && tooHeavyForConnection(m, o)).map((o) => `${m.appId ?? m.app}.${o.id}`));
}

/** The ceilings a person can pick on the form, lightest first. */
export function connectionCeilingChoices() {
  return Array.from({ length: CONNECTION_MAX_WEIGHT }, (_, i) => i + 1);
}

/**
 * A grant's ceiling: the one it names, when a person could have picked it; else the highest a person may pick.
 * @param {{ceiling?: number}|null} entry  a grant entry (`activeEntryOf`, `list`) or the grant's args
 * @returns {number}
 */
export function ceilingOf(entry) {
  const c = entry?.ceiling;
  return Number.isInteger(c) && c >= 1 && c <= CONNECTION_MAX_WEIGHT ? c : CONNECTION_MAX_WEIGHT;
}

/**
 * Should a connection's call wait for its person's yes? null = it runs; else the refusal `{layer, code}`.
 * @param {object} a
 * @param {object|null} a.entry   the active grant entry of the call's token
 * @param {object} a.manifest     the op's manifest
 * @param {object} a.op           the manifest op declaration
 * @returns {{layer: string, code: string}|null}
 */
export function connectionCeilingRefusal({ entry, manifest, op }) {
  const w = opWeight(manifest, op);
  if (typeof w !== 'number') return { layer: 'grant', code: 'too-heavy' };
  return w > ceilingOf(entry) ? { layer: 'grant', code: 'needs-yes' } : null;
}
