/**
 * A RESTORE TAKES UP THE POINTS ITS CIRCLES RIDE, ALSO WHERE THE PERSON IS ALONE (emulator walk 2026-12-25): a one-member
 * circle came back from the pod and said "No connection point: this message waits". The pod's copy and the recovery file
 * both name on each circle record the point it rides, but only the bootstrap offer took points up, and it was made for
 * circles with other members only: the pod's restore made none at all, the file's none for a circle the person is alone in.
 *
 *   pod   a restore pending, the pod's copy pulled at the sign-in: the points are stashed for the shell's consume, and the
 *         consume takes each up as its circle's (the shell's own `takeUpPoint`); a pull with no restore pending takes nothing
 *   file  the offer a file makes for a circle with nobody else in it carries its point
 *   code  a scanned or pasted offer never brings points into the stash: they are the restore's own to write
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createRegistryPodMedium } from '../src/v2/registryCarrier.js';
import { pendingEnrollOffer, consumeEnrollOffer, stashEnrollOffer, encodeEnrollOffer } from '../src/v2/enrollOffer.js';
import { bootstrapOfferFromRosters, bodyWithRosters } from '../src/v2/recoveryBootstrap.js';

function memoryPodSource(store = new Map()) {
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  return {
    store,
    async read(uri) { if (!store.has(uri)) throw notFound(); return { content: store.get(uri) }; },
    async write(uri, content) { store.set(uri, String(content)); return {}; },
    async delete(uri) { store.delete(uri); },
    async list() { return { entries: [...store.keys()] }; },
  };
}
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const CIRCLE = 'solokring';
const POINT = 'ws://relay.test:8787';
const boot = ({ vaults, pod, session, storage = null }) => createRealHouseholdAgent({
  seedHousehold: false, seedDemoData: false,
  ownerRootVault: vaults.owner, chatVault: vaults.chat, registryBackend: createMemoryBackend(),
  provisionRegistryMedium: async (strategy) => (session.on ? createRegistryPodMedium({ podSource: pod, strategy }) : null),
  ...(storage ? { enrollOfferStorage: storage } : {}),
});

async function aPodWithASoloCircleOnAPoint() {
  const anna = { owner: new VaultMemory(), chat: new VaultMemory() };
  const pod = memoryPodSource();
  const old = await boot({ vaults: anna, pod, session: { on: true } });
  await old.callSkill('pinboard', 'createGroupV2', { groupId: CIRCLE, name: 'Solokring', rules: { text: 'Solokring' } });
  await old.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: CIRCLE, handle: 'anna', address: 'relay:anna-solo', relays: [POINT] });
  const { mnemonic } = await old.callSkill('household', 'revealOwnerPhrase', {});
  await old.shutdown?.();
  return { anna, pod, mnemonic };
}
/** The phone after the phrase (a wiped one: new vaults), the pod not signed in yet; or, `pending: false`, the same
 *  phone started again after its restore was finished. */
async function theRestoredPhone({ anna, pod, mnemonic, pending = true }) {
  let vaults = anna;
  if (pending) {
    vaults = { owner: new VaultMemory(), chat: new VaultMemory() };
    const pre = await boot({ vaults, pod, session: { on: false } });
    expect((await pre.callSkill('household', 'restoreOwnerPhrase', { mnemonic })).ok).toBe(true);
    await pre.shutdown?.();
  }
  const storage = memStorage();
  const session = { on: false };
  const phone = await boot({ vaults, pod, session, storage });
  expect(phone.restorePending(), 'the restore left its note').toBe(pending);
  // the shells' order: "Finishing your restore" asks the status FIRST (it clears the note), the person then picks the pod
  if (pending) await phone.callSkill('household', 'restoreStatus', {});
  session.on = true;
  expect((await phone.callSkill('household', 'podSessionReady', {}))?.ok).toBe(true);
  return { phone, storage };
}

describe('a restore takes up the points its circles ride', () => {
  it('pod: the sign-in on a restore stashes the circle\'s point, and the shell\'s consume takes it up as that circle\'s', { timeout: 60_000 }, async () => {
    const { phone, storage } = await theRestoredPhone(await aPodWithASoloCircleOnAPoint());
    const offer = await pendingEnrollOffer(storage);
    expect(offer?.points, 'the pod brought the circle; its point must come with it').toEqual([{ url: POINT, circleId: CIRCLE }]);
    const takenUp = [];
    const r = await consumeEnrollOffer({
      agent: phone, callSkill: phone.callSkill, sendPeerMessage: async () => ({ ok: true }), storage,
      takeUpPoint: async (url, circleId) => { takenUp.push([url, circleId]); return { ok: true }; },
    });
    expect(takenUp).toEqual([[POINT, CIRCLE]]);
    expect(r.cleared, 'a points-only stash never stays behind as a device offer waiting').toBe(true);
    expect(await pendingEnrollOffer(storage)).toBeNull();
    await phone.shutdown?.();
  });

  it('pod: a pull with no restore pending takes nothing up (a device that rides its points already)', { timeout: 60_000 }, async () => {
    const { phone, storage } = await theRestoredPhone({ ...(await aPodWithASoloCircleOnAPoint()), pending: false });
    expect(await pendingEnrollOffer(storage)).toBeNull();
    await phone.shutdown?.();
  });

  it('file: the offer for a circle with nobody else in it carries the point; a persona\'s offer carries none', () => {
    const body = bodyWithRosters({ body: { agents: [] }, rosters: { [CIRCLE]: { rows: [], members: [{ webid: 'pk-anna', role: 'admin' }] } } });
    const memberships = { [CIRCLE]: { handle: 'anna', relays: [POINT] } };
    const made = bootstrapOfferFromRosters({ body, selfPubKey: 'pk-anna', memberships });
    expect(made?.points).toEqual([{ url: POINT, circleId: CIRCLE }]);
    expect(made?.circles).toBe(0);
    expect(bootstrapOfferFromRosters({ body, selfPubKey: 'pk-anna', memberships, persona: 'p-0123456789ab' })).toBeNull();
  });

  it('code: a scanned offer brings no points into the stash; the restore\'s own stash keeps them', async () => {
    const circle = { id: 'other', address: 'relay:bea', handle: 'bea' };
    const uri = encodeEnrollOffer({ circles: [circle], points: [{ url: 'ws://elsewhere.test', circleId: 'other' }] });
    const scanned = memStorage();
    expect((await stashEnrollOffer(scanned, uri)).ok).toBe(true);
    expect((await pendingEnrollOffer(scanned)).points).toEqual([]);
    const own = memStorage();
    await stashEnrollOffer(own, uri, { keepPoints: true });
    expect((await pendingEnrollOffer(own)).points).toEqual([{ url: 'ws://elsewhere.test', circleId: 'other' }]);
    const onlyPoints = encodeEnrollOffer({ points: [{ url: 'ws://elsewhere.test', circleId: 'other' }] });
    expect((await stashEnrollOffer(memStorage(), onlyPoints)).ok, 'a code of points alone is no offer').toBe(false);
  });
});
