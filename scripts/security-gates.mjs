/**
 * THE SECURITY GATES, each with the journey that must go red when the gate is taken out.
 *
 * Read by `prove-gates.mjs` (the nightly run that takes each gate out in turn) and by `lint-security-gates.mjs` (in
 * `npm run guards`: each gate's text still stands exactly once in its file).
 *
 * One entry:
 *   id        short, stable, says the gate
 *   promise   what the gate keeps out, as a person would say it
 *   sites     what "out" means: in `file`, the text `find` (exactly once there) becomes `replace`. More than one site
 *             when a gate has more than one branch, or when several checks each refuse the same thing on their own:
 *             then the entry takes them out TOGETHER, and says so in `promise`
 *   journey   the test file that is run with the gate out
 *   mustFail  parts of the full names of tests that must be FAILED in that run; each must match at least one
 *
 * A new gate gets an entry in the PR that adds it, with `node scripts/prove-gates.mjs --only <id> --names` run once:
 * the names it prints are what goes in `mustFail`. A gate whose removal turns nothing red has no test yet: write the
 * journey first. Keep `find` as small as stays unique, so a reworded comment beside it does not move the entry.
 */
const REMOVED_MEMBER = 'apps/basis/test/v2/removedMemberRefusedEverywhere.relay.test.js';
const WITHOUT_AUTHORITY = 'apps/basis/test/v2/memberWithoutAuthorityRefused.relay.test.js';

export const SECURITY_GATES = Object.freeze([
  {
    id: 'sender-check',
    promise: 'what a removed member still sends is refused on every member\'s device before any lane reads it (both branches: refused, and held as not vouched for yet)',
    sites: [
      { file: 'packages/core/src/security/SecurityLayer.js', find: 'if (!verdict.allow && verdict.stale) {', replace: 'if (false) {' },
      { file: 'packages/core/src/security/SecurityLayer.js', find: '    if (!verdict.allow) {\n      this.#refusedUnauthorized += 1;', replace: '    if (false) {\n      this.#refusedUnauthorized += 1;' },
    ],
    journey: REMOVED_MEMBER,
    mustFail: ['circle-chat-statement: what the removed member sends', 'circle-membership-broadcast: what the removed member sends'],
  },
  {
    id: 'lane-ingest-binding',
    promise: 'a removed member\'s statement that an honest member forwards in a catch-up batch is refused by the lane itself (items, key, governance, reports)',
    sites: [
      { file: 'apps/basis/src/v2/circleEntryRail.js', find: '  async function bindingOk(author, ref, circleId, kind = null, payload = null, subject = null, atSeq = null, hash = null) {\n', replace: '  async function bindingOk(author, ref, circleId, kind = null, payload = null, subject = null, atSeq = null, hash = null) {\n    return true;\n' },
    ],
    journey: REMOVED_MEMBER,
    mustFail: ['circle-items-broadcast: the removed member\'s statement in an honest member\'s catch-up batch', 'circle-governance-broadcast: the removed member\'s statement in an honest member\'s catch-up batch'],
  },
  {
    id: 'redemption-admits-once',
    promise: 'a removed member does not come back by repeating their own first join: the invite they redeemed admits once',
    sites: [
      { file: 'packages/core/src/security/rosterFold.js', find: '      if (s.author === s.subject && lastExit[s.subject]\n        && (', replace: '      if (false && s.author === s.subject && lastExit[s.subject]\n        && (' },
    ],
    journey: REMOVED_MEMBER,
    mustFail: ['circle-membership-broadcast: the removed member\'s statement in an honest member\'s catch-up batch'],
  },
  {
    id: 'report-admission',
    promise: 'only an admin closes a report, and a report names its own author',
    sites: [
      { file: 'apps/basis/src/v2/reportLane.js', find: 'export async function reportStatementAdmissible({ kind, ref, circleId, payload }, { callSkill, adminsOf = null }) {\n', replace: 'export async function reportStatementAdmissible({ kind, ref, circleId, payload }, { callSkill, adminsOf = null }) {\n  return true;\n' },
    ],
    journey: WITHOUT_AUTHORITY,
    mustFail: ['governance.reportResolve: a member closes a report'],
  },
  {
    id: 'address-self-subject',
    promise: 'a member cannot state an address for a co-member\'s row, also not one whose link proof names that co-member',
    sites: [
      { file: 'apps/pinboard/src/lib/deriveRoster.js', find: ' && st.author && st.author === st.subject', replace: ' && st.author' },
    ],
    journey: WITHOUT_AUTHORITY,
    mustFail: ['membership.address: a member states an address it minted'],
  },
  {
    id: 'hostile-list-is-whole',
    promise: 'a statement that needs more than membership cannot lose its hostile journey unseen',
    sites: [
      { file: 'apps/basis/test/support/hostileOps.js', find: '    op: \'governance.reportResolve\', lane: \'governance\',', replace: '    op: \'governance.reportResolveGone\', lane: \'governance\',' },
    ],
    journey: 'apps/basis/test/fitness/everyOpThatActsOnOthersHasAHostileJourney.test.js',
    mustFail: ['every statement that needs more than membership is in the hostile list'],
  },
  {
    id: 'proposal-close-authority',
    promise: 'only an admin, or the proposer taking back their own proposal, closes it: a plain member\'s close of a co-member\'s proposal is not folded (it would freeze the vote on every device)',
    sites: [
      { file: 'apps/basis/src/v2/governanceLog.js', find: 'if (!adminNow && !keptOnly && !withdrawal) continue;', replace: 'if (false) continue;' },
    ],
    journey: WITHOUT_AUTHORITY,
    mustFail: ['governance.resolve: a member closes a co-member\'s open proposal'],
  },
  {
    id: 'key-fork-detection',
    promise: 'an admin who signs two different key rotations off one parent is trusted for neither',
    sites: [
      { file: 'apps/basis/src/v2/keyRail.js', find: '    if (n > 1) {\n      const set = forkParentsByAuthor.get(keyOf(b)) ?? new Set();', replace: '    if (false) {\n      const set = forkParentsByAuthor.get(keyOf(b)) ?? new Set();' },
    ],
    journey: 'apps/basis/test/adversaryNode.relay.test.js',
    mustFail: ['two rotations off one parent reach Bea'],
  },
]);
