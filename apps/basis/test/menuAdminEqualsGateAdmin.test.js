// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE MENU AND THE ACT GIVE ONE ANSWER TO "IS THIS PERSON AN ADMIN HERE". The "+" (and every availability fold) turns the
 * viewer's roster row into `isAdmin` (`adminStateOf`, asked by `viewerAdminState`); the admin-only handlers
 * (postAnnouncement, the rules and role writers, removeMember) ask the folded head (`isCircleAdminOfCircle`) and turn its
 * role into a yes/no with `isCircleAdmin`. Two places held the same fact:
 *   - the ROW: both read `projectCircleRoster` with the same signer, membership read and self-binding (the roster skill
 *     through `listCircleMembers`, the gate directly), so the role is the same; pinned below on real nodes, at each step
 *     of a promotion and a demotion, by asking both;
 *   - the ROLE → YES/NO: the menu said `role === 'admin'`, the gate said "outranks or equals coordinator". They differed
 *     for a coordinator (or a custom role at that rank): a refused act was not offered but an allowed one was hidden.
 *     Now both ask ONE predicate (`isCircleAdminRole`, core's role table).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as core from '@onderling/core';
import { adminStateOf, viewerAdminState } from '../src/v2/opAvailability.js';
import { bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('one predicate turns a role into "admin here"', () => {
  it('the menu\'s answer equals the gate\'s for every role the table knows', () => {
    const gate = (role) => core.isCircleAdminRole(role);
    for (const role of [...Object.keys(core.STANDARD_RANKS), 'unknown-role', '']) {
      expect(adminStateOf(role), role).toBe(gate(role));
    }
    expect(adminStateOf(null)).toBeNull();   // not known yet stays "not known" (the menu fails closed on it)
  });

  it('the gates ask the same predicate (pinboard\'s and the membership writers\')', () => {
    const pinboard = read('../../pinboard/src/skills/index.js');
    expect(pinboard).toMatch(/const isCircleAdmin = isCircleAdminRole;/);
    expect(pinboard).not.toMatch(/function isCircleAdmin\(/);
  });
});

let GROUP;
describe('on real nodes, the menu\'s read and the gate\'s read agree at each step', () => {
  let A; let B; let C;
  beforeAll(async () => {
    const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
    [A, B, C] = await Promise.all([bootRealAgentNode('A', { agentOpts: log() }), bootRealAgentNode('B', { agentOpts: log() }), bootRealAgentNode('C', { agentOpts: log() })]);
    await connectNodesOverBus([A, B, C]);
    await pairCircle(A, B, { setId: (id) => { GROUP = id; }, name: 'Een antwoord', handle: 'bea' });
    await pairCircle(A, C, { groupId: GROUP, name: 'Een antwoord', handle: 'cas' });
  }, 120_000);
  afterAll(async () => { await teardown(A, B, C); });

  // the menu: the roster row, as the shells ask it; the gate: an admin-only act, refused 'admin-only' or not
  const menuSays = (node) => viewerAdminState(GROUP, { callSkill: (app, op, a) => node.agent.callSkill(app, op, a), self: node.pubKey });
  const gateSays = async (node) => {
    const r = await node.agent.callSkill('pinboard', 'postAnnouncement', { groupId: GROUP, text: 'een antwoord' });
    return r?.error === 'admin-only' ? false : (r?.error ? `other: ${r.error}` : true);
  };
  const agreeOn = async (node, expected, step) => {
    // the menu's read follows the fold; wait for it, then the gate must say the same thing
    expect(await until(async () => ((await menuSays(node)) === expected ? true : null), { timeout: 10000, step: 200 }), `${step}: the menu never said ${expected}`).toBe(true);
    expect(await gateSays(node), `${step}: the menu says ${expected}, the gate does not`).toBe(expected);
  };

  it('founder, member, promoted, demoted: one answer each time', async () => {
    await agreeOn(A, true, 'the founder');
    await agreeOn(B, false, 'a member');
    await agreeOn(C, false, 'a member before the promotion');
    expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: GROUP, memberWebid: C.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
    await agreeOn(C, true, 'promoted');
    expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: GROUP, memberWebid: C.pubKey, role: 'member' }))?.error ?? null).toBeNull();
    await agreeOn(C, false, 'demoted');
  }, 90_000);
});
