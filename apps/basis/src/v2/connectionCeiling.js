/**
 * THE HEAVIEST ACT A CONNECTION MAY DO (docs/decisions.md 2026-12-26). A connection acts without its person at hand, and there
 * is no yes per act yet. So an act above this weight (`opWeight`: a circle's settings, an invite, keys), or one that says
 * no weight, is not a connection's: the form does not offer it (`connectionOpChoices`) and the person's own device refuses
 * it before a token is read (`never`, renderA2A), so a grant made before does not reach it either. One answer for both,
 * from the weight, never from a list of names.
 */
import { opWeight } from '@onderling/app-manifest';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

export const CONNECTION_MAX_WEIGHT = param({ key: 'connections.maxWeight', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });

/** Is this act too heavy for any connection? */
export function tooHeavyForConnection(manifest, op) {
  const w = opWeight(manifest, op);
  return !(typeof w === 'number' && w <= CONNECTION_MAX_WEIGHT);
}

/** The ids (`app.op`) of the acts in these manifests no connection may do. */
export function heavyConnectionOps(manifests = []) {
  return manifests.flatMap((m) => (m?.operations ?? []).filter((o) => o?.id && tooHeavyForConnection(m, o)).map((o) => `${m.appId ?? m.app}.${o.id}`));
}
