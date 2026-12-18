/**
 * WHERE A PRODUCER WITHOUT A KEY FILE GETS THE CIRCLE'S KEY: from this device's key lane; it makes a first key only when
 * the lane answered and holds nothing. While the lane has not answered (a restored phone) there is no producer yet, and
 * a key that is there is not rotated; a new version is above every one the file or the lane holds.
 */
import { describe, it, expect } from 'vitest';
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { PodClient, generateKeypair, generateGroupKey, buildKeyEvent, makeOpener } from '@onderling/pod-client';
import { createCirclePodProducer, followRestoreAnswers } from '../src/v2/circlePodProducer.js';
import { createKeyEventStore } from '../src/v2/keyEventStore.js';
import { keyLaneOf } from '../src/v2/keyRail.js';

const vaultOf = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };
const own = generateKeypair(); const bea = generateKeypair(); const lost = generateKeypair();
const keys = [generateGroupKey(), generateGroupKey()];
const event = (version, recipients = [lost, own, bea]) => buildKeyEvent({ groupId: 'c1', version, groupKey: keys[version - 1], recipients: recipients.map((k) => k.publicKey) });
const build = ({ events = [], answered = true, pod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'd' }), vault = vaultOf(), ...opts } = {}) => createCirclePodProducer({
  circleId: 'c1', storagePosture: 'p2', vault, generateKeypair, sealingKeyPair: own,
  makePodClient: () => new PodClient({ podRoot: 'pseudo-pod://d/', auth: { getAuthHeaders: async () => ({}) }, pseudoPod: pod }), circleRootUri: 'pseudo-pod://d/circles/c1',
  mayEstablish: () => true, keyLane: { events: async () => events, answered: async () => (typeof answered === 'function' ? answered() : answered) }, ...opts,
});
const file = (p) => p.controlAgent.keyStore.read();

describe('a producer that finds no key file', () => {
  it('takes the key from the lane, and its controller key is let in by the own address key, history too', async () => {
    const p = await build({ events: [event(1), event(2)] });
    const f = await file(p);
    expect([f.version, f.history.map((h) => h.version)]).toEqual([2, [1]]);
    expect([f.history[0], f].map((v) => makeOpener(bea.privateKey)(v.sealed))).toEqual(keys);
    expect(f.recipients).toContain(p.controllerPublicKey);
    expect(f.history[0].recipients).toContain(p.controllerPublicKey);
  });

  it('makes the first key only when the lane answered and holds nothing', async () => {
    expect((await file(await build())).version).toBe(1);
    await expect(build({ answered: false })).rejects.toMatchObject({ code: 'ESTABLISH_NOT_KNOWN' });
    await expect(build({ answered: () => { throw new Error('no answer'); } })).rejects.toMatchObject({ code: 'ESTABLISH_NOT_KNOWN' });
    await expect(build({ events: [event(1)], answered: false }), 'part of the lane is no answer').rejects.toMatchObject({ code: 'ESTABLISH_NOT_KNOWN' });
  });

  it('a lane that answered while the store is still being filled: the key is read from the lane, none is made', async () => {
    // a catch-up says "answered" right after it started the store's refresh, which is slow: the store is empty then
    const store = createKeyEventStore();
    const rail = { readVerifiedBodies: async () => ({ bodies: [event(1), event(2)].map((e, i) => ({ kind: i ? 'key-rotate' : 'key-establish', hash: `h${i}`, parentHash: i ? 'h0' : null, author: 'olga', payload: { event: e } })) }) };
    expect(store.list('c1')).toEqual([]);
    const p = await build({ keyLane: keyLaneOf({ circleId: 'c1', store, rail, mayChain: async () => true }) });
    expect((await file(p)).version).toBe(2);
    await expect(build({ keyLane: keyLaneOf({ circleId: 'c1', store: createKeyEventStore(), rail: { readVerifiedBodies: async () => { throw new Error('unreadable'); } }, mayChain: async () => true }) }), 'a lane that cannot be read is not an empty one').rejects.toThrow('unreadable');
  });

  it('a version the own address key does not open is taken as it is: the next rotation still goes above it', async () => {
    const p = await build({ events: [event(1), event(2, [lost, bea])] });
    const f = await file(p);
    expect(f.version).toBe(2);
    expect(f.recipients).not.toContain(p.controllerPublicKey);
    await p.controlAgent.revokeRecipient({ publicKey: bea.publicKey, policy: 'graceful' });
    expect((await file(p)).version).toBe(3);
  });
});

describe('a producer that has its key file', () => {
  it('does not wait for the lane to open, but changes no version until it answered', async () => {
    const pod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'd' });
    await build({ events: [event(1)], pod });
    let answered = false;
    const p = await build({ events: [event(1)], pod, answered: () => answered });
    await expect(p.controlAgent.revokeRecipient({ publicKey: bea.publicKey })).rejects.toMatchObject({ code: 'KEY_HISTORY_PENDING' });
    await expect(p.controlAgent.removeMember({ webId: 'bea', publicKeys: [bea.publicKey] })).rejects.toMatchObject({ code: 'KEY_HISTORY_PENDING' });
    expect((await file(p)).version).toBe(1);
    answered = true;
    await p.controlAgent.revokeRecipient({ publicKey: bea.publicKey });
    expect(await file(p)).toMatchObject({ version: 2 });
    expect((await file(p)).recipients).not.toContain(bea.publicKey);
  });

  it('a new version is above the highest the lane holds, not only above the file', async () => {
    const pod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'd' });
    const events = [event(1)];
    const p = await build({ events, pod });
    events.push(event(2));
    await p.controlAgent.revokeRecipient({ publicKey: bea.publicKey, policy: 'graceful' });
    expect((await file(p)).version).toBe(3);
  });

  it('on a pod that is not this device\'s, nothing is written', async () => {
    const pod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'd' });
    const before = await file(await build({ events: [event(1)], pod }));
    const p = await build({ events: [event(1)], pod, ownsRoot: false });
    expect(await file(p)).toEqual(before);
  });
});

describe('the answers of the restore hold', () => {
  it('build what waited, once more when an answer lands during a build, and run the round where a producer is', async () => {
    let tell; let builds = 0; let free; const rounds = [];
    followRestoreAnswers({
      onAnswer: (fn) => { tell = fn; }, build: async () => { builds += 1; if (builds === 1) await new Promise((r) => { free = r; }); },
      circles: () => ['c1', 'c2'], router: { audienceRound: async (c) => { rounds.push(c); } },
    });
    tell({ circleId: 'c1', lane: 'membership' });
    tell({ circleId: 'c1', lane: 'key-event' });
    free(); await new Promise((r) => setTimeout(r, 0));
    expect(builds).toBe(2);
    tell({ all: true });
    expect(rounds).toEqual(['c1', 'c1', 'c1', 'c2']);
  });
});
