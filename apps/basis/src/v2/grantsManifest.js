/**
 * grantsManifest — the DECLARED contract for the grants lane's log entries.
 *
 * Same shape and role as `membershipManifest`: a cross-cutting plumbing manifest declaring which
 * signed statement kinds the grants lane of the device log carries. The rail refuses anything else
 * at both ends (append + verify-on-ingest). The acts themselves are the connection grant/revoke
 * writers (`surfaceGrants.js` — pairing a view, unpairing it): a connection is a property of the
 * PERSON, so these statements travel between the owner's own devices, and the active-grant set on
 * any device is a fold of this lane.
 */

/** The device-log lane grant statements ride (system lane; RECORD retention — a revoke that
 *  compacted away would silently re-admit the view it unpaired, the same never-drop argument as
 *  membership). */
export const GRANTS_LANE = 'grants';

/**
 * The scope key the lane's statements carry where a circle rail carries a circleId. Grants are
 * PERSONAL — the "circle" is the owner's own device set — so every statement on the lane shares
 * this one constant scope.
 */
export const OWN_DEVICES_SCOPE = 'own-devices';

/**
 * Is this "circle" id the person's OWN place (their own lane: `own-devices`, or a persona's `own-devices:<persona>`)?
 * Not a circle: no circle's switches govern it, and no device declines it.
 * @param {unknown} circleId
 */
export function isOwnPlaceId(circleId) {
  return circleId === OWN_DEVICES_SCOPE || String(circleId ?? '').startsWith(`${OWN_DEVICES_SCOPE}:`);
}

export const grantsManifest = Object.freeze({
  app: 'grants',
  hosts: [],
  itemTypes: [],
  nouns: {},
  // every op is `surfaces.internal`: what a lane's record holds, never an act a person asks for (no surface ranks it)
  operations: [
    { id: 'grants.grant', surfaces: { internal: true }, description: 'The owner pairs a view: a standing connection grant (metadata + the minted token ids — the token blobs go to the view, never the lane).', writes: { scope: 'person', what: 'control' }, appends: [{ lane: GRANTS_LANE, kind: 'grant' }] },
    { id: 'grants.revoke', surfaces: { internal: true }, description: 'The owner unpairs a view (deny-wins: a revoke defeats any grant that did not causally see it, on every device).',                          writes: { scope: 'person', what: 'control' }, appends: [{ lane: GRANTS_LANE, kind: 'grant-revoke' }] },
    { id: 'grants.revoke-tokens', surfaces: { internal: true }, description: 'The owner cancels named tokens by id, whatever minted them (a task grant today; any issuer-side source tomorrow) — deny-wins at every device\'s door once the statement lands.', writes: { scope: 'person', what: 'control' }, appends: [{ lane: GRANTS_LANE, kind: 'token-revoke' }] },
  ],
});

export default grantsManifest;
