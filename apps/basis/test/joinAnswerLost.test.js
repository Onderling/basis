/**
 * A JOIN WHOSE ANSWER WAS LOST IS FINISHED BY THE JOINER'S DEVICE ITSELF. Bram redeems Anna's invite; Anna's device
 * admits him and signs his join, but her answer never reaches him, and then she is away for a while. Bram's device
 * asks again by itself (joinReask.js), with a growing wait; when Anna is back her device answers the repeat with the
 * join it already signed (groupRedeem.js `signedJoinOf`), and Bram is in without touching anything. One admission:
 * her lane holds one join for him.
 *
 * Real agents over a shared bus; the test drops Anna's answer, then everything Bram sends her for a while.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, until, teardown } from './support/pairRealAgents.js';
import { createJoinReask } from '../src/v2/joinReask.js';
import { EventLog } from '../src/eventLog.js';

const withLog = (o = {}) => ({ ...o, agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } });

describe('a join whose answer was lost', () => {
  let A; let B; let G;
  afterAll(async () => { await teardown(A, B); });

  it('is asked again by the joiner\'s device, and stands once the admin answers', async () => {
    A = await bootRealAgentNode('anna', withLog());
    B = await bootRealAgentNode('bram', withLog({ redeemTimeoutMs: 2_000, joinReask: createJoinReask({ firstMs: 500, maxMs: 1_500 }) }));
    await connectNodesOverBus([A, B]);
    await createCircle(A, { setId: (id) => { G = id; }, name: 'Antwoord' });

    // Anna's answer to the redeem never reaches Bram
    let lostAnswers = 0; let annaAway = false; let asksWhileAway = 0; const answers = [];
    const toBram = B._routerRef.fn;
    B._routerRef.fn = (env) => {
      if (env?.payload?.subtype === 'group-redeem-response' && lostAnswers === 0) { lostAnswers += 1; return undefined; }
      if (env?.payload?.subtype === 'group-redeem-response') answers.push(env.payload);
      return toBram(env);
    };
    // …and once it is lost, Anna is away: what Bram sends her goes nowhere
    const toAnna = A._routerRef.fn;
    A._routerRef.fn = (env) => {
      if (annaAway) { if (env?.payload?.subtype === 'group-redeem-request') asksWhileAway += 1; return undefined; }
      return toAnna(env);
    };

    const { joined } = await joinExistingCircle(A, B, { groupId: G, handle: 'bram' });
    expect(lostAnswers, 'the answer was dropped').toBe(1);
    expect(joined?.error ?? joined?.reason, 'Bram heard nothing back').toMatch(/admin-unreachable/);
    const bramOnAnna = async () => (await A.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G }))?.members?.some((m) => m.webid === B.pubKey) === true;
    expect(await bramOnAnna(), 'Anna counts Bram in').toBe(true);

    annaAway = true;
    expect(await until(() => asksWhileAway >= 1, { timeout: 10_000, step: 100 }), 'Bram\'s device asked again by itself').toBe(true);
    annaAway = false;

    const bramIn = async () => (await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G }))?.members?.some((m) => m.webid === B.pubKey) === true;
    expect(await until(bramIn, { timeout: 20_000, step: 200 }), 'Bram is in on his own device, with no second tap').toBe(true);
    const joinsOfBram = (n) => n.agent.membershipRail.storedStatements(G).filter((s) => s.body?.kind === 'join' && s.body?.subject === B.pubKey);
    expect(joinsOfBram(A).length, 'one admission: Anna signed one join for him').toBe(1);
    expect(await until(() => joinsOfBram(B).some((s) => s.body.hash === joinsOfBram(A)[0].body.hash), { timeout: 10_000, step: 200 }), 'Bram holds the join Anna signed the first time').toBe(true);
    // the repeat's answer is a repeat, and carries the join signed the first time
    const repeat = answers.find((p) => p.alreadyRedeemed === true || p.joinStatement);
    expect(repeat?.joinStatement?.body?.hash, 'the repeat\'s answer carries the join Anna signed the first time').toBe(joinsOfBram(A)[0].body.hash);
    expect(B.sendPeerRedeem.reask.size(), 'nothing left to ask').toBe(0);
  }, 90_000);
});
