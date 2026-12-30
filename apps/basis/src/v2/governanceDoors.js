/**
 * THE DOORS OF THE GOVERNED ACTIONS: a person's act goes through the circle's "who decides", whichever screen or
 * chat line it starts from. Each door calls the governance `propose`: where one admin may decide (`any-admin`), that
 * enacts at once and leaves a propose + resolve trail; where the circle decides together, it opens a proposal and
 * the vote reaches whoever the rule names. The raw ops stay as what an APPROVED decision enacts, never a door.
 *
 * One function per governed action, shared by every shell (web and mobile call the same door); what a door answers
 * is an outcome a screen can say in words.
 */
import { DECISION_STATUS } from './governanceDecision.js';
import { HISTORY_LOADING } from './restoreHold.js';
import { normalizeRulesDoc, rulesDocFromAnswer } from './circleRules.js';

/**
 * What a governance `propose` answer means for the person who acted.
 * @returns {{outcome: 'done'|'proposed'|'refused', proposalId?: string, reason?: string}}
 */
export function doorOutcome(r) {
  if (!r || r.ok === false && r.status !== DECISION_STATUS.PENDING) return { outcome: 'refused', reason: r?.reason ?? r?.error ?? 'refused' };
  if (r.status === DECISION_STATUS.APPROVED && r.enacted !== false) return { outcome: 'done', proposalId: r.proposalId };
  if (r.status === DECISION_STATUS.PENDING) return { outcome: 'proposed', proposalId: r.proposalId };
  return { outcome: 'refused', proposalId: r.proposalId, reason: r.reason ?? r.status ?? 'refused' };
}

/**
 * The locale key a screen says a door's answer with: the caller's own words for done and proposed, and one wording for a
 * refusal. A restored device whose history has not answered (`history-loading`) is told to wait and try again, never
 * that the act is not theirs to do. A removal that stands while the circle's key did not change says that too.
 * @param {{outcome: string, reason?: string}} r  what a door answered
 * @param {{done?: string, proposed?: string}} words
 * @returns {string}
 */
export function doorNoticeKey(r, { done = null, proposed = null } = {}) {
  if (r?.outcome === 'done' && r.keyChange === 'not-changed') return 'circle.admin.removed_key_kept';
  if (r?.outcome === 'done' && done) return done;
  if (r?.outcome === 'proposed' && proposed) return proposed;
  return r?.reason === HISTORY_LOADING ? 'circle.act.held_history' : 'circle.admin.refused';
}

/**
 * The panel's line once the removal's shares were taken back: the words about the shares take the place of the plain
 * "is out", but never of "the key did not change", which the person must still read.
 * @param {{keyChange?: string}} r  what `removeMemberDoor` answered
 * @param {string} said             the removal's own words
 * @param {string|null} shares      the words about the shares, or none
 * @returns {string}
 */
export function afterRemovalNotice(r, said, shares) {
  if (!shares) return said;
  return r?.keyChange === 'not-changed' ? `${said} ${shares}` : shares;
}

/**
 * REMOVE A MEMBER, through the circle's rule for `removeMember`.
 * @param {object} a
 * @param {{propose: Function}} a.governance  the circle governance binding (`bindCircleGovernance`)
 * @param {string} a.circleId
 * @param {string} a.memberWebid
 * @param {string|null} a.actorRef            the self this device acts as in the circle
 * @returns {Promise<{outcome: 'done'|'proposed'|'refused', proposalId?: string, reason?: string, keyChange?: string}>}
 *   `keyChange`: 'changed' · 'not-changed' · 'not-here' (the router's `removeMember`, circlePodProducer.js)
 */
export async function removeMemberDoor({ governance, circleId, memberWebid, actorRef = null } = {}) {
  if (typeof governance?.propose !== 'function') return { outcome: 'refused', reason: 'no-governance' };
  if (typeof circleId !== 'string' || !circleId || typeof memberWebid !== 'string' || !memberWebid) return { outcome: 'refused', reason: 'missing-args' };
  let r;
  try { r = await governance.propose({ circleId, action: 'removeMember', subject: memberWebid, ...(actorRef ? { actor: { ref: actorRef } } : {}) }); }
  catch (err) { return { outcome: 'refused', reason: err?.message ?? 'propose-failed' }; }
  return { ...doorOutcome(r), ...(r?.result?.keyChange ? { keyChange: r.result.keyChange } : {}) };
}

/**
 * THE CIRCLE'S RULES, as the rules screen edits them: the `group-rules` head that `getGroupRules` answers (the
 * structured doc rides as `doc`). `head` is the whole stored object, `doc` the questions the screen asks.
 * @returns {Promise<{head: object|null, doc: object}>}
 */
export async function readCircleRules({ callSkill, circleId } = {}) {
  let head = null;
  if (typeof callSkill === 'function' && typeof circleId === 'string' && circleId) {
    try {
      const r = await callSkill('pinboard', 'getGroupRules', { groupId: circleId });
      head = rulesDocFromAnswer(r);
    } catch { head = null; }
  }
  return { head, doc: normalizeRulesDoc(head) };
}

/** What a save writes: the head with the edited questions on top, so the rule fields the screen does not ask stay. */
export function rulesForSave(head, edited) {
  return { ...(head && typeof head === 'object' ? head : {}), ...normalizeRulesDoc(edited) };
}

/**
 * CHANGE THE CIRCLE'S RULES, through the circle's rule for `changeRule` (default: the admins decide together).
 * @param {object} a
 * @param {{propose: Function}} a.governance
 * @param {string} a.circleId
 * @param {object} a.rules                    the whole rules object to write (`rulesForSave`)
 * @param {string|null} a.actorRef
 */
export async function changeRulesDoor({ governance, circleId, rules, actorRef = null } = {}) {
  if (typeof governance?.propose !== 'function') return { outcome: 'refused', reason: 'no-governance' };
  if (typeof circleId !== 'string' || !circleId || !rules || typeof rules !== 'object') return { outcome: 'refused', reason: 'missing-args' };
  let r;
  try { r = await governance.propose({ circleId, action: 'changeRule', subject: rules, ...(actorRef ? { actor: { ref: actorRef } } : {}) }); }
  catch (err) { return { outcome: 'refused', reason: err?.message ?? 'propose-failed' }; }
  return doorOutcome(r);
}

/**
 * MAKE SOMEONE AN ADMIN, OR AN ADMIN A MEMBER AGAIN, through the circle's settings class (`changeRole` is decided by
 * `changePolicy`'s class: Frits 2026-11-10). An admin STEPPING DOWN from their own role is their own act and never
 * waits on a vote ("admins should be able to step down at any time"): that goes to the op at once.
 * `result` is the op's own answer when the change was done (a non-main device hands it to the main device, and the
 * screen says so from that answer).
 *
 * @param {object} a
 * @param {{propose: Function}} a.governance
 * @param {Function} a.callSkill               the shell's dispatch, for a person's own step-down
 * @param {string} a.circleId
 * @param {string} a.memberWebid
 * @param {'admin'|'member'} a.role
 * @param {string|null} a.actorRef            the self this device acts as in the circle
 * @returns {Promise<{outcome: 'done'|'proposed'|'refused', proposalId?: string, reason?: string, result?: object}>}
 */
export async function changeRoleDoor({ governance, callSkill, circleId, memberWebid, role, actorRef = null } = {}) {
  if (typeof circleId !== 'string' || !circleId || typeof memberWebid !== 'string' || !memberWebid) return { outcome: 'refused', reason: 'missing-args' };
  if (role !== 'admin' && role !== 'member') return { outcome: 'refused', reason: 'bad-role' };
  if (role === 'member' && actorRef && memberWebid === actorRef) {
    if (typeof callSkill !== 'function') return { outcome: 'refused', reason: 'no-dispatch' };
    let result;
    try { result = await callSkill('pinboard', 'setMemberRole', { groupId: circleId, memberWebid, role }); }
    catch (err) { return { outcome: 'refused', reason: err?.message ?? 'step-down-failed' }; }
    return (!result || result.error || result.ok === false) ? { outcome: 'refused', reason: result?.error ?? 'refused', result } : { outcome: 'done', result };
  }
  if (typeof governance?.propose !== 'function') return { outcome: 'refused', reason: 'no-governance' };
  let r;
  try { r = await governance.propose({ circleId, action: 'changeRole', subject: { member: memberWebid, role }, ...(actorRef ? { actor: { ref: actorRef } } : {}) }); }
  catch (err) { return { outcome: 'refused', reason: err?.message ?? 'propose-failed' }; }
  return { ...doorOutcome(r), ...(r?.result ? { result: r.result } : {}) };
}

/**
 * CHANGE A CIRCLE SETTING (a policy patch, e.g. who decides an action), through the circle's settings class: where
 * any admin may, written at once and stated on the lane (the binding's settings enactor); otherwise a proposal opens.
 * @param {object} a
 * @param {{propose: Function}} a.governance
 * @param {string} a.circleId
 * @param {object} a.patch
 * @param {string|null} a.actorRef
 */
export async function changeSettingsDoor({ governance, circleId, patch, actorRef = null } = {}) {
  if (typeof governance?.propose !== 'function') return { outcome: 'refused', reason: 'no-governance' };
  if (typeof circleId !== 'string' || !circleId || !patch || typeof patch !== 'object') return { outcome: 'refused', reason: 'missing-args' };
  let r;
  try { r = await governance.propose({ circleId, action: 'changePolicy', subject: patch, ...(actorRef ? { actor: { ref: actorRef } } : {}) }); }
  catch (err) { return { outcome: 'refused', reason: err?.message ?? 'propose-failed' }; }
  return doorOutcome(r);
}
