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
import { checkKeyAudience } from '../src/v2/keyAudienceCheck.js';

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
  it('takes the key from the lane, history too, with nothing of its own beside the own address key', async () => {
    const p = await build({ events: [event(1), event(2)] });
    const f = await file(p);
    expect([f.version, f.history.map((h) => h.version)]).toEqual([2, [1]]);
    expect([f.history[0], f].map((v) => makeOpener(bea.privateKey)(v.sealed))).toEqual(keys);
    expect([f.recipients, f.history[0].recipients]).toEqual([event(1).recipients, event(1).recipients]);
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

  it('a version that does not list the own address is taken as it is, and this device changes nothing in it', async () => {
    const p = await build({ events: [event(1), event(2, [lost, bea])] });
    const f = await file(p);
    expect(f.version).toBe(2);
    expect(f.recipients).not.toContain(own.publicKey);
    await expect(p.controlAgent.revokeRecipient({ publicKey: bea.publicKey, policy: 'graceful' })).rejects.toMatchObject({ code: 'NOT_A_KEY_HOLDER' });
    expect(await file(p)).toEqual(f);
  });
});

describe('a saved copy of the key that cannot be put back', () => {
  /** A device that saved the circle's key at version 2, started on an empty store whose key file cannot be written `times` times. */
  const savedThen = async (times) => {
    const vault = vaultOf(); const events = [event(1), event(2)];
    await build({ events, vault });
    let left = times;
    const makePodClient = () => {
      const pc = new PodClient({ podRoot: 'pseudo-pod://d/', auth: { getAuthHeaders: async () => ({}) }, pseudoPod: createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'd' }) });
      const write = pc.write.bind(pc);
      pc.write = async (uri, ...a) => { if (String(uri).endsWith('/.keys/group.json') && left > 0) { left -= 1; throw Object.assign(new Error('503'), { status: 503 }); } return write(uri, ...a); };
      return pc;
    };
    return { vault, events, makePodClient, left: () => left };
  };

  it('makes no first key beside it: no producer yet, the copy stays, and the next ask puts it back', async () => {
    const { left, ...d } = await savedThen(1);
    const first = await build(d).then(async (p) => ({ version: (await file(p))?.version }), (e) => ({ code: e.code }));
    expect(left(), 'the write was tried and failed').toBe(0);
    expect(first).toEqual({ code: 'ESTABLISH_NOT_KNOWN' });
    const f = await file(await build(d));
    expect([f.version, f.history.map((h) => h.version)]).toEqual([2, [1]]);
    expect(makeOpener(own.privateKey)(f.sealed)).toBe(keys[1]);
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

describe('a key on the lane that the file does not hold', () => {
  const other = generateGroupKey();
  const late = (recipients, version = 1) => buildKeyEvent({ groupId: 'c1', version, groupKey: other, recipients: recipients.map((k) => k.publicKey) });
  const start = async () => { const events = [event(1)]; const p = await build({ events }); return { events, p }; };
  const run = (p, rows = [], status = {}) => checkKeyAudience({ circleId: 'c1', producer: p, storagePosture: 'p2', memberStatusOf: async (_c, w) => status[w] ?? null, rowsOf: async () => rows, keyOfAddress: (a) => a });
  const held = async (p) => { const f = await file(p); return [f, ...(f.history ?? [])].map((r) => makeOpener(own.privateKey)(r.sealed)); };

  it('is taken into the file when it reaches nobody who is out, once, and this controller is let in', async () => {
    const { events, p } = await start(); events.push(late([own, bea], 2));
    expect((await run(p)).counts).toMatchObject({ takenOver: 1, rotatedPast: 0 });
    expect(await file(p)).toMatchObject({ version: 2 });
    expect((await file(p)).recipients).toContain(own.publicKey);
    expect((await held(p))[0]).toBe(other);
    expect((await run(p)).counts).toMatchObject({ takenOver: 0, rotatedPast: 0 });
  });

  it('is rotated past when it reaches a key taken out here, or one noted for a person who is out', async () => {
    const a = await start(); await a.p.keyHolders.markTakenOut([bea.publicKey]); a.events.push(late([own, bea]));
    expect((await run(a.p)).counts).toMatchObject({ takenOver: 0, rotatedPast: 1 });
    expect((await file(a.p)).version).toBe(2);
    const b = await start(); await b.p.keyHolders.note(bea.publicKey, 'bea'); b.events.push(late([own, bea], 4));
    await run(b.p, [], { bea: 'out' });
    expect((await file(b.p)).version, 'above both').toBeGreaterThan(4);
    expect((await file(b.p)).recipients).not.toContain(bea.publicKey);
  });

  it('is taken when the one taken out is a member again, also when the roster knows it before the grant', async () => {
    const { events, p } = await start(); await p.keyHolders.markTakenOut([bea.publicKey]); events.push(late([own, bea], 2));
    expect((await run(p, [{ webid: 'bea', circleAddress: bea.publicKey }], { bea: 'in' })).counts).toMatchObject({ takenOver: 1, rotatedPast: 0 });
    await p.keyHolders.note(bea.publicKey, 'bea');
    expect(p.keyHolders.wasTakenOut(bea.publicKey), 'let in again, it leaves the list').toBe(false);
  });

  it('NAMED LIMIT: one that reaches a removed person\'s device nobody noted here is taken, as a holder another admin let in', async () => {
    const { events, p } = await start(); events.push(late([own, lost], 2));
    expect((await run(p)).counts).toMatchObject({ takenOver: 1, rotatedPast: 0 });
  });

  it('is left alone when this device cannot open it, and while the lane has not answered', async () => {
    const { events, p } = await start(); events.push(late([bea], 2));
    expect((await run(p)).counts).toMatchObject({ takenOver: 0, rotatedPast: 0 });
    let answered = true; const q = await build({ events: [event(1)], answered: () => answered }); const lane = await q.keyLane.events();
    lane.push(late([own, bea], 2)); answered = false;
    expect((await run(q)).counts).toMatchObject({ takenOver: 0, rotatedPast: 0 });
  });

  it('the rotation past it leaves out who the late key does not reach, unless the roster has them standing', async () => {
    const x = generateKeypair(); const y = generateKeypair(); const z = generateKeypair();
    const { events, p } = await start();
    for (const k of [x, y, z]) await p.controlAgent.grantRecipient({ publicKey: k.publicKey });
    await p.controlAgent.revokeRecipient({ publicKey: x.publicKey }); await p.keyHolders.markTakenOut([x.publicKey]);
    events.push(late([own, bea, x], 2));   // another admin took y and z out; z stands on this device's roster
    expect((await run(p, [{ webid: 'zed', circleAddress: z.publicKey }], { zed: 'in' })).counts).toMatchObject({ rotatedPast: 1 });
    const f = await file(p);
    expect([x, y, z, bea, own].map((k) => f.recipients.includes(k.publicKey))).toEqual([false, false, true, true, true]);
    expect(f.recipients).toContain(own.publicKey);
  });

  it('THE BRAKE: two admins whose rosters go on disagreeing stop after a few, and go on after the window', async () => {
    const x = generateKeypair(); const y = generateKeypair(); const lane = [event(1, [own, x, y])]; let t = 1_000_000;
    // one lane, two key files; each took out the device the other's roster still has standing
    const sink = { append: (e) => { lane.push(e); } };
    const opts = { events: lane, keyEventLog: sink, rotatePast: { max: 3, windowMs: 1000, now: () => t } };
    const a = await build(opts); const b = await build(opts);
    for (const [p, k] of [[a, x], [b, y]]) { await p.controlAgent.revokeRecipient({ publicKey: k.publicKey }); await p.keyHolders.markTakenOut([k.publicKey]); }
    const rounds = async (n) => { let past = 0; for (let i = 0; i < n; i += 1) { past += (await run(a, [{ webid: 'yan', circleAddress: y.publicKey }])).counts.rotatedPast; past += (await run(b, [{ webid: 'xan', circleAddress: x.publicKey }])).counts.rotatedPast; } return past; };
    expect(await rounds(15), 'at most three each').toBeLessThanOrEqual(6);
    const braked = (await file(a)).version;
    expect(await rounds(5)).toBe(0);
    expect((await run(a, [{ webid: 'yan', circleAddress: y.publicKey }])).counts.rotatedPast + (await file(a)).version).toBe(braked);
    t += 1001;
    expect(await rounds(1), 'after the window').toBeGreaterThan(0);
  });

  it('AN ADMIN WHO WAS DEMOTED keeps a key file: their device rotates past nothing, and follows the circle\'s key', async () => {
    let admin = true; const events = [event(1)]; const p = await build({ events, mayEstablish: () => admin });
    await p.keyHolders.markTakenOut([bea.publicKey]); events.push(late([own, bea], 2)); admin = false;
    expect((await run(p)).counts).toMatchObject({ rotatedPast: 0, takenOver: 1 });
    expect((await held(p))[0]).toBe(other);
    admin = true; const ev = [event(1)]; const r = await build({ events: ev, mayEstablish: () => admin });
    await r.keyHolders.markTakenOut([bea.publicKey]); ev.push(late([own, bea], 2)); admin = null;
    expect((await run(r)).counts, 'cannot tell: nothing').toMatchObject({ rotatedPast: 0, takenOver: 0 });
  });
});

// ANOTHER ADMIN'S DEVICE, in a circle without a pod: it grants too, and has no note of an address somebody else left. The
// records it does have are signed: the old address handed over to the new one, and the new one rotated the key without it.
describe('an address its own person left, on another admin\'s device', () => {
  const next = generateKeypair(); const third = generateKeypair(); const other = generateGroupKey();
  const rotated = (to) => buildKeyEvent({ groupId: 'c1', version: 2, groupKey: other, recipients: to.map((k) => k.publicKey) });
  /** This admin holds version 1 with the old address in it; then version 2 comes by the lane, signed by `by`. */
  const seen = async ({ moved, by, to, vouched = [lost, next] }) => {
    const events = [event(1, [lost, own])]; const rotations = [];
    const p = await build({ keyLane: { events: async () => events, answered: async () => true, rotations: async () => rotations } });
    events.push(rotated(to)); rotations.push({ by: by.publicKey, recipients: to.map((k) => k.publicKey) });
    const rows = [{ webid: 'anna', circleAddress: next.publicKey, vouchedAddresses: vouched.map((k) => k.publicKey), movedAddresses: moved.map(([a, b]) => ({ from: a.publicKey, to: b.publicKey })) }];
    const round = () => checkKeyAudience({ circleId: 'c1', producer: p, storagePosture: 'p2', memberStatusOf: async () => 'in', rowsOf: async () => rows, keyOfAddress: (a) => a });
    await round(); await round();
    const f = await file(p);
    return { p, holds: (k) => f.recipients.includes(k.publicKey), version: f.version };
  };

  it('left out by the address it handed over to: it never gets the key back, not at the door either', async () => {
    const s = await seen({ moved: [[lost, next]], by: next, to: [own, next] });
    expect([s.version, s.holds(next), s.holds(lost)]).toEqual([2, true, false]);
    expect(s.p.keyHolders.isBanned(lost.publicKey), 'the door asks the same list').toBe(true);
  });

  it('…also when it handed over twice before the key moved', async () => {
    const s = await seen({ moved: [[lost, next], [next, third]], by: third, to: [own, third], vouched: [lost, third] });
    expect([s.holds(third), s.holds(lost)]).toEqual([true, false]);
  });

  it('THE ATTACK: the lost phone signs a rotation without the new address; the new one keeps its key', async () => {
    const s = await seen({ moved: [[lost, next]], by: lost, to: [own, lost] });
    expect([s.holds(next), s.p.keyHolders.isBanned(next.publicKey)]).toEqual([true, false]);
  });

  it('…nor by an address it made up and handed over to itself', async () => {
    const s = await seen({ moved: [[lost, next], [lost, third]], by: third, to: [own, lost, third] });
    expect([s.holds(next), s.p.keyHolders.isBanned(next.publicKey)]).toEqual([true, false]);
  });

  it('a rotation somebody else signed, or a member who did not move: the address is granted as before', async () => {
    expect((await seen({ moved: [[lost, next]], by: bea, to: [own, next] })).holds(lost)).toBe(true);
    expect((await seen({ moved: [], by: next, to: [own, next] })).holds(lost)).toBe(true);
  });
});
