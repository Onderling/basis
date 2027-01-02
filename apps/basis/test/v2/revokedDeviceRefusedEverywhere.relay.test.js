/**
 * A PERSON'S OWN REVOKED DEVICE IS REFUSED ON EVERY CIRCLE MESSAGE, by a member's device that knows of the retirement.
 *
 * The removed member's walk (removedMemberRefusedEverywhere.relay.test.js) has one attacker: someone who left the
 * circle. A lost or stolen device is another: its person IS still a member, so nothing about the person's row refuses
 * it. What does is the address: revoking a full device re-keys the person, and the address the device holds is retired.
 * The device keeps its keys, what it knows of the circle and the person's member key, and speaks on.
 *
 * Anna's phone and a FULL laptop (enrolled through the real offer), and Bea, in one sealed circle over a real relay. The
 * phone revokes the laptop, Bea's device folds it, and the laptop sends every circle message there is (the same list,
 * test/support/hostileCircleWrites.js) straight to Bea: each arrives and is refused by Bea's sender check. Then each
 * signed lane's statement inside an honest catch-up batch, where only the lane's own reading is left.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { until, teardown } from '../support/pairRealAgents.js';
import { refusedAtSenderCheck } from '../support/adversaryNode.js';
import { HOSTILE_CIRCLE_WRITES } from '../support/hostileCircleWrites.js';
import { bootPersonWithLaptop } from '../support/personWithLaptop.js';

let CIRCLE;
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

/** The act a device of Anna's may sign on each lane that carries statements, signed by hand under its circle key. */
const item = (tag) => ({ id: `rev-${tag}`, type: 'task', text: tag, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
const BY_HAND = {
  'circle-items-broadcast': { railOf: (n) => n.agent.itemsRail, in: 'circle-items-catchup-batch', act: (tag) => ({ kind: 'snapshot', subject: `rev-${tag}`, payload: { item: item(tag) } }) },
  'circle-key-statement': { railOf: (n) => n.agent.keyRail, in: 'circle-key-catchup-batch', act: (tag) => ({ kind: 'key-rotate', subject: `rev-${tag}`, payload: { version: 99 } }) },
  'circle-membership-broadcast': { railOf: (n) => n.agent.membershipRail, in: 'circle-membership-catchup-batch', act: (tag, { bea, phone }) => ({ kind: 'role', subject: bea.pubKey, payload: { by: phone.pubKey, member: bea.pubKey, role: tag === 'control' ? 'member' : 'admin' } }) },
  'circle-governance-broadcast': { railOf: (n) => n.govRail, in: 'circle-governance-catchup-batch', act: (tag, { bea, phone }) => ({ kind: 'propose', subject: `rev-${tag}`, payload: { action: 'removeMember', subject: bea.pubKey, by: phone.pubKey } }) },
  'circle-report-broadcast': { railOf: (n) => n.govRail, in: 'circle-governance-catchup-batch', act: (tag, { bea, phone }) => ({ kind: 'report-file', subject: `rep-${tag}`, payload: { by: phone.pubKey, targetType: 'member', targetId: bea.pubKey, targetLabel: 'bea', reason: tag, at: 1 } }) },
};

describe('a person\'s revoked device is refused on every circle message', () => {
  let relay; let phone; let bea; let laptop; let phrase; let retired; let fresh;
  const controls = {};

  /** The addresses a device's row for Anna carries, the primary first. */
  const annaOn = async (node) => {
    const row = ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? []).find((m) => m.webid === phone.pubKey);
    return [...new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].map((x) => (typeof x === 'string' ? x : x?.address)).filter(Boolean))];
  };

  beforeAll(async () => {
    ({ relay, phone, bea, laptop, phrase } = await bootPersonWithLaptop((id) => { CIRCLE = id; }));
    retired = phone.agent.circleAddressFor(CIRCLE);
    expect(laptop.agent.circleAddressFor(CIRCLE), 'the laptop is not a full device of Anna (another address)').toBe(retired);

    // CONTROL: while it is Anna's, what it signs by hand for each lane below is taken by Bea
    for (const [subtype, w] of Object.entries(BY_HAND)) {
      const { statement } = await laptop.adversary.signAs({ circleId: CIRCLE, rail: w.railOf(laptop), subtype, as: phone.pubKey, to: [bea.agent.circleAddressFor(CIRCLE)], ...w.act('control', { bea, phone }) });
      controls[subtype] = (await until(() => (w.railOf(bea).storedStatements(CIRCLE) ?? []).some((st) => st?.body?.hash === statement.body.hash) || null, { timeout: 10_000, step: 200 })) === true;
    }

    // it keeps what it knows while it is still Anna's; then the phone revokes it, and Bea folds that
    expect(await laptop.adversary.rememberCircle(CIRCLE), 'the laptop kept no key of Bea\'s: the case proves nothing').toBeGreaterThan(0);
    const r = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptop.agent.persona('default').enrolledDevice?.deviceId, circleIds: [CIRCLE] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    fresh = phone.agent.circleAddressFor(CIRCLE);
    expect(fresh, 'the re-key did not move the phone').not.toBe(retired);
    expect(await until(async () => { const set = await annaOn(bea); return set.includes(fresh) && !set.includes(retired) ? true : null; }, { timeout: 45_000, step: 300 }),
      'Bea never folded the retirement').toBe(true);
    await settle(1500);
  }, 300_000);

  afterAll(async () => {
    await teardown(phone, bea, laptop);
    try { await (relay?.stop ?? relay?.close)?.(); } catch { /* */ }
  });

  // The chat line is first in the list: it binds the laptop's address again and puts Bea's keys back (what the honest
  // app dropped), which every later write rides on.
  for (const [subtype, write] of Object.entries(HOSTILE_CIRCLE_WRITES)) {
    it(`${subtype}: what the revoked device sends is refused by Bea's sender check and never kept`, async () => {
      const ctx = { cato: laptop, bram: bea, circleId: CIRCLE, to: [bea.agent.circleAddressFor(CIRCLE)] };
      if (write.railOf) expect(write.railOf(bea), `Bea has no rail for ${subtype}: the case proves nothing`).toBeTruthy();
      // told apart by its sender: Bea's device pulls the circle's lanes when it refuses the retired address, and the phone's
      // honest answers are batches of the very kinds the laptop sends
      await refusedAtSenderCheck({ receiver: bea, circleId: CIRCLE, lane: subtype, send: () => write.send(ctx), isOurs: write.isOurs, sentBy: [retired, laptop.pubKey] });
      if (write.landed) expect(write.landed(ctx), `the revoked device's ${subtype} landed on Bea`).toBe(false);
      expect(await annaOn(bea), `${subtype}: Bea's row for Anna moved`).toEqual([fresh]);
    }, 90_000);
  }

  // THE SAME, FORWARDED BY AN HONEST MEMBER: a device that had not folded the retirement yet picked the statement up and
  // handed it on in its catch-up batch, which passes the sender check. Each way round: to Bea, and to Anna's own phone.
  it('the statements below cover every lane whose message can be forwarded, and Bea took each while the laptop was Anna\'s', () => {
    expect(Object.keys(BY_HAND).sort()).toEqual(Object.entries(HOSTILE_CIRCLE_WRITES).filter(([, w]) => w.forwarded).map(([n]) => n).sort());
    expect(controls, JSON.stringify(controls)).toEqual(Object.fromEntries(Object.keys(BY_HAND).map((n) => [n, true])));
  });

  for (const [subtype, write] of Object.entries(BY_HAND)) {
    it(`${subtype}: the revoked device's statement in an honest catch-up batch changes nothing on Bea's or the phone's device`, async () => {
      const { statement } = await laptop.adversary.signAs({ circleId: CIRCLE, rail: write.railOf(laptop), subtype, as: phone.pubKey, to: [], ...write.act('after', { bea, phone }) });
      expect(statement?.body?.hash, `${subtype}: the revoked device signed nothing to forward: the case proves nothing`).toBeTruthy();
      expect(statement.body.author, 'it is not signed by the retired address: the case proves nothing').toBe(retired);
      for (const [from, to] of [[phone, bea], [bea, phone]]) {
        const rosterOf = async () => JSON.stringify(((await to.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? []).map((m) => [m.webid, m.role, m.circleAddress, m.circleAddresses]).sort());
        const before = await rosterOf();
        const holds = () => (write.railOf(to).storedStatements(CIRCLE) ?? []).some((st) => st?.body?.hash === statement.body.hash);
        let routed = 0;
        const route = to._routerRef.fn;
        to._routerRef.fn = (env) => { if (env?.payload?.subtype === write.in && (env.payload.statements ?? []).some((st) => st?.body?.hash === statement.body.hash)) routed += 1; return route(env); };
        try {
          await from.agent.sendPeerMessage(to.agent.circleAddressFor(CIRCLE), { subtype: write.in, circleId: CIRCLE, statements: [statement], done: true }, { circleId: CIRCLE });
          expect(await until(() => (routed > 0 ? true : null), { timeout: 20_000, step: 200 }), `${subtype}: the batch never reached ${to.label}'s router: the case proves nothing`).toBe(true);
          await settle(2000);
        } finally { to._routerRef.fn = route; }
        expect(holds(), `${subtype}: ${to.label}'s lane kept the revoked device's statement`).toBe(false);
        expect(await rosterOf(), `${subtype}: ${to.label}'s roster changed on the revoked device's word`).toBe(before);
      }
    }, 120_000);
  }
});
