/**
 * governanceManifest — the DECLARED contract for circle governance's log entries.
 *
 * Cross-cutting plumbing manifest, same shape and role as `paramsManifest`: no item types, no nouns — it
 * exists so what governance APPENDS to the device log is DECLARED rather than implied by code. Each op row
 * names the signed statement kind it appends (`appends: [{ lane, kind }]`); the composition derives the
 * rail's allowed-kind set from this table (`entryKindRegistryFromManifests`), and the rail refuses anything
 * else at BOTH ends — a misconfigured caller fails loudly at its own append, a malicious peer's invented
 * kind is refused at ingest. A third-party add-on wanting its own lane declares the same way.
 *
 * The op ids are the DECLARATION's names for the three governance acts; today the acts are reached through
 * the shared governance handle (`bindCircleGovernance`), not the waist — routing them through `callSkill`
 * is the flow layer's later step, and nothing here blocks it.
 */

/** The device-log lane governance statements ride (the EventLog kind — system lane, audit retention). */
export const GOVERNANCE_LANE = 'governance';

export const governanceManifest = Object.freeze({
  app: 'governance',
  hosts: [],
  itemTypes: [],
  nouns: {},
  // every op is `surfaces.internal`: what a lane's record holds, never an act a person asks for (no surface ranks it)
  operations: [
    { id: 'governance.propose', surfaces: { internal: true }, description: 'Open a proposal (a governed action + subject) on the circle log.', writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['member'], appends: [{ lane: GOVERNANCE_LANE, kind: 'propose' }] },
    { id: 'governance.vote', surfaces: { internal: true }, description: 'Cast a yes/no vote on an open proposal.',                          writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['member'], appends: [{ lane: GOVERNANCE_LANE, kind: 'vote' }] },
    // a close is taken from an admin (it enacts or rejects) or from the proposal's own proposer (`self`: a withdrawal)
    { id: 'governance.resolve', surfaces: { internal: true }, description: 'Record a proposal\'s close (enacted, rejected, or cancelled).',    writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['self', 'admin'], appends: [{ lane: GOVERNANCE_LANE, kind: 'resolve' }] },
    // The rules-doc UPDATE rides the same lane (pod-free): the statement carries the new document +
    // its monotonic version; receivers verify the author's ADMIN role before applying (the fold's
    // propose/vote/resolve machinery ignores this kind — it is a carried fact, not a decision).
    // The circle POLICY rides it the same way (2026-09-26): the whole policy + a monotonic version; receivers verify
    // the author's ADMIN role and fold (highest version; deny-wins between two admins at one version). A joiner and
    // a following device catch it up like the roster — it replaced the settings-save broadcast, which never did.
    { id: 'governance.policyUpdate', surfaces: { internal: true }, description: 'An admin states the circle\'s policy (the whole policy + version travel to every member and are caught up by joiners; receiver-verified admin authority).', writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['admin'], appends: [{ lane: GOVERNANCE_LANE, kind: 'policy-update' }] },
    { id: 'governance.rulesUpdate', surfaces: { internal: true }, description: 'An admin replaces the circle\'s rules document (the new doc + version travel to every member peer-to-peer; receiver-verified admin authority).', writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['admin'], appends: [{ lane: GOVERNANCE_LANE, kind: 'rules-update' }] },
    // A REPORT and its resolution ride it too (2026-10-25), signed — but they are not the circle's: they reach only the
    // circle's admins and the person who filed, in the fan and in the catch-up serve alike (`reportLane.js`), and a
    // resolution lands only from an admin. The governance fold ignores both kinds.
    { id: 'governance.reportFile', surfaces: { internal: true }, description: 'File a report (a post, a message or a member, with a reason) for the circle\'s admins.', writes: { scope: 'circle', what: 'content' }, acceptedFrom: ['member'], appends: [{ lane: GOVERNANCE_LANE, kind: 'report-file' }] },
    { id: 'governance.reportResolve', surfaces: { internal: true }, description: 'An admin closes a report (dismissed or actioned).', writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['admin'], appends: [{ lane: GOVERNANCE_LANE, kind: 'report-resolve' }] },
  ],
});

export default governanceManifest;
