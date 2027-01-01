/**
 * itemsManifest — the DECLARED contract for the items lane's log entries.
 *
 * Third sibling of `governanceManifest` / `membershipManifest`: a cross-cutting plumbing manifest declaring
 * which signed statement kinds the items lane of the device log carries. The rail refuses anything else at
 * both ends (append + verify-on-ingest).
 *
 * Unlike governance/membership — where each statement is a distinct ACT the fold interprets — a task
 * statement carries the writer's FULL ITEM SNAPSHOT: the store row as the writer's lifecycle op left it
 * (claim cluster, claimSeq, confirmation signature and all). Receivers never replay verbs; they causally
 * merge the snapshot into their own materialised head, so the merge semantics stay exactly the store's
 * (`causalMerge`: content LWW on the Lamport clock + the claim fold). Two kinds suffice: a write is a
 * snapshot, a hard-delete is a remove.
 *
 * The lane is TYPE-GENERAL by the same token: the snapshot carries the item's own `type`, and whatever the
 * circle's store holds rides it — there is no list of types at the valve or at catch-up (the store's
 * registry is the only gate on what may be written). The kinds don't change per type — a shopping row is
 * just a snapshot the causal merge judges.
 */

/** The device-log lane item statements ride. The lane name doubles as the log-entry type, which the shared
 *  entry-kind table already classes as 14-day retention — the entries age out; the STORE ROW is the durable
 *  head, and catch-up serves both. */
// The device-log kind the items lane's SIGNED STATEMENTS ride (a snapshot of a store head, a removal). It is
// deliberately not `'task'`: that name is the kinds table's HUMAN-facing task kind — the line a conversation
// may show — and a lane statement is not a line, it is the carrier of one. When the two shared a name, the
// conversation projection painted every statement as an empty bubble (walked 2026-09-14).
export const ITEMS_LANE = 'items';

export const itemsManifest = Object.freeze({
  app: 'items-lane',
  hosts: [],
  itemTypes: [],
  nouns: {},
  // every op is `surfaces.internal`: what a lane's record holds, never an act a person asks for (no surface ranks it)
  operations: [
    {
      id: 'items.snapshot',
      surfaces: { internal: true },
      description: 'Any task write (add / claim / reassign / complete / update) fans the writer\'s full item snapshot; receivers causally merge it into their head.',
      writes: { scope: 'circle', what: 'content' },
      // any member adds a row; who may change one is its type's rule (`changedBy`): its maker and any admin, or every member.
      // The marks on this lane say the rule, not every case the lane takes today: a row whose maker is not known, a
      // served catch-up head and a row claimed before its add are named in docs/conventions/enforceability.md.
      acceptedFrom: ['member', 'maker', 'admin'],
      appends: [{ lane: ITEMS_LANE, kind: 'snapshot' }],
    },
    {
      id: 'items.remove',
      surfaces: { internal: true },
      description: 'A task hard-delete; receivers delete their head row by id.',
      writes: { scope: 'circle', what: 'content' },
      acceptedFrom: ['maker', 'admin'],   // or every member, where the row's type says so (`changedBy: 'circle'`)
      appends: [{ lane: ITEMS_LANE, kind: 'remove' }],
    },
  ],
});

export default itemsManifest;
