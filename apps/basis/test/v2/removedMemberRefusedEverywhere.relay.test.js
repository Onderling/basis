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
 *
 * EVERY CIRCLE LANE, the same way: after chat, the removed member signs a statement with each lane's own rail (items,
 * key, membership, governance; `writeOnLane`) and sends it straight to bram. Each step proves arrival and that bram's
 * sender check refused it. Seen with each gate out: the sender check out, every step goes red; the lanes' shared
 * ingest binding (circleEntryRail.js) out, every step stays green. With the sender check out the items, key and
 * governance ingests still refuse on their own, but the MEMBERSHIP lane stores the removed member's statement and lists
 * it among its verified events: on that lane the sender check is the one gate today (a finding, not pinned here). The
 * grants lane is the person's own (their devices, no circle roster): a removed member has no place on it.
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
    // every circle lane a removed member could write on, as the shells compose them (the items lane is opt-in here)
    const opts = () => ({ itemsLane: true, agentOpts: { allowAddressFallback: false, deviceLog: new EventLog({ initial: [], muted: [] }) } });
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

  /**
   * `send` is a removed member's write; assert it REACHED bram's device (refused or parked at its sender check, or handed
   * to its router: neither = it never left cato, an honest app's own refusal, and a clean bram would prove nothing), and
   * then that bram's sender authorization refused it: parked (in case the roster here were behind) and dropped at its
   * re-judge, never admitted, never routed. The walk asks for the re-judge through the seam the park's one-minute expiry
   * takes, rather than wait the minute. `isOurs(payload)` picks the write out of what bram's router hears.
   */
  async function refusedAtBramsSenderCheck(lane, send, isOurs) {
    const sa = bram.agent.sa;
    const refusedAtSenderCheck = () => sa.agent.security.refusedUnauthorizedSenders + (sa.parkStats?.droppedAfterRejudge ?? 0);
    const parked = () => sa.parkStats?.parked ?? 0;
    const admitted = () => sa.parkStats?.deliveredAfterRejudge ?? 0;
    const [refusedBefore, parkedBefore, admittedBefore] = [refusedAtSenderCheck(), parked(), admitted()];
    let routed = 0;
    const route = bram._routerRef.fn;
    bram._routerRef.fn = (env) => { if (isOurs(env?.payload)) routed += 1; return route(env); };
    try {
      await send();
      expect(await until(() => ((refusedAtSenderCheck() > refusedBefore || parked() > parkedBefore || routed > 0) ? true : null), { timeout: 20_000, step: 200 }),
        `${lane}: the removed member's write never reached bram's device: the case proves nothing (park ${JSON.stringify(sa.parkStats)})`).toBe(true);
      await settle(2000);
      await sa.rejudgeParked?.(CIRCLE);
      expect(await until(() => (refusedAtSenderCheck() > refusedBefore ? true : null), { timeout: 20_000, step: 200 }),
        `${lane}: bram's sender authorization still admits the removed member (park ${JSON.stringify(sa.parkStats)})`).toBe(true);
    } finally { bram._routerRef.fn = route; }
    expect(admitted(), `${lane}: bram parked the write and then let it through`).toBe(admittedBefore);
    expect(routed, `${lane}: the removed member's write reached bram's router: only the lane's own ingest check stood in the way`).toBe(0);
  }

  it('control: while cato is a member, cato\'s line reaches bram', async () => {
    await sendStraight(cato, bram, 'nog lid', 'cato-before');
    expect(await until(async () => (textsIn(bram).includes('nog lid') ? true : null), { timeout: 20_000, step: 300 })).toBe(true);
  }, 60_000);

  it('after the admin removes cato, bram refuses what cato still sends', async () => {
    expect(await cato.adversary.rememberCircle(CIRCLE), 'cato kept no co-member key: the case proves nothing').toBeGreaterThan(0);
    const r = await removeCircleMember({ agent: admin.agent, callSkill: (...a) => admin.agent.callSkill(...a), circleId: CIRCLE, memberWebid: cato.pubKey });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await until(async () => ((await readRoster(bram, CIRCLE)).some((m) => m?.webid === cato.pubKey) ? null : true), { timeout: 20_000, step: 300 }), 'bram\'s roster no longer names cato').toBe(true);
    await refusedAtBramsSenderCheck('chat', () => cato.adversary.keepTalkingAfterRevoke({ circleId: CIRCLE, text: 'na verwijdering', msgId: 'cato-after' }),
      (p) => p?.msgId === 'cato-after');
    expect(textsIn(bram), 'bram never shows a line from a removed member').not.toContain('na verwijdering');
  }, 90_000);

  // THE OTHER CIRCLE LANES, each a write the removed member signs with the lane's own rail and sends straight to bram
  // (after the chat step above: cato is removed, its alias bound again, the co-member keys back)
  const toBram = () => [bram.agent.circleAddressFor(CIRCLE)];
  const landedAtBram = (rail, subject) => (rail.storedStatements(CIRCLE) ?? []).some((st) => st?.body?.subject === subject);

  it('items: a task the removed member writes never lands on bram', async () => {
    const now = new Date().toISOString();
    const item = { id: 'adv-task-1', type: 'task', text: 'na verwijdering', createdAt: now, updatedAt: now };
    expect(bram.agent.itemsRail, 'bram has no items lane: the case proves nothing').toBeTruthy();
    await refusedAtBramsSenderCheck('items', () => cato.adversary.writeOnLane({
      circleId: CIRCLE, rail: cato.agent.itemsRail, subtype: 'circle-items-broadcast', kind: 'snapshot', subject: item.id, payload: { item }, to: toBram(),
    }), (p) => p?.subtype === 'circle-items-broadcast' && p?.event?.body?.subject === item.id);
    expect(landedAtBram(bram.agent.itemsRail, item.id), 'the removed member\'s task landed on bram').toBe(false);
  }, 90_000);

  // The deny-wins lanes. What a removed member would sign there is beside the point (each lane also refuses a
  // non-admin's rotation, role or rule): the sender check refuses the key before any lane reads the statement.
  for (const [lane, subtype, railOf, kind, payload] of [
    ['key', 'circle-key-statement', (n) => n.agent.keyRail, 'key-rotate', { version: 99 }],
    ['membership', 'circle-membership-broadcast', (n) => n.agent.membershipRail, 'role', { member: 'cato', role: 'admin' }],
    ['governance', 'circle-governance-broadcast', (n) => n.govRail, 'propose', { action: 'removeMember', subject: 'bram' }],
  ]) {
    it(`${lane}: a statement the removed member signs never lands on bram`, async () => {
      const subject = `adv-${lane}-1`;
      expect(railOf(bram), `bram has no ${lane} lane: the case proves nothing`).toBeTruthy();
      await refusedAtBramsSenderCheck(lane, () => cato.adversary.writeOnLane({
        circleId: CIRCLE, rail: railOf(cato), subtype, kind, subject, payload, to: toBram(),
      }), (p) => p?.subtype === subtype && p?.event?.body?.subject === subject);
      expect(landedAtBram(railOf(bram), subject), `the removed member's ${lane} statement landed on bram`).toBe(false);
    }, 90_000);
  }
});
