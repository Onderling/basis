/**
 * A REMOVED MEMBER IS REFUSED BY EVERY MEMBER'S DEVICE, NOT ONLY BY THE ADMIN'S.
 *
 * The admin's device re-records its authorize snapshot when it removes someone (`removeCircleMember`). Another
 * member's device only folds the removal when it lands. The question this walk answers: does that other device then
 * refuse what the removed member still sends? A removed member who keeps talking is not using a well-behaved app:
 * cato is an adversary node (test/support/adversaryNode.js). Its own device, folding the removal, drops its circle
 * address and the co-members' keys, so the honest app refuses to send at all (`address-not-held`, then
 * `UNKNOWN_RECIPIENT`); the adversary kept both (`rememberCircle`) and puts them back (`keepTalkingAfterRevoke`).
 *
 * Three devices over a real relay with the real factory: admin, bram and cato in one circle. Control: cato's line
 * reaches bram while cato is a member. Then the admin removes cato; bram's roster no longer names cato; cato sends a
 * line anyway. The walk first proves it REACHED bram's device (refused or parked-and-dropped by its sender authorization, or
 * handed to its router), then the acceptance: bram never shows it.
 *
 * TWO GATES. The first is bram's sender authorization: the snapshot of who may speak follows every membership change
 * that lands on any member's device (`onMembership` in circleLanes.js re-reads it), so cato's key is refused before
 * any lane sees the line; this walk pins that it is THAT gate (the refusal count grows, the router never gets it).
 * Before, only the admin's device re-recorded on a removal: a co-member admitted the removed key, and only the chat
 * rail's own ingest binding (`bindingOk`) kept the line out. That second gate stays, for every lane.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, until, teardown, sendCircleChat } from '../support/pairRealAgents.js';
import { bootAdversaryNode } from '../support/adversaryNode.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { primeCircleSecurity } from '../../src/v2/circleSecurityPriming.js';
import { removeCircleMember } from '../../src/v2/circleMembershipHygiene.js';
import { EventLog } from '../../src/eventLog.js';

const CIRCLE = 'circle-removed-member-refused';
const settle = (ms = 1500) => new Promise((r) => setTimeout(r, ms));
const settleMember = async (node, circleId) => { await bindCircleAddresses([node], circleId); await bindCircleAddressKeysFor({ agent: node.agent, circleId }); };
const textsIn = (node) => node.chatRail.storedStatements(CIRCLE).map((s) => s?.body?.payload?.text).filter(Boolean);

/** cato's own app signs a line and fans it to the circle the way the product does (`sendCircleChat`: the chat rail's
 *  signed statement through the circle broadcast). After the removal, cato's device still knows the other members'
 *  addresses: what a client that ignores its own removal would send. */
async function sendStraight(from, _to, text, msgId) {
  const r = await sendCircleChat(from, { groupId: CIRCLE, msgId, text });
  if (r?.error) throw new Error(`cato could not send: ${r.error}`);
  return r;
}

describe('a removed member is refused by every member\'s device', () => {
  let relay; let admin; let bram; let cato;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    const opts = () => ({ agentOpts: { allowAddressFallback: false, deviceLog: new EventLog({ initial: [], muted: [] }) } });
    [admin, bram, cato] = await Promise.all([bootRealAgentNode('admin', opts()), bootRealAgentNode('bram', opts()), bootAdversaryNode('cato', opts())]);
    await connectNodesOverRelay([admin, bram, cato], { relayUrl: relay.url });
    await createCircle(admin, { groupId: CIRCLE, name: 'R' });
    await settleMember(admin, CIRCLE);
    for (const [who, handle] of [[bram, 'bram'], [cato, 'cato']]) {
      expect((await joinExistingCircle(admin, who, { groupId: CIRCLE, handle })).joined.ok).toBe(true);
      await settleMember(who, CIRCLE);
    }
    await Promise.all([admin, bram, cato].map((n) => primeCircleSecurity({ agent: n.agent, onWarn: () => {} })));
    await settle(1500);
    for (const n of [admin, bram, cato]) await bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE });
  }, 240_000);

  afterAll(async () => {
    try { await teardown(admin, bram, cato); } catch { /* */ }
    try { await relay?.stop?.(); } catch { /* */ }
  });

  it('control: while cato is a member, cato\'s line reaches bram', async () => {
    await sendStraight(cato, bram, 'nog lid', 'cato-before');
    expect(await until(async () => (textsIn(bram).includes('nog lid') ? true : null), { timeout: 20_000, step: 300 })).toBe(true);
  }, 60_000);

  it('after the admin removes cato, bram refuses what cato still sends', async () => {
    expect(await cato.adversary.rememberCircle(CIRCLE), 'cato kept no co-member key: the case proves nothing').toBeGreaterThan(0);
    const r = await removeCircleMember({ agent: admin.agent, callSkill: (...a) => admin.agent.callSkill(...a), circleId: CIRCLE, memberWebid: cato.pubKey });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await until(async () => ((await readRoster(bram, CIRCLE)).some((m) => m?.webid === cato.pubKey) ? null : true), { timeout: 20_000, step: 300 }), 'bram\'s roster no longer names cato').toBe(true);
    // what reaches bram's DEVICE: refused at its sender authorization, or handed to its router. Neither = the line
    // never left cato (an honest app's own refusal), and a clean chat would prove nothing.
    // bram's sender check refuses outright (a refusal counted) or parks the line and drops it at its re-judge
    const refusedAtSenderCheck = () => bram.agent.sa.agent.security.refusedUnauthorizedSenders + (bram.agent.sa.parkStats?.droppedAfterRejudge ?? 0);
    const admittedAfterPark = () => bram.agent.sa.parkStats?.deliveredAfterRejudge ?? 0;
    const parkedNow = () => bram.agent.sa.parkStats?.parked ?? 0;
    const parkedBefore = parkedNow();
    const refusedBefore = refusedAtSenderCheck();
    const admittedBefore = admittedAfterPark();
    let routed = 0;
    const route = bram._routerRef.fn;
    bram._routerRef.fn = (env) => { if (env?.payload?.msgId === 'cato-after') routed += 1; return route(env); };
    try {
      await cato.adversary.keepTalkingAfterRevoke({ circleId: CIRCLE, text: 'na verwijdering', msgId: 'cato-after' });
      expect(await until(() => ((refusedAtSenderCheck() > refusedBefore || parkedNow() > parkedBefore || routed > 0) ? true : null), { timeout: 20_000, step: 200 }),
        `cato's line never reached bram's device: the case proves nothing (park ${JSON.stringify(bram.agent.sa.parkStats)})`).toBe(true);
      await settle(2000);
    } finally { bram._routerRef.fn = route; }
    // the FIRST gate: bram's own sender authorization, re-recorded when bram folded the removal, refuses cato's key
    // before any lane sees the line (it was the admin's device alone that re-recorded, once)
    // (a line from a key not on the roster is parked first, in case the roster here is behind: it is judged again when
    // the roster gains a key, else when its park expires (a minute). The walk asks for that judgement now, through the
    // same seam the expiry takes, rather than wait the minute)
    await bram.agent.sa.rejudgeParked?.(CIRCLE);
    expect(await until(() => (refusedAtSenderCheck() > refusedBefore ? true : null), { timeout: 20_000, step: 200 }),
      `bram's sender authorization still admits the removed member (park ${JSON.stringify(bram.agent.sa.parkStats)})`).toBe(true);
    expect(admittedAfterPark(), 'bram parked the line and then let it through').toBe(admittedBefore);
    expect(routed, 'the removed member\'s line reached bram\'s router: only a lane\'s own ingest check stood between it and bram').toBe(0);
    expect(textsIn(bram), 'bram never shows a line from a removed member').not.toContain('na verwijdering');
  }, 90_000);
});
