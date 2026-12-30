/**
 * AN ADMIN'S MODERATION SIGNED BY A FORKED KEY COUNTS ONLY FROM BEFORE ITS FORK (docs/decisions.md 2026-12-06, a forked
 * key's acts on others). Yara is an admin; her circle key signs two statements off one parent on the membership lane
 * (a fork: a stolen key, or a restore). A removal of Xavi's note she signs AFTER that is refused on Xavi's device; one
 * the fork's parent names as before it (`payload.laneHeads`) is taken. A removal by a key that never forked is taken as
 * before. The judge reads the forks of the spine lanes only (membership and governance, signed by the person's point):
 * the items lane is any-device, so two full devices of one person signing items off one head is no fork there.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createCircleStores, memoryDataSource, wireStoreMirror } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { EventLog } from '../../src/eventLog.js';
import { makeItemsRail, makeItemsEmitter, makeItemsPeerHandler, routeItemsMirror, ITEMS_BROADCAST } from '../../src/v2/itemsRail.js';
import { makeMembershipRail } from '../../src/v2/membershipRail.js';
import { allManifests } from '../../src/v2/manifestSources.js';

const CIRCLE = 'circle:forked-moderation';
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setTimeout(r, 0)); };

async function device(ref, roster, wire, { identity = null } = {}) {
  const cid = identity ?? await AgentIdentity.generate(new VaultMemory());
  const eventLog = new EventLog({ initial: [], muted: [] });
  roster.find((m) => m.webid === ref).circleAddress = cid.pubKey;
  const callSkill = async (app, op) => (app === 'pinboard' && op === 'listGroupMembers' ? { members: roster.map((m) => ({ ...m })) } : {});
  let rail = null;
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry, makerFor: (c) => rail?.selfRefFor(c) ?? null });
  rail = makeItemsRail({
    eventLog, circleIdentityFor: async () => cid, myRef: ref, callSkill,
    storeFor: (c) => stores.getStore(c),
    // an address its person left still binds what landed before (the position rule, a stand-in here)
    verifyBinding: async ({ author, ref: r }) => roster.some((m) => m.webid === r && (m.circleAddress === author || (m.retiredAddresses ?? []).some((x) => x.address === author))),
    judge: { manifests: () => allManifests() },
    changedByOf: (type) => ({ note: 'author' })[type],
  });
  const emitter = makeItemsEmitter({ rail, fan: (circleId, statement) => wire.push({ from: ref, circleId, statement }) });
  const store = stores.getStore(CIRCLE);
  wireStoreMirror(store, routeItemsMirror({ circleId: CIRCLE, emitter }));
  const membership = makeMembershipRail({ eventLog, circleIdentityFor: async () => cid, myRef: ref, callSkill });
  return { ref, cid, store, rail, membership, receiver: makeItemsPeerHandler({ rail }) };
}
const deliver = async (wire, to) => {
  for (const w of wire.splice(0)) if (w.from !== to.ref) await to.receiver(null, { subtype: ITEMS_BROADCAST, circleId: w.circleId, event: w.statement });
  await settle();
};
/** Yara's key signs a membership statement, landed on `on`'s device (as a fan would land it). */
const yaraSays = async (yara, on, { parent = null, displayName, laneHeads = null }) => {
  const s = signSpine(yara.cid, { kind: 'member-props', circleId: CIRCLE, subject: yara.ref, parent,
    payload: { displayName, ...(laneHeads ? { laneHeads } : {}), authorRef: yara.ref } });
  const r = await on.membership.ingest(CIRCLE, s);
  expect(r?.ok, `the membership statement did not land: ${JSON.stringify(r)}`).toBe(true);
  return s.body.hash;
};

async function setup() {
  const roster = [{ webid: 'webid:xavi', role: 'member' }, { webid: 'webid:yara', role: 'admin' }];
  const wire = [];
  const xavi = await device('webid:xavi', roster, wire);
  const yara = await device('webid:yara', roster, wire);
  const note = await xavi.store.put({ type: 'note', text: 'mine', body: 'mine' }, { by: 'webid:xavi' });
  await settle(); await deliver(wire, yara);
  return { roster, wire, xavi, yara, note };
}

describe('an admin\'s removal of a member\'s note, by a key that forked', () => {
  it('signed after the fork: refused on the maker\'s device', async () => {
    const { wire, xavi, yara, note } = await setup();
    const p = await yaraSays(yara, xavi, { displayName: 'Y' });
    await yaraSays(yara, xavi, { parent: p, displayName: 'Y1' });
    await yaraSays(yara, xavi, { parent: p, displayName: 'Y2' });   // the fork
    await yara.store.delete(note.id);
    await settle(); await deliver(wire, xavi);
    expect(await xavi.store.get(note.id), 'a forked key removed another member\'s note after its fork').not.toBeNull();
  });

  it('named before the fork (the fork\'s parent lists it among its author\'s heads): taken', async () => {
    const { wire, xavi, yara, note } = await setup();
    await yara.store.delete(note.id);
    await settle();
    const removal = wire.find((w) => w.from === 'webid:yara')?.statement?.body?.hash;
    expect(removal, 'yara signed no removal').toBeTruthy();
    const p = await yaraSays(yara, xavi, { displayName: 'Y', laneHeads: [removal] });
    await yaraSays(yara, xavi, { parent: p, displayName: 'Y1' });
    await yaraSays(yara, xavi, { parent: p, displayName: 'Y2' });
    await deliver(wire, xavi);
    expect(await xavi.store.get(note.id)).toBeNull();
  });

  it('a key that never forked: taken, as before', async () => {
    const { wire, xavi, yara, note } = await setup();
    await yara.store.delete(note.id);
    await settle(); await deliver(wire, xavi);
    expect(await xavi.store.get(note.id)).toBeNull();
  });

  it('the membership rail names its author\'s items head by itself, so a real fork\'s parent places an earlier removal', async () => {
    const { wire, yara, note } = await setup();
    await yara.store.delete(note.id);
    await settle();
    const removal = wire.find((w) => w.from === 'webid:yara')?.statement?.body?.hash;
    const said = await yara.membership.append(CIRCLE, { kind: 'member-props', subject: yara.ref, payload: { displayName: 'Y' } });
    expect(said?.statement?.body?.payload?.laneHeads, 'the membership statement does not name her removal').toContain(removal);
  });

  it('two FULL devices of one admin post items at once (one shared circle key, one head): no fork, her moderation still counts', async () => {
    const { wire, xavi, yara, note } = await setup();
    const roster = [{ webid: 'webid:yara', role: 'admin' }];
    const laptop = await device('webid:yara', roster, wire, { identity: yara.cid });   // her second full device
    const [a, b] = await Promise.all([
      yara.store.put({ type: 'note', text: 'from the phone', body: 'p' }, { by: 'webid:yara' }),
      laptop.store.put({ type: 'note', text: 'from the laptop', body: 'l' }, { by: 'webid:yara' }),
    ]);
    await settle();
    const sent = wire.filter((w) => w.from === 'webid:yara').map((w) => w.statement.body);
    expect(sent.length, 'both devices signed').toBeGreaterThanOrEqual(2);
    expect(new Set(sent.map((x) => x.author)).size, 'one shared key').toBe(1);
    await deliver(wire, xavi);
    expect(await xavi.store.get(a.id)).not.toBeNull();
    expect(await xavi.store.get(b.id)).not.toBeNull();
    await yara.store.delete(note.id);
    await settle(); await deliver(wire, xavi);
    expect(await xavi.store.get(note.id), 'a multi-device admin lost her moderation').toBeNull();
  });
});

describe('an admin\'s removal of a member\'s note, by an address the admin left', () => {
  const left = async (named) => {
    const { roster, wire, xavi, yara, note } = await setup();
    await yara.store.delete(note.id);
    await settle();
    const removal = wire.find((w) => w.from === 'webid:yara')?.statement?.body?.hash;
    expect(removal, 'yara signed no removal').toBeTruthy();
    const upTo = await yaraSays(yara, xavi, { displayName: 'Y', laneHeads: named ? [removal] : null });
    Object.assign(roster.find((m) => m.webid === 'webid:yara'), { circleAddress: 'yara-next', retiredAddresses: [{ address: yara.cid.pubKey, atSeq: 99, upTo }] });
    await deliver(wire, xavi);
    return xavi.store.get(note.id);
  };
  it('not named where it stopped: it does not count', async () => { expect(await left(false)).not.toBeNull(); });
  it('named there: it counts', async () => { expect(await left(true)).toBeNull(); });
});
