/**
 * EVERY KIND OF ASKER, at the address of the circle and at the person's own: whose catch-up request is answered.
 *   answered   a member, also right after their address moved; a device of the person's own; a joiner, once the member
 *              asked has read the join (no restart)
 *   refused    a member who was removed, an address that was retired, a device of the person's that was retired
 * Each refused asker is seen answered first, on the same road, and each refused ask is seen to ARRIVE (at the app, or
 * turned away at the circle address's door), so a silence means refused and not unreachable. A removed member's own app
 * gives its address up; here it keeps it, as a changed app would (adversaryNode.js).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { asAdversary } from './support/adversaryNode.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';

const LANES = ['chat', 'membership', 'key', 'items', 'governance'];
const ALL = LANES.map((l) => `circle-${l}`).sort();
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const opts = () => ({ agentOpts: { allowAddressFallback: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });

/** Ask every lane of `circleId` at `to`, speaking as `as`; the lanes answered back to `node`. */
async function answersTo(node, server, { to, as = null, asPerson = false, circleId }, { ms = 12_000 } = {}) {
  const got = new Set();
  const was = node._routerRef.fn;
  node._routerRef.fn = (env) => {
    const m = /^(circle-[a-z]+)-catchup-(batch|offer)$/.exec(env?.payload?.subtype ?? '');
    if (m && env.payload.circleId === circleId && [server.agent.circleAddressFor(circleId), server.pubKey, server.agent.persona('default').enrolledDevice?.record?.pubKey].includes(env.from) && (!as || !env.to || env.to === as)) got.add(m[1]);
    return was?.(env);
  };
  const send = (payload) => (asPerson ? node.agent.sendPeerMessage(to, payload, { asPerson: true }) : node.agent.sa.peer.sendTo(to, payload, { sendAs: as }));
  for (const lane of LANES) Promise.resolve(send({ subtype: `circle-${lane}-catchup-request`, circleId, answerEmpty: true, asker: `t${Math.random()}` })).catch(() => { /* an address that answers no greeting: no answer either */ });
  await until(() => (got.size === LANES.length ? true : null), { timeout: ms, step: 100 });
  node._routerRef.fn = was;
  return [...got].sort();
}

/** Ask as `answersTo`, of someone who must not be answered: nothing came back, and the ask had arrived. */
async function refuses(node, server, ask, why) {
  const turnedAway = () => { const d = server.agent.circleSenderAuthorization(); return d.refusedStrangers + d.refusedCanonicalSigners + d.unknownRosterRefusals; };
  const before = turnedAway(); let arrived = 0;
  const was = server._routerRef.fn;
  server._routerRef.fn = (env) => { if (/-catchup-request$/.test(env?.payload?.subtype ?? '') && env.payload.circleId === ask.circleId) arrived += 1; return was?.(env); };
  const got = await answersTo(node, server, ask, { ms: 4000 });
  server._routerRef.fn = was;
  expect(got, why).toEqual([]);
  expect(arrived + turnedAway() - before, `${why}: the ask never arrived, so the silence says nothing`).toBeGreaterThan(0);
}

/** A removed member that keeps its address and the keys it knew (its own app gave both up). */
async function keepsItsAddress(node, server, circleId, remove) {
  const bad = asAdversary(node).adversary;
  expect(await bad.rememberCircle(circleId)).toBeGreaterThan(0);
  await remove();
  return () => bad.sendFromOldAddress({ circleId, envelope: { subtype: 'delivery-receipt', messageId: 'still-here' }, to: server.agent.circleAddressFor(circleId) }).catch(() => { /* refused at the door */ });
}

describe('members, a joiner and a removed member', () => {
  let relay; const nodes = [];
  let anne; let bea; let cas; let dirk; let circle;
  const addr = (n) => n.agent.circleAddressFor(circle);
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  it('a member is answered at both addresses, on every lane', async () => {
    relay = await startJourneyRelay();
    for (const l of ['a', 'b', 'c', 'd']) nodes.push(await bootRealAgentNode(`askers-${l}`, { ...opts(), itemsLane: true }));
    [anne, bea, cas, dirk] = nodes;
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
    ({ groupId: circle } = await pairCircle(anne, bea, { name: 'Thuis', handle: 'bea' }));
    await joinExistingCircle(anne, cas, { groupId: circle, handle: 'cas' });
    await bindCircleAddresses([anne, bea, cas], circle);
    await sendCircleChat(bea, { groupId: circle, msgId: 'l-1', text: 'hoi' });
    expect(await until(async () => ((await bea.agent.mayServeCircle(addr(cas), circle)) ? true : null), { timeout: 30_000, step: 200 }), 'Bea never read that Cas joined').toBe(true);
    for (const n of [anne, cas, dirk]) await n.agent.sa.peer.sendTo(bea.pubKey, { subtype: 'delivery-receipt', messageId: 'greeting' });   // two persons who met: the person address answers a greeting
    for (const to of [addr(bea), bea.pubKey]) expect(await answersTo(cas, bea, { to, as: addr(cas), circleId: circle })).toEqual(ALL);
  }, 180_000);

  it('a joiner the member has not read yet is answered once the join is read, without a restart', async () => {
    const hears = bea._routerRef.fn; const held = [];
    bea._routerRef.fn = (env) => (/membership|address-announce/.test(env?.payload?.subtype ?? '') && !/request$/.test(env.payload.subtype) ? (held.push(env), { refused: true }) : hears(env));
    await joinExistingCircle(anne, dirk, { groupId: circle, handle: 'dirk' });
    await bindCircleAddresses([dirk], circle);
    const readAlready = await bea.agent.mayServeCircle(addr(dirk), circle);
    const early = await answersTo(dirk, bea, { to: bea.pubKey, as: addr(dirk), circleId: circle }, { ms: 4000 });
    bea._routerRef.fn = hears;
    for (const env of held) await hears(env);
    expect(readAlready, 'Bea had read the join already').toBe(false);
    expect(early).toEqual([]);
    expect(await until(async () => ((await bea.agent.mayServeCircle(addr(dirk), circle)) ? true : null), { timeout: 30_000, step: 200 }), 'Bea never read the join').toBe(true);
    for (const to of [addr(bea), bea.pubKey]) expect(await answersTo(dirk, bea, { to, as: addr(dirk), circleId: circle })).toEqual(ALL);
  }, 180_000);

  it('right after a re-key: the new address is answered, the retired one is not', async () => {
    const before = addr(anne);
    const phrase = (await anne.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await anne.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [circle] }))?.ok).toBe(true);
    const now = addr(anne);
    expect(now).not.toBe(before);
    expect(await until(async () => ((await bea.agent.mayServeCircle(now, circle)) && !(await bea.agent.mayServeCircle(before, circle)) ? true : null), { timeout: 30_000, step: 200 }), 'Bea never moved Anne to the new address').toBe(true);
    for (const to of [addr(bea), bea.pubKey]) {
      expect(await answersTo(anne, bea, { to, as: now, circleId: circle })).toEqual(ALL);
      await refuses(anne, bea, { to, as: before, circleId: circle }, 'the retired address');
    }
  }, 180_000);

  it('a removed member is not answered any more', async () => {
    const was = addr(cas);
    const speakAgain = await keepsItsAddress(cas, bea, circle, () => anne.agent.callSkill('pinboard', 'removeMember', { groupId: circle, memberWebid: cas.agent.circleSelf?.(circle)?.webid ?? cas.pubKey }));
    expect(await until(async () => ((await bea.agent.mayServeCircle(was, circle)) ? null : true), { timeout: 30_000, step: 200 }), 'Bea never read the removal').toBe(true);
    await wait(1500);
    speakAgain(); await wait(1500);
    for (const to of [addr(bea), bea.pubKey]) for (const as of [was, cas.pubKey]) await refuses(cas, bea, { to, as, circleId: circle }, `asked at ${to === bea.pubKey ? 'the person' : 'the circle'} address as ${as === was ? 'the circle self' : 'the person'}`);
  }, 180_000);
});

describe('a circle of two', () => {
  let relay; const nodes = [];
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  it('the only other member, removed, is not answered any more; who joins after that is', async () => {
    relay = await startJourneyRelay();
    for (const l of ['anne', 'bea', 'cas']) nodes.push(await bootRealAgentNode(`two-${l}`, { ...opts(), itemsLane: true }));
    const [anne, bea, cas] = nodes;
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
    const { groupId: circle } = await pairCircle(anne, bea, { name: 'Samen', handle: 'bea' });
    await bindCircleAddresses([anne, bea], circle);
    await sendCircleChat(anne, { groupId: circle, msgId: 'two-1', text: 'hoi' });
    const addr = (n) => n.agent.circleAddressFor(circle);
    for (const n of [bea, cas]) await n.agent.sa.peer.sendTo(anne.pubKey, { subtype: 'delivery-receipt', messageId: 'greeting' });
    const was = addr(bea);
    for (const to of [addr(anne), anne.pubKey]) expect(await answersTo(bea, anne, { to, as: was, circleId: circle })).toEqual(ALL);

    const speakAgain = await keepsItsAddress(bea, anne, circle, () => anne.agent.callSkill('pinboard', 'removeMember', { groupId: circle, memberWebid: bea.agent.circleSelf?.(circle)?.webid ?? bea.pubKey }));
    expect(await until(async () => ((((await anne.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circle }))?.members ?? []).length === 1) ? true : null), { timeout: 30_000, step: 200 }), 'the roster still lists Bea').toBe(true);
    await wait(1500);
    speakAgain(); await wait(1500);
    for (const to of [addr(anne), anne.pubKey]) for (const as of [was, bea.pubKey]) await refuses(bea, anne, { to, as, circleId: circle }, `asked at ${to === anne.pubKey ? 'the person' : 'the circle'} address as ${as === was ? 'the circle self' : 'the person'}`);

    await joinExistingCircle(anne, cas, { groupId: circle, handle: 'cas' });
    await bindCircleAddresses([cas], circle);
    expect(await until(async () => ((await anne.agent.mayServeCircle(addr(cas), circle)) ? true : null), { timeout: 30_000, step: 200 }), 'Anne never read that Cas joined').toBe(true);
    for (const to of [addr(anne), anne.pubKey]) expect(await answersTo(cas, anne, { to, as: addr(cas), circleId: circle })).toEqual(ALL);
  }, 240_000);
});

describe('a device of the person\'s own', () => {
  let relay; const nodes = [];
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  it('just enrolled it is answered; retired it is not', async () => {
    relay = await startJourneyRelay();
    const phone = await bootRealAgentNode('own-phone', { ...opts(), itemsLane: true }); nodes.push(phone);
    await connectNodesOverRelay([phone], { relayUrl: relay.url });
    const { groupId: circle } = await createCircle(phone, { name: 'Thuis' });
    await bindCircleAddresses([phone], circle);
    const m = new Map(); const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
    expect((await stashEnrollOffer(storage, (await phone.agent.callSkill('household', 'buildEnrollOffer', {})).uri)).ok).toBe(true);
    const vaults = { ...opts().agentOpts, enrollOfferStorage: storage };
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const pre = await bootRealAgentNode('own-box-pre', { agentOpts: vaults });
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'box' })).ok).toBe(true);
    await teardown(pre);
    const box = await bootRealAgentNode('own-box', { itemsLane: true, agentOpts: vaults }); nodes.push(box);
    await box.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => box._routerRef.fn?.(env), awaitRelayReady: true });
    const consumed = await consumeEnrollOffer({
      agent: box.agent, callSkill: (a, o, x) => box.agent.callSkill(a, o, x), sendPeerMessage: (to, p, o) => box.agent.sendPeerMessage(to, p, o), storage,
      registerCirclePresence: (ids) => bindCircleAddresses([box], ...(ids ?? [circle])),
    });
    expect(consumed?.circles?.[0]?.ok, JSON.stringify(consumed)).toBe(true);
    const boxDevice = box.agent.persona('default').enrolledDevice?.record?.pubKey;
    const phoneDevice = phone.agent.persona('default').enrolledDevice?.record?.pubKey;
    expect(boxDevice && phoneDevice && boxDevice !== phoneDevice, 'two device addresses').toBe(true);
    for (const to of [phoneDevice, phone.pubKey]) expect(await answersTo(box, phone, { to, asPerson: true, circleId: circle }), `asked at ${to === phoneDevice ? 'the device' : 'the person'} address`).toEqual(ALL);

    const revoked = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: box.agent.persona('default').enrolledDevice?.deviceId });
    expect(revoked?.ok, JSON.stringify(revoked)).toBe(true);
    expect(await until(async () => ((await phone.agent.mayServeCircle(boxDevice, circle)) ? null : true), { timeout: 30_000, step: 250 }), 'the retired device stayed a device of mine').toBe(true);
    await wait(500);
    // the phone answers no greeting of a retired device, so its asks stay with it: the rule is asked as well
    for (const key of [boxDevice, box.agent.circleAddressFor(circle), box.agent.personKey()?.pubKey].filter(Boolean)) {
      expect(await until(async () => ((await phone.agent.mayServeCircle(key, circle)) ? null : true), { timeout: 10_000, step: 200 }), `the rule still serves ${key}`).toBe(true);
    }
    for (const to of [phoneDevice, phone.pubKey, phone.agent.circleAddressFor(circle)]) {
      for (const who of [{ asPerson: true }, { as: box.agent.circleAddressFor(circle) }]) {
        expect(await answersTo(box, phone, { to, ...who, circleId: circle }, { ms: 4000 }), `asked as ${Object.keys(who)}`).toEqual([]);
      }
    }
  }, 300_000);
});
