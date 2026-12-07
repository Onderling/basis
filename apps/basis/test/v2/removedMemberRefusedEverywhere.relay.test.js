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
 * EVERY WRITE A CIRCLE MEMBER MAY SEND, the same way (test/support/hostileCircleWrites.js: one entry per circle message
 * in the wire register; a fitness test is red when the register gains one that is not
 * listed). After chat, the removed member signs a statement with each lane's own rail (items, key, membership,
 * governance, a report; `writeOnLane`), and sends an address announce, a recipe, an unasked catch-up batch per lane,
 * and each lane's catch-up ask and offer (an ask answered would be a read after the removal)
 * in their wire shape, each straight to bram. Each step proves arrival and that bram's
 * sender check refused it. Seen with each gate out: the sender check out, every step goes red; the lanes' shared
 * ingest binding (circleEntryRail.js) out, every step stays green. With the sender check out the items, key and
 * governance ingests still refuse on their own, but the MEMBERSHIP lane stores the removed member's statement and lists
 * it among its verified events: on that lane the sender check is the one gate today (a finding, not pinned here). The
 * grants lane is the person's own (their devices, no circle roster): a removed member has no place on it.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, until, teardown, sendCircleChat } from '../support/pairRealAgents.js';
import { bootAdversaryNode, refusedAtSenderCheck } from '../support/adversaryNode.js';
import { HOSTILE_CIRCLE_WRITES } from '../support/hostileCircleWrites.js';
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

  /** A removed member's write `send`: it reached bram's device and bram's sender check refused it (adversaryNode.js). */
  const refusedAtBramsSenderCheck = (lane, send, isOurs) => refusedAtSenderCheck({ receiver: bram, circleId: CIRCLE, lane, send, isOurs });

  it('control: while cato is a member, cato\'s line reaches bram', async () => {
    await sendStraight(cato, bram, 'nog lid', 'cato-before');
    expect(await until(async () => (textsIn(bram).includes('nog lid') ? true : null), { timeout: 20_000, step: 300 })).toBe(true);
  }, 60_000);

  it('the admin removes cato, and bram\'s roster no longer names cato', async () => {
    expect(await cato.adversary.rememberCircle(CIRCLE), 'cato kept no co-member key: the case proves nothing').toBeGreaterThan(0);
    const r = await removeCircleMember({ agent: admin.agent, callSkill: (...a) => admin.agent.callSkill(...a), circleId: CIRCLE, memberWebid: cato.pubKey });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await until(async () => ((await readRoster(bram, CIRCLE)).some((m) => m?.webid === cato.pubKey) ? null : true), { timeout: 20_000, step: 300 }), 'bram\'s roster no longer names cato').toBe(true);
  }, 90_000);

  // EVERY WRITE A CIRCLE MEMBER MAY SEND, each sent by the removed member straight to bram (hostileCircleWrites.js is
  // the list, held against the wire register by its fitness test). The chat line is first: it binds cato's alias again
  // and puts the co-member keys back, which every later write rides on.
  for (const [subtype, write] of Object.entries(HOSTILE_CIRCLE_WRITES)) {
    it(`${subtype}: what the removed member sends is refused by bram's sender check and never kept`, async () => {
      const ctx = { cato, bram, circleId: CIRCLE, to: [bram.agent.circleAddressFor(CIRCLE)] };
      if (write.railOf) expect(write.railOf(bram), `bram has no rail for ${subtype}: the case proves nothing`).toBeTruthy();
      await refusedAtBramsSenderCheck(subtype, () => write.send(ctx), write.isOurs);
      if (write.landed) expect(write.landed(ctx), `the removed member's ${subtype} landed on bram`).toBe(false);
    }, 90_000);
  }

  // THE SAME, FORWARDED BY AN HONEST MEMBER. The sender check judges who SENT a message. A catch-up batch from the admin
  // passes it, whatever it holds: a statement the removed member signed after the removal, picked up by a device that
  // had not folded the removal yet and handed on, arrives this way. What is left is each lane's own reading of the
  // statement. The walk proves the batch reached the receiver's router, then that its roster is what it was and the lane
  // did not keep the statement; the membership lane keeps it by design (its fold decides), so there the roster is the proof.
  for (const [subtype, write] of Object.entries(HOSTILE_CIRCLE_WRITES).filter(([, w]) => w.forwarded)) {
    it(`${subtype}: the removed member's statement in an honest member's catch-up batch changes nothing on bram's or the admin's device`, async () => {
      const statement = await write.forwarded.statement({ cato, bram, admin, circleId: CIRCLE });
      expect(statement?.body?.hash, `${subtype}: the removed member signed nothing to forward: the case proves nothing`).toBeTruthy();
      // both ways: the admin's batch to bram, and bram's to the admin (whose device holds the rows the removed member
      // was let in on, so a rule that reads those is only reached there)
      for (const [from, to] of [[admin, bram], [bram, admin]]) {
        const rosterOf = async () => JSON.stringify((await readRoster(to, CIRCLE)).map((m) => [m.webid, m.role]).sort());
        const before = await rosterOf();
        const holds = () => (write.railOf(to).storedStatements(CIRCLE) ?? []).some((st) => st?.body?.hash === statement.body.hash);
        let routed = 0;
        const route = to._routerRef.fn;
        to._routerRef.fn = (env) => { if (env?.payload?.subtype === write.forwarded.in && (env.payload.statements ?? []).some((st) => st?.body?.hash === statement.body.hash)) routed += 1; return route(env); };
        try {
          await from.agent.sendPeerMessage(to.agent.circleAddressFor(CIRCLE), { subtype: write.forwarded.in, circleId: CIRCLE, statements: [statement], done: true }, { circleId: CIRCLE });
          expect(await until(() => (routed > 0 ? true : null), { timeout: 20_000, step: 200 }), `${subtype}: ${from.label}'s batch never reached ${to.label}'s router: the case proves nothing`).toBe(true);
          await settle(2000);
        } finally { to._routerRef.fn = route; }
        if (write.forwarded.kept) expect(holds(), `${subtype}: ${to.label}'s lane no longer keeps it: say so in the list, and check what it does instead`).toBe(true);
        else expect(holds(), `${subtype}: ${to.label}'s lane kept the removed member's statement`).toBe(false);
        expect(await rosterOf(), `${subtype}: ${to.label}'s roster changed on the removed member's word`).toBe(before);
      }
    }, 120_000);
  }
});
