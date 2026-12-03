/**
 * A MEMBER WHO JOINS AFTER MY SECOND DEVICE IS IN THE CIRCLE IS REACHABLE FROM IT TOO — over a real relay.
 *
 * A member's per-circle address is proven by its own announcement and learned at a join: the admin records the
 * newcomer's at the redemption and fans it to the circle's settled members, one address per member. The admin's own
 * other devices are not members of their own: the fan never reaches them. So Anna's box, in the circle since it was
 * enrolled, held Carl as a member without his address once Carl joined through Anna's phone, and refused what Carl
 * sent to it as from a key nobody vouched for (seen as a contact's reply dropped on the follower phone, the pair
 * circle's case of the same gap).
 *
 * Now a device that records another member's proven address hands that same announcement to the person's other
 * devices by the one sibling carry; they run it through the ordinary announce handler (verify, record, bind).
 *
 *   1  Anna's phone founds a circle, Bea joins; Anna's box is enrolled and takes the circle from the enrol offer
 *   2  Carl joins through the phone: the box holds Carl's per-circle address, and a circle chat line from Carl lands
 *   3  Dana joins through the phone while the box is OFF: the box learns her address once it is back
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, sendCircleChat, until, teardown,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { EventLog } from '../src/eventLog.js';

const CIRCLE = 'member-address-sibling';
const log = () => new EventLog({ initial: [], muted: [] });
/** The chat lines this node's own lane holds for the circle: what the circle's chat view reads. */
const textsIn = (node, cid) => node.chatRail.storedStatements(cid).map((st) => st?.body?.payload?.text).filter(Boolean);
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

/** The address `node` answers on in the circle is on `holder`'s roster row for that member. */
async function holdsAddressOf(holder, node) {
  const want = node.agent.circleAddressFor(CIRCLE);
  const rows = (await holder.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? [];
  const row = rows.find((m) => m.webid === node.pubKey);
  if (!row) return null;
  return (row.circleAddress === want || (row.circleAddresses ?? []).includes(want)) ? true : null;
}

describe("a member who joins later is reachable from the person's other device", () => {
  let relay; let phone; let bea; let box;
  const nodes = [];

  /** A newcomer joins through the phone (the admin answering the redeem), and both bind as the shells do. */
  const joinThroughPhone = async (label) => {
    const n = await bootRealAgentNode(label, { agentOpts: { deviceLog: log() } });
    nodes.push(n);
    await connectNodesOverRelay([n], { relayUrl: relay.url });
    const { joined } = await joinExistingCircle(phone, n, { groupId: CIRCLE, handle: label });
    expect(joined?.error ?? null, JSON.stringify(joined)).toBe(null);
    await bindCircleAddresses([n], CIRCLE);
    await bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE });
    return n;
  };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: log() } });
    bea = await bootRealAgentNode('bea', { agentOpts: { deviceLog: log() } });
    nodes.push(phone, bea);
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await createCircle(phone, { groupId: CIRCLE, name: 'Thuis' });
    const joined = await joinExistingCircle(phone, bea, { groupId: CIRCLE, handle: 'bea' });
    expect(joined.joined?.error ?? null).toBe(null);
    await bindCircleAddresses([phone, bea], CIRCLE);
    await Promise.all([phone, bea].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));

    // the box, enrolled through the real offer, takes the circle as the enrol consume does
    const built = await phone.agent.callSkill('household', 'buildEnrollOffer', {});
    expect(built.ok, JSON.stringify(built)).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('box-pre', { agentOpts: { ...vaults, enrollOfferStorage: storage } });
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'box' })).ok).toBe(true);
    await teardown(pre);
    box = await bootRealAgentNode('box', { agentOpts: { ...vaults, deviceLog: log() } });
    nodes.push(box);
    await connectNodesOverRelay([box], { relayUrl: relay.url });
    await bindCircleAddresses([box], CIRCLE);
    const consumed = await consumeEnrollOffer({
      agent: box.agent, callSkill: (a, o, x) => box.agent.callSkill(a, o, x),
      sendPeerMessage: (to, p, o) => box.agent.sendPeerMessage(to, p, o), storage,
    });
    expect(consumed.circles?.find((c) => c.circleId === CIRCLE)?.ok, JSON.stringify(consumed)).toBe(true);
    await bindCircleAddressKeysFor({ agent: box.agent, circleId: CIRCLE });
    expect(await until(() => holdsAddressOf(box, bea), { timeout: 15000, step: 200 }), 'the box never held Bea (the seed at enrol)').toBe(true);
  }, 180_000);

  afterAll(async () => {
    await teardown(...nodes);
    await relay?.close?.();
  });

  it('Carl joins through the phone: the box holds his per-circle address, and his circle line lands there', async () => {
    const carl = await joinThroughPhone('carl');
    expect(await until(() => holdsAddressOf(box, carl), { timeout: 15000, step: 200 }), 'the box never learned Carl\'s address').toBe(true);
    const sent = await sendCircleChat(carl, { groupId: CIRCLE, msgId: 'carl-1', text: 'hallo allemaal' });
    expect(sent?.error ?? null, JSON.stringify(sent)).toBe(null);
    const onBox = await until(() => (textsIn(box, CIRCLE).includes('hallo allemaal') ? true : null), { timeout: 20000, step: 200 });
    expect(onBox, 'Carl\'s line never landed on the box').toBe(true);
  }, 120_000);

  it('Dana joins while the box is OFF: the box learns her address once it is back', async () => {
    await box.agent.sa.relay.disconnect();
    const dana = await joinThroughPhone('dana');
    expect(await holdsAddressOf(box, dana), 'the box learned it while off: this case proves nothing').toBe(null);
    await box.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => box._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([box], CIRCLE);
    expect(await until(() => holdsAddressOf(box, dana), { timeout: 30000, step: 200 }), 'the box never learned Dana\'s address after it came back').toBe(true);
  }, 120_000);
});
