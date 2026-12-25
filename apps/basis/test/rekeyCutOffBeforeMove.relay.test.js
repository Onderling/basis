/**
 * A REVOKE CUT OFF BEFORE THIS DEVICE MOVED. The phone revokes the laptop. By the time its own address moves, every member
 * knows both facts: the next address, and that the old one is retired. So a phone that closes in between leaves nothing a
 * lost laptop can use, also when it never starts again; and when it does start, it finishes the move without the phrase,
 * before it signs anything. The cuts are made at the phone's own vault, by what is written there.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { signSpine, deriveCircleAddress, signCircleLinkFromSeed } from '@onderling/core';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { openSealed, newPod } from './support/restoredOwner.js';
import { enrolFull } from './support/enrolFull.js';
import { strategyFromKeyLog } from '../src/v2/keyEventStore.js';
import { CIRCLE_ROOT_VAULT_KEY } from '../src/core/agent/personaVault.js';
import { OWED_RETIREMENTS_KEY } from '../src/core/agent/owedRetirements.js';

const log = () => new EventLog({ initial: [], muted: [] });
const strategy = (node, G) => strategyFromKeyLog({ events: node.keyEventStore.list(G), groupId: G, posture: 'p2', privateKey: node.agent.circleSealingKeyPairFor(G).privateKey });
const opens = (node, G, text) => { try { return strategy(node, G).open(text); } catch { return null; } };
const seals = (node, G) => { try { return strategy(node, G).seal('daarna'); } catch { return null; } };

/** The phone's vault. `closeAt(when)`: the app closes at the write `when` names, before or after it is stored: that write,
 *  and every one after it, never comes back to the app that made it. */
function closingVault() {
  const vault = new VaultMemory(); const set = vault.set.bind(vault);
  let when = null; let closed = null;
  vault.set = async (k, v) => {
    if (closed) return new Promise(() => {});
    const at = when?.(k, v) ?? null;
    if (at === 'after') await set(k, v);
    if (at) { when = null; closed = true; vault.onClosed(); return new Promise(() => {}); }
    return set(k, v);
  };
  vault.closeAt = (w) => { when = w; return new Promise((res) => { vault.onClosed = () => res(true); }); };
  vault.reopen = () => { closed = null; };
  return vault;
}
/** The n-th write of one entry from here on (the values are sealed, so by name and count). */
const nth = (key, n, at) => { let seen = 0; return (k) => (k === key && (seen += 1) === n ? at : null); };
/** The slot is written twice in a re-key: the next root beside the present one, then the move. Closed just before the move. */
const beforeTheMove = () => nth(CIRCLE_ROOT_VAULT_KEY, 2, 'before');
/** What is owed is written before the first introduction and after each: closed right behind the first circle's. */
const afterOneIntroduction = () => nth(OWED_RETIREMENTS_KEY, 2, 'after');

/**
 * The phone (the one that signs), a box and a laptop of the same person, and Bea, an admin whose device grants too. The
 * phone revokes the laptop and is closed at `cut`. `justBefore` runs right before the revoke.
 */
async function cutOff({ cut, circles = 1, withBox = true, justBefore = async () => {} }) {
  const relay = await startJourneyRelay(); const nodes = [];
  const close = async () => { await teardown(...nodes).catch(() => {}); await relay.close?.(); };
  try {
    const disk = fs.mkdtempSync(path.join(os.tmpdir(), 'rekey-before-'));
    const chatVault = closingVault();
    const stays = {
      ownerRootVault: new VaultMemory(), chatVault, registryBackend: createMemoryBackend(), deviceLog: log(),
      pinboardPersistDb: { path: path.join(disk, 'pinboard-state.json') }, householdPersistDb: { path: path.join(disk, 'household-state.json') },
    };
    const phone = await bootRealAgentNode('phone', { agentOpts: stays }); nodes.push(phone);
    const bea = await bootRealAgentNode('bea', { agentOpts: { deviceLog: log() } }); nodes.push(bea);
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    const Gs = [];
    for (let i = 0; i < circles; i += 1) {
      const { groupId } = await createCircle(phone, { name: `Huis ${i}` }); Gs.push(groupId);
      await joinExistingCircle(phone, bea, { groupId, handle: 'bea' });
      await bindCircleAddresses([phone, bea], groupId);
    }
    const G = Gs[0];
    const vault = new VaultMemory();
    await openSealed(phone, G, { vault, pod: newPod() });
    expect(await until(() => (bea.keyEventStore.list(G).length ? true : null), { timeout: 30_000, step: 50 })).toBe(true);
    expect((await phone.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: bea.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
    const rowAt = async (node, c = G) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: c })).members.find((m) => m.webid === phone.pubKey);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const box = withBox ? await enrolFull({ A: phone, label: 'box', relay, circle: G, phrase }) : null; if (box) nodes.push(box);
    const laptop = await enrolFull({ A: phone, label: 'laptop', relay, circle: G, phrase }); nodes.push(laptop);
    const old = Object.fromEntries(Gs.map((c) => [c, phone.agent.circleAddressFor(c)]));
    expect(laptop.agent.circleAddressFor(G), 'the laptop stands at the same address').toBe(old[G]);
    await openSealed(bea, G, { vault: new VaultMemory(), pod: newPod() });
    const retiredAt = async (node, c = G) => !!(await rowAt(node, c))?.retiredAddresses?.some((r) => r.address === old[c]);
    await justBefore({ box, G, phone });
    const closed = chatVault.closeAt(cut());
    phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptop.agent.persona('default').enrolledDevice?.deviceId, circleIds: Gs }).catch(() => {});
    expect(await Promise.race([closed, new Promise((res) => { setTimeout(() => res(false), 90_000); })]), 'the phone closed at the cut').toBe(true);
    expect(phone.agent.circleAddressFor(G), 'the phone has not moved').toBe(old[G]);
    await teardown(phone);

    const start = async () => {
      chatVault.reopen();
      const again = await bootRealAgentNode('phone-again', { agentOpts: stays }); nodes.push(again);
      return again;
    };
    const connect = async (again) => {
      await again.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => again._routerRef.fn?.(env), awaitRelayReady: true });
      for (const c of Gs) await bindCircleAddresses([again], c);
      await openSealed(again, G, { vault, pod: newPod() });
      for (const c of Gs) again.pullLanes?.(c);
    };
    /** Whoever of `stay` seals now, all of them read it, and the laptop does not. */
    const readsWithoutLaptop = async (stay, timeout = 45_000) => {
      const ok = await until(() => {
        const texts = stay.map((n) => seals(n, G));
        return texts.every((t) => t && stay.every((n) => opens(n, G, t) === 'daarna') && opens(laptop, G, t) === null) ? true : null;
      }, { timeout, step: 300 });
      const seen = () => stay.concat(laptop).map((n, i) => `${i === stay.length ? 'laptop' : i}: ${n.keyEventStore.list(G).map((e) => `v${e.version}${(() => { try { return strategyFromKeyLog({ events: [e], groupId: G, posture: 'p2', privateKey: n.agent.circleSealingKeyPairFor(G).privateKey }).seal('x') ? '+' : '-'; } catch { return '-'; } })()}`).join(' ')}`).join(' | ');
      expect(ok, `everyone who stays reads the others, the laptop none of it: ${seen()}`).toBe(true);
    };
    return { relay, nodes, G, Gs, bea, box, laptop, old, rowAt, retiredAt, start, connect, readsWithoutLaptop, close, phone };
  } catch (err) { await close(); throw err; }
}
const soon = (fn, timeout = 45_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 200 });

describe('a revoke cut off before the phone moved', () => {
  it('THE PHONE NEVER STARTS AGAIN: the old address is retired at Bea, the box stands at the next one, and Bea\'s device takes the laptop out of the key', async () => {
    const c = await cutOff({ cut: beforeTheMove });
    try {
      const { bea, box, G, old } = c;
      expect(await soon(() => c.retiredAt(bea)), 'the old address is retired at Bea').toBe(true);
      expect(await soon(() => box.agent.circleAddressFor(G) !== old[G]), 'the box took the next root').toBe(true);
      const next = box.agent.circleAddressFor(G);
      const row = await c.rowAt(bea);
      expect([row.circleAddress, row.circleAddresses, row.vouchedAddresses], 'the person is at the next address only, and their person key stands for it').toEqual([next, [next], [next]]);
      await c.readsWithoutLaptop([bea, box]);
    } finally { await c.close(); }
  }, 400_000);

  it('the phone starts again: it moves before it is connected, and the person is whole', async () => {
    const c = await cutOff({ cut: beforeTheMove });
    try {
      const { bea, box, G, old } = c;
      const again = await c.start();
      const now = again.agent.circleAddressFor(G);
      expect(now, 'the start finished the move by itself').not.toBe(old[G]);
      await c.connect(again);
      expect(await soon(() => box.agent.circleAddressFor(G) === now), 'the box stands where the phone does').toBe(true);
      expect(await soon(() => c.retiredAt(bea))).toBe(true);
      await c.readsWithoutLaptop([again, box, bea]);
      // …and it posts as the person: its own act counts at Bea
      expect((await again.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: bea.pubKey, role: 'member' }))?.error ?? null).toBeNull();
      expect(await soon(async () => (await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === bea.pubKey)?.role === 'member'), 'what the phone signs from the next address counts').toBe(true);
    } finally { await c.close(); }
  }, 400_000);

  it('TWO CIRCLES, closed between their introductions: the start moves both, and the one nobody was told in is told', async () => {
    const c = await cutOff({ cut: afterOneIntroduction, circles: 2, withBox: false });
    try {
      const { bea, Gs, old } = c;
      expect(await Promise.all(Gs.map((g) => c.retiredAt(bea, g))), 'nothing is retired yet').toEqual([false, false]);
      const again = await c.start(); await c.connect(again);
      for (const g of Gs) {
        const now = again.agent.circleAddressFor(g);
        expect(now).not.toBe(old[g]);
        expect(await soon(() => c.retiredAt(bea, g)), `the old address is retired in ${g}`).toBe(true);
        expect((await c.rowAt(bea, g)).circleAddresses).toEqual([now]);
      }
    } finally { await c.close(); }
  }, 400_000);

  it('THE LAPTOP FORKS THE OLD KEY, off the introduction and beside it: the retirement stands, and nothing it signed counts', async () => {
    for (const beside of [false, true]) {
      const c = await cutOff({ cut: beforeTheMove, withBox: false });
      try {
        const { bea, laptop, G, old, phone } = c;
        expect(await soon(() => c.retiredAt(bea))).toBe(true);
        const row = await c.rowAt(bea);
        const lane = () => bea.agent.membershipRail.storedStatements(G).map((s) => s.body);
        const intro = lane().find((b) => b.kind === 'address' && b.author === old[G]);
        // signed as a changed app would: with the laptop's own key for the circle, off a parent of its choosing
        const parent = beside ? intro.parentHash : intro.hash;
        const key = await laptop.agent.persona('default').circleIdentityFor(G);
        const own = new Uint8Array(32).fill(66); const mine = deriveCircleAddress(own, G);
        const forge = (kind, payload) => signSpine(key, { kind, circleId: G, subject: phone.pubKey, payload: { ...payload, authorRef: phone.pubKey }, parent, deps: [] });
        const forged = [
          forge('member-props', { displayName: 'niet ik' }),
          // the one that would pay: an address of the thief's own, proven, as the person's
          forge('address', { address: mine, proof: signCircleLinkFromSeed(own, G, G, mine, phone.pubKey), primary: true }),
        ];
        expect(forged[0].body.author, 'signed with the old key').toBe(old[G]);
        expect(lane().filter((b) => b.author === old[G] && b.parentHash === parent), 'the old key signed there already: a fork').toHaveLength(1);
        const seen = (r) => ({ at: r.circleAddresses, primary: r.circleAddress, name: r.displayName ?? null, retired: r.retiredAddresses.map((x) => [x.address, x.upTo ?? null]).sort() });
        for (const st of forged) await bea.agent.membershipRail.ingest(G, st).catch(() => {});
        const after = seen(await c.rowAt(bea));
        expect(after).toEqual(seen(row));
        expect(after.retired, 'it stopped at its introduction').toContainEqual([old[G], intro.hash]);
        expect(after.at).not.toContain(old[G]);
      } finally { await c.close(); }
    }
  }, 600_000);

  it('TWO HONEST DEVICES, ONE KEY: the box signed offline at the old address, a fork with no thief: the retirement stands, and nobody is locked out', async () => {
    let offline = null;
    const c = await cutOff({ cut: beforeTheMove, justBefore: async ({ box, G, phone }) => {
      // its own chain as it holds it, signed and not sent: what a device without a connection does
      const mine = box.agent.circleAddressFor(G);
      const bodies = box.agent.membershipRail.storedStatements(G).map((s) => s.body).filter((b) => b.author === mine);
      const head = bodies.find((b) => !bodies.some((x) => x.parentHash === b.hash));
      offline = signSpine(await box.agent.persona('default').circleIdentityFor(G), { kind: 'member-props', circleId: G, subject: phone.pubKey, payload: { displayName: 'van de box', authorRef: phone.pubKey }, parent: head.hash, deps: [] });
    } });
    try {
      const { bea, box, G, old } = c;
      expect(await soon(() => c.retiredAt(bea))).toBe(true);
      // the connection is back: everybody who stays gets it, after the retirement
      for (const n of [bea, box]) await n.agent.membershipRail.ingest(G, offline).catch(() => {});
      const lane = bea.agent.membershipRail.storedStatements(G).map((s) => s.body);
      expect(lane.filter((b) => b.author === old[G] && b.parentHash === offline.body.parentHash && b.hash !== offline.body.hash), 'the phone signed off that parent too: a fork').toHaveLength(1);
      expect(await soon(() => box.agent.circleAddressFor(G) !== old[G]), 'the box took the next root').toBe(true);
      const next = box.agent.circleAddressFor(G);
      for (const n of [bea, box]) {
        const row = await c.rowAt(n);
        expect([row.circleAddress, row.circleAddresses, row.role]).toEqual([next, [next], 'admin']);
        expect(await c.retiredAt(n), 'still retired').toBe(true);
      }
      await c.readsWithoutLaptop([bea, box]);
    } finally { await c.close(); }
  }, 400_000);
});
