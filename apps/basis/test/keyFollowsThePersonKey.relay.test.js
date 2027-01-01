/**
 * WHO HOLDS A SEALED CIRCLE'S KEY FOLLOWS THE MEMBER'S CURRENT PERSON KEY, on real agents. The announce door gives the
 * key only to an address the roster shows; one kept as waiting gets it from the key owner's round when the person key
 * that vouches for it folds; an address only an older person key vouched for (a lost device held that key too) leaves
 * the key once another address of the member stands, and a good device gets it back at its new word, with what it missed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Bootstrap, deriveCircleAddress, signCircleLinkFromSeed, signMemberProof, derivePersonKeySeed, deriveCircleSeed, b64encode } from '@onderling/core';
import { sealingPublicKeyFromNetworkKey, sealingKeyPairFromNetworkKey } from '@onderling/pod-client';
import { readableGroupKeys, readKeyChain, makeOpener } from '@onderling/pod-client/sealing';
import {
  bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, sealCircleViaProducer, teardown, until, bindCircleAddresses,
} from './support/pairRealAgents.js';
import { runKeyAudienceCheck } from '../src/v2/keyAudienceCheck.js';
import { leaveCircleLocally } from '../src/v2/circleMembershipHygiene.js';

describe('the key of a sealed circle follows the member\'s person key', () => {
  let O; let M; let G; let sealed; let phrase; let profileSeed; let base;

  beforeEach(async () => {
    [O, M] = await Promise.all([bootRealAgentNode('owner', { itemsLane: true }), bootRealAgentNode('member', { itemsLane: true })]);
    await connectNodesOverBus([O, M]);
    ({ groupId: G } = await createCircle(O, { name: 'Follows' }));
    await joinExistingCircle(O, M, { groupId: G, handle: 'em' });
    await bindCircleAddresses([O, M], G);
    sealed = await sealCircleViaProducer({ admin: O, members: [M], groupId: G });
    base = (await until(async () => (await rowOf())?.personKey ?? null, { timeout: 10_000, step: 100 })).version;
    phrase = (await M.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    profileSeed = Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default');
  }, 60_000);
  afterEach(async () => { await teardown(O, M); });

  const file = () => sealed.controlAgent.keyStore.read();
  const rowOf = async () => (await O.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === M.pubKey);
  // a round as the app runs one: through the owner's one-round-per-circle runner, so it waits for a round a landing started
  const round = () => O.circleControlAgentRouter.audienceRound(G);
  const holds = async (d) => (await file()).recipients.includes(d.key);
  /** A device of M's, by its own seed: its address here and its sealing key. */
  const device = (n) => { const seed = new Uint8Array(32).fill(n); const address = deriveCircleAddress(seed, G); return { seed, address, key: sealingPublicKeyFromNetworkKey(address) }; };
  const trueKey = (version) => ({ version, seed: derivePersonKeySeed(profileSeed, version) });
  /** M's phone tells the owner of a device's address (M's own, or another member's `who`), with a word by `personKey`. */
  const announce = async (d, personKey, who = M.pubKey) => O._routerRef.fn({
    from: M.agent.circleAddressFor(G), to: O.agent.circleAddressFor(G), ts: Date.now(),
    payload: { subtype: 'circle-address-announce', circleId: G, msgId: `a-${d.address}-${personKey.version}`, ts: Date.now(), announcements: [{
      memberWebid: who, circleId: G, circleAddress: d.address, circleAddressProof: signCircleLinkFromSeed(d.seed, G, G, d.address, who),
      memberProof: signMemberProof(personKey, G, d.address, who),
    }] },
  });
  /**
   * The owner's row for M proves the address M signs with NOW. A statement M signs from an address the owner's row does
   * not prove yet (a person-key change moves it on) is refused there as an unverifiable binding, and is not told
   * again: under load M's leave went out before the new address had folded at the owner, who then never saw M go.
   * (The row and the binding verifiers' read agree on it since the verifiers' read takes the address M said on the lane:
   * the case below where the owner misses M's live announce.)
   */
  const ownerProvesMyAddress = async () => {
    const mine = M.agent.circleAddressFor(G);
    const proved = await until(async () => (((await rowOf())?.circleAddresses ?? []).includes(mine) ? true : null), { timeout: 20_000, step: 100 });
    expect(proved, `the owner's row for M does not prove ${String(mine).slice(0, 12)}…, the address M signs with`).toBe(true);
  };
  /** M revokes some device, which moves its person key on; resolves once the owner has folded the new one. */
  const nextPersonKey = async (deviceId) => {
    const was = (await rowOf()).personKey.version;
    const r = await M.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId, circleIds: [G] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const now = await until(async () => { const v = (await rowOf())?.personKey?.version; return v > was ? v : null; }, { timeout: 20_000, step: 100 });
    expect(now, 'the owner folded the new person key').toBe(was + 1);
    // M's own phone stands at the new key before anything of M's is taken out
    expect(await until(async () => ((await rowOf())?.vouchedAddresses?.length ? true : null), { timeout: 20_000, step: 100 })).toBe(true);
    return now;
  };

  it('a made-up word at the next version gets no key, not now and not when that version folds', async () => {
    const x = device(77);
    await announce(x, { version: base + 1, seed: new Uint8Array(32).fill(3) });
    expect((await rowOf()).circleAddresses).not.toContain(x.address);
    expect(await holds(x), 'an address the roster does not show holds the key').toBe(false);
    await nextPersonKey('some-device');
    await round(); await round();
    expect(await holds(x)).toBe(false);
  }, 90_000);

  it('a true word at the next version waits without the key, and gets it when that version folds, with no other call', async () => {
    const x = device(78);
    await announce(x, trueKey(base + 1));
    expect(await holds(x), 'the waiting address holds the key').toBe(false);
    await nextPersonKey('some-device');
    expect(await until(async () => ((await holds(x)) ? true : null), { timeout: 20_000, step: 100 }), 'the round gave it the key').toBe(true);
    // the note is written just after the key file
    expect(await until(async () => sealed.keyHolders.of(x.key), { timeout: 20_000, step: 100 }), 'noted for the member').toBe(M.pubKey);
  }, 90_000);

  it('a device only the old person key vouched for leaves the key by itself; what it could read before stays', async () => {
    const x = device(79);
    await announce(x, trueKey(base));
    expect(await holds(x)).toBe(true);
    const before = (await file()).version;
    await nextPersonKey('lost-device-of-m');
    expect(await until(async () => ((await holds(x)) ? null : true), { timeout: 20_000, step: 100 }), 'it still holds the key').toBe(true);
    const f = await file();
    expect(f.version).toBeGreaterThan(before);
    expect(f.history.find((h) => h.version === before).recipients, 'the history is left as it was').toContain(x.key);
  }, 90_000);

  it('ten addresses a lost device planted all leave with the person key that moves on, with no other call: a member\'s, and the owner\'s own', async () => {
    const planted = Array.from({ length: 10 }, (_, i) => device(101 + i));
    for (const x of planted) await announce(x, trueKey(base));
    const held = async (all) => { const f = await file(); return all.filter((x) => f.recipients.includes(x.key)).length; };
    expect(await held(planted)).toBe(10);
    await nextPersonKey('lost-device-of-m');
    expect(await until(async () => ((await held(planted)) === 0 ? true : null), { timeout: 8_000, step: 100 }), `${await held(planted)} of the member's still hold the key`).toBe(true);

    const ownPhrase = (await O.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const ownSeed = Bootstrap.fromMnemonic(ownPhrase).deriveAgentSeed('default');
    const ownRow = async () => (await O.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === O.pubKey);
    const version = (await ownRow()).personKey.version;
    const onOwner = Array.from({ length: 10 }, (_, i) => device(121 + i));
    for (const x of onOwner) await announce(x, { version, seed: derivePersonKeySeed(ownSeed, version) }, O.pubKey);
    expect(await held(onOwner)).toBe(10);
    expect((await O.agent.callSkill('household', 'revokeDevice', { mnemonic: ownPhrase, deviceId: 'lost-device-of-o', circleIds: [G] }))?.ok).toBe(true);
    expect(await until(async () => ((await held(onOwner)) === 0 ? true : null), { timeout: 8_000, step: 100 }), `${await held(onOwner)} of the owner's still hold the key`).toBe(true);
  }, 90_000);

  it('an address the owner banned is not granted back by the round while the roster still shows it', async () => {
    const x = device(80);
    await announce(x, trueKey(base));
    expect(await holds(x)).toBe(true);
    await O.circleControlAgentRouter.revokeRecipient({ groupId: G, publicKey: x.key, policy: 'ban' });
    expect((await rowOf()).vouchedAddresses, 'no retirement has folded').toContain(x.address);
    await round();
    expect(await holds(x), 'the round gave a banned device the key back').toBe(false);
  }, 90_000);

  it('in a recipient-sealed circle too: the waiting address gets the key, and nothing is taken out there', async () => {
    O.circlePods.set(G, { ...sealed, storagePosture: 'p3' });
    const old = device(82); const x = device(83);
    await announce(old, trueKey(base));
    await announce(x, trueKey(base + 1));
    expect([await holds(old), await holds(x)]).toEqual([true, false]);
    await nextPersonKey('some-device');
    expect(await until(async () => ((await holds(x)) ? true : null), { timeout: 20_000, step: 100 })).toBe(true);
    expect((await rowOf()).droppedAddresses).toContain(old.address);
    expect(await holds(old), 'the round took a key out of a recipient-sealed circle').toBe(true);
  }, 90_000);

  /** The versions a device opens: from the key file, and from the key events as they reached M over the signed lane. */
  const opens = async (d) => {
    const pair = sealingKeyPairFromNetworkKey(b64encode(deriveCircleSeed(d.seed, G)));
    expect(pair.publicKey).toBe(d.key);
    const byLane = () => [...new Set(readKeyChain(M.keyEventStore.list(G), { groupId: G, opener: makeOpener(pair.privateKey) }).map((k) => k.version))].sort();
    return { byFile: readableGroupKeys(await file(), pair.privateKey).map((k) => k.version).sort(), byLane };
  };
  const everyVersion = async () => Array.from({ length: (await file()).version }, (_, i) => i + 1);

  for (const rotations of [1, 2]) {
    it(`a good second device, away through ${rotations} change(s) of the person key, reads all of it at its new word`, async () => {
      const b = device(81);
      await announce(b, trueKey(base));
      expect(await holds(b)).toBe(true);
      let at = base;
      for (let i = 0; i < rotations; i += 1) { at = await nextPersonKey(`lost-device-${i}`); await round(); await round(); }
      expect(await holds(b)).toBe(false);
      // it read up to where it left (under load the round that takes it out can come one version later), not what came after
      expect((await opens(b)).byFile[0]).toBe(1);
      expect((await opens(b)).byFile).not.toContain((await file()).version);
      // one more while it is away, made here: how many the rounds make depends on what lands together (an old address
      // that is dropped with the device goes in the same rotation, and its ban later makes no version)
      expect(await sealed.controlAgent.rotateAbove({ version: (await file()).version })).toBe(true);
      await announce(b, trueKey(at));
      const all = await everyVersion();
      expect(all.length, 'versions came and went while it was away').toBeGreaterThan(2);
      // every version there was when it came back. A round can make one more meanwhile, so never "as many as": and what is
      // missing is said as it stands at the end, beside what the lane brought M at all (sent, or sent and not openable)
      const missing = (has) => all.filter((v) => !has.includes(v));
      await until(async () => (missing((await opens(b)).byFile).length ? null : true), { timeout: 20_000, step: 100 });
      const { byFile, byLane } = await opens(b);
      expect(missing(byFile), `the key file opens ${byFile}, wanted ${all}`).toEqual([]);
      await until(() => (missing(byLane()).length ? null : true), { timeout: 20_000, step: 100 });
      const cameIn = M.keyEventStore.list(G).map((e) => e?.version);
      expect(missing(byLane()), `the key lane opens ${byLane()}, wanted ${all}; events at M ${cameIn}; the file is at ${(await file()).version}`).toEqual([]);
    }, 120_000);
  }

  // ONE ROUND OR TWO: a round that finds a retired address and a dropped one bans the first and then drops the second, two
  // rotations, and the version between them still has the device in it, its member being in. So what may not be handed over
  // is measured from what the device held when it was dropped, never from version 1.
  for (const together of [false, true]) it(`a member who left and joined again, unseen by the key: their device gets nothing of what was sealed while they were out (${together ? 'dropped in the round that also banned' : 'as the rounds come'})`, async () => {
    const b = device(84);
    await announce(b, trueKey(base));
    if (together) O.circlePods.delete(G);   // no round until both are there to find
    const at = await nextPersonKey('lost-device');
    if (together) {
      const both = await until(async () => { const r = await rowOf(); return r?.droppedAddresses?.includes(b.address) && r?.retiredAddresses?.length ? true : null; }, { timeout: 20_000, step: 100 });
      expect(both, 'a retired and a dropped address, both there to find').toBe(true);
      O.circlePods.set(G, sealed);
    }
    await round(); await round();
    const held = (await opens(b)).byFile;
    if (together) expect(held).toEqual([1, 2]);
    expect(await holds(b)).toBe(false);
    expect(sealed.keyHolders.droppedIn(b.key)?.person).toBe(M.pubKey);
    // M leaves and is let in again while this device has no producer: no key call hears either
    O.circlePods.delete(G);
    await ownerProvesMyAddress();   // the leave is signed from it: the owner must be able to check it
    expect((await leaveCircleLocally({ agent: M.agent, circleId: G }))?.ok ?? true).toBeTruthy();
    expect(await until(async () => ((await rowOf()) ? null : true), { timeout: 20_000, step: 100 }), 'the owner sees M gone').toBe(true);
    const back = await joinExistingCircle(O, M, { groupId: G, handle: 'em' });
    expect(back.joined?.ok, JSON.stringify(back.joined)).toBe(true);
    await until(async () => ((await rowOf())?.personKey?.version >= at ? true : null), { timeout: 20_000, step: 100 });
    O.circlePods.set(G, sealed);
    // the key as it stands at the return is theirs; what it does after that too (an old address banned only now)
    const nowAt = (await file()).version;
    await announce(b, trueKey((await rowOf()).personKey.version));
    await round(); await round();
    const { byFile } = await opens(b);
    expect(byFile.filter((v) => !held.includes(v) && v < nowAt), `it opens ${byFile} of ${nowAt}, and held ${held}`).toEqual([]);
    expect(await holds(b), 'the current key it does get').toBe(true);
  }, 120_000);

  it('the owner missed M\'s live announce of its next address: it learns it from the lane, and takes M\'s leave from it', async () => {
    // what M's device announces live does not reach the owner while its person key moves on (away, or its door not ready)
    const deliver = O._routerRef.fn; let missed = 0;
    O._routerRef.fn = (env) => {
      if (env?.payload?.subtype === 'circle-address-announce' && env.from !== O.agent.circleAddressFor(G)) { missed += 1; return undefined; }
      return deliver(env);
    };
    try { await nextPersonKey('lost-device'); } finally { O._routerRef.fn = deliver; }
    expect(missed, 'no live announce was sent to miss').toBeGreaterThan(0);
    await ownerProvesMyAddress();   // from the lane's address statement alone
    expect((await leaveCircleLocally({ agent: M.agent, circleId: G }))?.ok ?? true).toBeTruthy();
    expect(await until(async () => ((await rowOf()) ? null : true), { timeout: 20_000, step: 100 }), 'the owner refused M\'s leave from the address its own row shows').toBe(true);
  }, 90_000);

  it('…nor when two rounds overlap just after the return, one of them on rows from before the device\'s new word', async () => {
    const b = device(85);
    await announce(b, trueKey(base));
    const at = await nextPersonKey('lost-device');
    await round(); await round();
    const held = (await opens(b)).byFile;
    const missedOne = await sealed.controlAgent.rotateAbove({ version: (await file()).version });   // a version sealed while it is out
    expect(missedOne).toBe(true);
    expect(await sealed.controlAgent.rotateAbove({ version: (await file()).version })).toBe(true);   // …and the one they return to
    O.circlePods.delete(G);
    await ownerProvesMyAddress();   // the leave is signed from it: the owner must be able to check it
    expect((await leaveCircleLocally({ agent: M.agent, circleId: G }))?.ok ?? true).toBeTruthy();
    expect(await until(async () => ((await rowOf()) ? null : true), { timeout: 20_000, step: 100 }), 'the owner sees M gone').toBe(true);
    expect((await joinExistingCircle(O, M, { groupId: G, handle: 'em' })).joined?.ok).toBe(true);
    await until(async () => ((await rowOf())?.personKey?.version >= at ? true : null), { timeout: 20_000, step: 100 });
    const rowsBefore = await O.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G });
    expect(rowsBefore.members.find((m) => m.webid === M.pubKey).droppedAddresses, 'its old word is still the only one').toContain(b.address);
    O.circlePods.set(G, sealed);
    const nowAt = (await file()).version;   // the key as it stands at the return is theirs
    await announce(b, trueKey((await rowOf()).personKey.version));
    expect(await holds(b), 'the door gave it the current key').toBe(true);

    // round A reads those rows (a roster read is shared for a moment) and stands at its write while round B runs
    const ca = sealed.controlAgent; const write = ca.revokeRecipients; let stale = true; let overlapped = false;
    ca.revokeRecipients = async (a) => {
      if (!overlapped && a.publicKeys.includes(b.key)) { overlapped = true; stale = false; await round(); }
      return write.call(ca, a);
    };
    try {
      await runKeyAudienceCheck({ circleId: G, producer: sealed, callSkill: async (a, o, x) => {
        if (o === 'listGroupMembers' && stale) return rowsBefore;
        return O.agent.callSkill(a, o, x);
      } });
    } finally { ca.revokeRecipients = write; }
    expect(overlapped, 'the rounds overlapped').toBe(true);
    const { byFile } = await opens(b);
    expect(byFile.filter((v) => !held.includes(v) && v < nowAt), `it opens ${byFile} of ${nowAt}, and held ${held}`).toEqual([]);
    expect(await holds(b)).toBe(true);
  }, 120_000);

  it('a good device the door granted still gets what it missed when a round on rows from before its word takes it out again', async () => {
    const b = device(86);
    await announce(b, trueKey(base));
    const at = await nextPersonKey('lost-device');
    await round(); await round();
    expect(await holds(b)).toBe(false);
    expect(await sealed.controlAgent.rotateAbove({ version: (await file()).version })).toBe(true);   // a version it misses
    const missed = (await file()).version;
    const rowsBefore = await O.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G });
    expect(await sealed.controlAgent.rotateAbove({ version: missed })).toBe(true);
    // the door gives it the current key; no round of its own yet
    await sealed.controlAgent.grantRecipient({ publicKey: b.key });
    expect((await opens(b)).byFile).not.toContain(missed);
    await runKeyAudienceCheck({ circleId: G, producer: sealed, callSkill: async (a, o, x) => (o === 'listGroupMembers' ? rowsBefore : O.agent.callSkill(a, o, x)) });
    expect(await holds(b), 'taken out again').toBe(false);
    await announce(b, trueKey(at));
    await round(); await round();
    const { byFile } = await opens(b);
    expect(byFile, `it opens ${byFile}`).toContain(missed);
  }, 120_000);
});
