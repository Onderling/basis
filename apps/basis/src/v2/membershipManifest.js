/**
 * membershipManifest — the DECLARED contract for the membership lane's log entries.
 *
 * Same shape and role as `governanceManifest`: a cross-cutting plumbing manifest declaring which signed
 * statement kinds the membership lane of the device log carries. The rail refuses anything else at both
 * ends (append + verify-on-ingest). The acts themselves are the membership writers in `@onderling/circles`
 * (redeem → join, leaveGroup → leave, removeMember → evict); role changes ride the same lane when the
 * dynamic-authority slice lands.
 */

/** The device-log lane membership statements ride (system lane; EXEMPT from compaction — the roster must
 *  stay rebuildable from the log, so a membership statement never folds away). */
export const MEMBERSHIP_LANE = 'membership';

export const membershipManifest = Object.freeze({
  app: 'membership',
  hosts: [],
  itemTypes: [],
  nouns: {},
  // every op is `surfaces.internal`: what a lane's record holds, never an act a person asks for (no surface ranks it)
  operations: [
    { id: 'membership.create', surfaces: { internal: true }, description: "The circle's creation — the creator's self-signed first statement, and the root of its authority. Folds as founder only where the trail corroborates it (or where there is no trail yet, which is what a brand-new circle is).", writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['founder'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'create' }] },
    // `self` here is the JOINER, not yet a member: its own join stands on the redemption row it names
    { id: 'membership.join', surfaces: { internal: true }, description: 'A member joins (self-authored with redemption proof, or admin-authored).', writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['self', 'admin'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'join' }] },
    { id: 'membership.leave', surfaces: { internal: true }, description: 'A member leaves (self-authored only — the fold enforces author == subject).', writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['self'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'leave' }] },
    { id: 'membership.evict', surfaces: { internal: true }, description: 'An admin removes a member (authority checked at the fold, deny-wins).',       writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['admin'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'evict' }] },
    // a role statement is taken from an admin only, their own step-down included (the fold's `canAct`): never `self`
    { id: 'membership.role', surfaces: { internal: true }, description: 'A role change (promote/demote — folds via the causal authority rules).',      writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['admin'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'role' }] },
    // A member's OWN address, said on the lane (decision 2026-10-25): self-subject, the address and its link proof, and
    // whether it is now the primary. The fold admits it only on a verified proof. A re-key says the address it moves to
    // here before retiring the old one, so a member that missed the live announce learns it from catch-up.
    { id: 'membership.address', surfaces: { internal: true }, description: "A member states one of their OWN circle addresses with its link proof (self-subject; admitted only when the proof verifies; `primary` moves the primary; the person key's word for it may ride along).", writes: { scope: 'circle', what: 'keys' }, acceptedFrom: ['self'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'address' }] },
    // Device revocation (the eviction machinery pointed INWARD): the member stays; ONE of their own
    // addresses is retired. Self-subject at the fold — the statement acts only on the author's own
    // row — and deny-wins: a revoked address never re-enters the set, whatever announces later.
    { id: 'membership.addressRevoke', surfaces: { internal: true }, description: "A member revokes one of their OWN device addresses (self-subject; deny-wins — the revoked address never re-enters the row's set).", writes: { scope: 'circle', what: 'keys' }, acceptedFrom: ['self'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'address-revoke' }] },
    // Re-acceptance after a rules change: a member signs that they stand on the circle's CURRENT rules
    // version. Self-subject at the fold (nobody accepts on another's behalf); an older acceptance is
    // stale-but-valid, so this statement is always the member's own act, never an obligation the fold
    // enforces — rule churn must not become invisible exclusion.
    // The person's CURRENT signing key (the rotating person key — never the static profile key). A ceremony
    // announces version n+1 to every circle the person is in; the statement binds by root reveal, and the
    // reveal covers the key, so a device that holds the current key can neither rotate nor substitute one.
    // Self-subject at the fold: the highest version is current (core personKeyFold.js).
    { id: 'membership.personKey', surfaces: { internal: true }, description: "A member announces their CURRENT person key (version n+1) — a ceremony statement: binds by root reveal covering the key; self-subject; the highest version is current.", writes: { scope: 'circle', what: 'keys' }, acceptedFrom: ['self'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'person-key' }] },
    { id: 'membership.rulesAccept', surfaces: { internal: true }, description: "A member re-accepts the circle's current rules version (self-subject; supersedes the version on their signed join).", writes: { scope: 'circle', what: 'control' }, acceptedFrom: ['self'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'rules-accept' }] },
    // What a member says about THEMSELVES (2026-09-21): handle · displayName · avatarRef (by reference) — one generalized
    // self-subject kind, fields never new kinds; the handle unique in the circle at the fold; one statement per circle,
    // pair circles included, which is how a contact learns a name. Retires the persona-props side wire.
    { id: 'membership.props', surfaces: { internal: true }, description: "A member changes the self-described fields of their own row — handle, display name, avatar (by reference). Self-subject; the fold refuses a handle another current member holds (deny-wins) and any admin-owned field.", writes: { scope: 'circle', what: 'preference' }, acceptedFrom: ['self'], appends: [{ lane: MEMBERSHIP_LANE, kind: 'member-props' }] },
  ],
});

export default membershipManifest;
