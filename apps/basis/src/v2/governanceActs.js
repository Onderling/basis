/**
 * A PERSON'S GOVERNANCE ACTS, EACH TOLD TO THE ACT STRIP IN ITS OWN WORDS. Proposing, voting, deciding, an admin's
 * override, and filing, setting aside or handling a report are taps that do not pass the waist as an op of their own:
 * the circle's governance handle signs a statement and fans it. The fan (pinboard `broadcastCircleGovernance` /
 * `broadcastCircleReport`) is CARRYING, never the person's act (`surfaces.actState: 'none'`, as the key fan): before
 * that, it painted its generic "Done." over the act, and a settings proposal closed its screen without saying a vote
 * was opened (the phone walk).
 *
 * `trackGovernanceActs` wraps the handle the shells bind (`bindCircleGovernance({ actState })`), so web and mobile tell
 * the strip the same acts by construction; `governanceActFact` is the words, read by `replyLine` (family `governance`).
 * Every act the handle offers has an id here: a new one without words is red (governanceActs.test.js).
 */
import { policyChangeLines } from './policyChangeWords.js';

/** The act ids the strip is told, one per act the handle offers (`handle path` → id). */
export const GOVERNANCE_ACTS = Object.freeze({
  propose: 'circle-governance-propose',
  vote: 'circle-governance-vote',
  override: 'circle-governance-override',
  tally: 'circle-governance-tally',
  'reports.file': 'circle-report-file',
  'reports.dismiss': 'circle-report-dismiss',
  'reports.act': 'circle-report-act',
});

/** The handle's methods that are NOT a person's act (reads, and what a sibling's forwarded act runs). */
export const GOVERNANCE_NOT_ACTS = Object.freeze(['view', 'settle', 'getContext', 'refusedChanges', 'appendGovernanceEvent', 'appendReportEvent', 'reports.list', 'reports.reaches']);

/** The words for a report nobody else can read (the circle's only admin is the member reported); the shells say it before the reason is asked. */
export const REPORT_NO_READER_KEY = 'circle.governance.act.report_no_reader';

const STATUSES = new Set(['approved', 'pending', 'rejected']);
const idToPath = Object.fromEntries(Object.entries(GOVERNANCE_ACTS).map(([path, id]) => [id, path]));

/**
 * The handle, with each person's act told to the strip (`actState.track`); reads and the rest pass unchanged. No
 * `actState` (the box's forwarding point): the handle as it is.
 * @param {object} handle  what `bindCircleGovernance` composes
 * @param {{track: Function}|null} actState
 */
export function trackGovernanceActs(handle, actState) {
  if (!handle || typeof actState?.track !== 'function') return handle;
  const wrap = (fn, opId) => (typeof fn === 'function'
    ? (args = {}, ...rest) => actState.track({ appOrigin: 'basis', opId, args }, Promise.resolve().then(() => fn(args, ...rest)))
    : fn);
  const out = { ...handle };
  const reports = handle.reports ? { ...handle.reports } : handle.reports;
  for (const [path, opId] of Object.entries(GOVERNANCE_ACTS)) {
    const [head, tail] = path.split('.');
    if (tail) { if (reports) reports[tail] = wrap(handle.reports?.[tail], opId); } else out[head] = wrap(handle[head], opId);
  }
  if (reports) out.reports = reports;
  return out;
}

/**
 * What a governance act's answer says, without its words yet (the `replyLine` fact shape), or null (not one of these).
 * A settings proposal still open names what it changes; the other acts say where the decision stands.
 * @param {string} opId @param {object} result @param {object} [args]
 */
export function governanceActFact(opId, result, args = {}) {
  const path = idToPath[opId];
  if (!path || !result || typeof result !== 'object') return null;
  const status = STATUSES.has(result.status) ? result.status : null;
  if (path === 'propose') {
    if (args?.action === 'changePolicy' && status === 'pending' && args.subject && typeof args.subject === 'object') {
      return { family: 'governance', key: 'circle.settings.proposal_sent', changes: policyChangeLines(args.subject) };
    }
    return { family: 'governance', key: `circle.governance.act.propose_${status ?? 'pending'}` };
  }
  if (path === 'vote' || path === 'tally') return { family: 'governance', key: `circle.governance.act.${path}_${status ?? 'pending'}` };
  if (path === 'override') return { family: 'governance', key: 'circle.governance.act.override' };
  // a report that only the member it is about could read is not sent (reportLane's `reportHasReader`): say so
  if (path === 'reports.file' && result.ok === false && result.reason === 'no-reader') return { family: 'governance', key: REPORT_NO_READER_KEY };
  return { family: 'governance', key: `circle.governance.act.${path.replace('reports.', 'report_')}` };
}

/** Every locale key `governanceActFact` can answer, for the words test. */
export const GOVERNANCE_ACT_KEYS = Object.freeze([
  'circle.settings.proposal_sent',
  ...['propose', 'vote', 'tally'].flatMap((k) => [...STATUSES].map((s) => `circle.governance.act.${k}_${s}`)),
  'circle.governance.act.override',
  'circle.governance.act.report_file', 'circle.governance.act.report_dismiss', 'circle.governance.act.report_act',
  REPORT_NO_READER_KEY,
]);
