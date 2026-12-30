/**
 * A HELD POINT SIGNS A CIRCLE ITS SIBLING FOUNDS — over a real relay.
 *
 * The point (the device that signs a persona's spine statements) was enrolled from the phrase, so it starts under the
 * restore's hold (restoreHold.js): it does not sign as an address that may have history until that history answered.
 * Another device of the person (the phone, not the point) founds a circle: it hands the creation to the point
 * (sendSpineAct), and the point signs it through the same hold check. A founding has no history before it, so the hold
 * must let it through. But the phone also tells its sibling "I am in this circle now" (the circle-follow carry), and
 * that carry writes the circle's registry row on the point. When the carry lands FIRST, the hold reads the registry
 * row as earlier history and holds the creation: the act is acked with no hash and the founding is lost.
 *
 *   1  Anna's phone; her second device enrolled from her phrase (held: nothing answers it here) and made the point
 *   2  the phone founds a circle: the point signs the creation, also with the hold still on
 *   3  the same with the carry landing on the point BEFORE the handed creation (the handed act is delayed): the
 *      creation is still signed, and the phone's outbox does not keep it as acked-without-a-statement
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, shareDeviceRecords, until, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';

const log = () => new EventLog({ initial: [], muted: [] });

/** The creation statement of `groupId` on `node`'s own membership rail, or null. */
const creationOn = (node, groupId) => (node.agent.membershipRail?.storedStatements?.(groupId) ?? []).find((x) => x?.body?.kind === 'create') ?? null;

describe('a held point signs a circle its sibling founds', () => {
  let relay; let phone; let point; let dir;
  const nodes = [];
  const pointHeard = [];   // subtypes reaching the point's router, in order (the carry before or after the act)
  let delaySpineActs = 0;  // ms the point's router holds a handed spine act back (case 3)
  let unmarkCreations = false;   // while on, a handed creation reaches the point WITHOUT its founding mark (an older sender)

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: log() } });
    nodes.push(phone);
    await connectNodesOverRelay([phone], { relayUrl: relay.url });

    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-point-'));
    const disk = {
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(),
      pinboardPersistDb: { path: path.join(dir, 'pinboard-state.json') },
      householdPersistDb: { path: path.join(dir, 'household-state.json') },
    };
    const pre = await bootRealAgentNode('point-pre', { agentOpts: { ...disk } });
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const enrolled = await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'always-on' });
    expect(enrolled.ok, JSON.stringify(enrolled)).toBe(true);
    await teardown(pre);
    point = await bootRealAgentNode('point', { agentOpts: { ...disk, deviceLog: log() } });
    nodes.push(point);
    await connectNodesOverRelay([point], { relayUrl: relay.url });
    await shareDeviceRecords([phone, point], 'default');

    const spineActSubtype = point.agent.spineActSubtype;
    const prior = point._routerRef.fn;
    point._routerRef.fn = (envIn) => {
      const sub = envIn?.payload?.subtype ?? envIn?.payload?.type ?? '?';
      const env = sub === spineActSubtype && unmarkCreations && envIn.payload?.act?.kind === 'create'
        ? { ...envIn, payload: { ...envIn.payload, act: { ...envIn.payload.act, founding: undefined } } }
        : envIn;
      pointHeard.push(`${sub}@${Date.now() % 100000}`);
      if (sub === spineActSubtype && delaySpineActs > 0) {
        setTimeout(() => { pointHeard.push(`${sub}:released@${Date.now() % 100000}`); prior?.(env); }, delaySpineActs);
        return undefined;
      }
      return prior?.(env);
    };

    const claim = await point.agent.claimPrimaryDevice();
    expect(claim.ok, JSON.stringify(claim)).toBe(true);
    const placed = await until(() => (phone.agent.spinePointClaim?.()?.deviceId && phone.agent.spinePointClaim().deviceId === point.agent.spinePointClaim?.()?.deviceId ? true : null), { timeout: 20000, step: 200 });
    expect(placed, `the phone never learned the point — phone: ${JSON.stringify(phone.agent.spinePointClaim?.())}, point: ${JSON.stringify(point.agent.spinePointClaim?.())}`).toBe(true);
  }, 180_000);

  afterAll(async () => {
    await teardown(...nodes);
    await relay?.close?.();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* a temp dir */ }
  });

  it('the point starts under the restore\'s hold (the walk is only worth something if it does)', () => {
    expect(point.agent.restoreHeld(), JSON.stringify(point.agent.restoreHoldStatus())).toBe(true);
  });

  /** The phone founds a circle; the point signs the creation and the phone sees it back on its own rail. */
  async function phoneFounds(name) {
    const from = pointHeard.length;
    const { groupId: G } = await createCircle(phone, { name });
    const signed = await until(() => creationOn(point, G), { timeout: 20000, step: 200 });
    const why = async () => JSON.stringify({
      heard: pointHeard.slice(from),
      hold: point.agent.restoreHoldStatus(),
      outbox: await phone.agent.spineOutboxWaiting?.(),
      closed: point.agent.spineClosedCircles?.(),
    });
    expect(signed, `the point never signed ${G}'s creation — ${signed ? '' : await why()}`).toBeTruthy();
    expect(await until(() => creationOn(phone, G), { timeout: 20000, step: 200 }), `the phone never saw ${G}'s creation back — ${await why()}`).toBeTruthy();
    const waiting = (await phone.agent.spineOutboxWaiting()).waiting.filter((w) => w.circleId === G);
    expect(waiting, `the phone still waits on ${G}'s creation — ${await why()}`).toEqual([]);
    return pointHeard.slice(from);
  }

  it('the phone founds a circle: the held point signs the creation', async () => {
    await phoneFounds('Nieuw');
    expect(point.agent.restoreHeld(), 'nothing here lifts the hold: the founding was exempt, not the device').toBe(true);
  }, 120_000);

  it('…also when the circle-follow carry reaches the point BEFORE the handed creation', async () => {
    delaySpineActs = 4000;
    try {
      const heard = await phoneFounds('Carry eerst');
      const act = heard.findIndex((h) => h.includes(':released'));
      const carry = heard.findIndex((h) => h.startsWith('device-circle-joined'));
      expect(carry >= 0 && carry < act, `the carry did not land first: the case proves nothing — ${JSON.stringify(heard)}`).toBe(true);
    } finally { delaySpineActs = 0; }
    expect(point.agent.restoreHeld(), 'nothing here lifts the hold').toBe(true);
  }, 120_000);

  it('a founding mark from an address that is not one of the person\'s devices founds nothing (the sibling check binds, not the flag)', async () => {
    const G = `forged-${Date.now().toString(36)}`;   // a circle nobody made: the forged mark is all there is
    await point.agent.spineActHandler('not-a-device-of-anna', {
      subtype: point.agent.spineActSubtype, lane: 'membership', actId: 'forged-founding-1',
      act: { kind: 'create', circleId: G, founding: true, payload: {} },
    });
    expect(point.agent.restoreHoldStatus().founded, 'a stranger\'s flag founded a circle on the point').not.toContain(G);
    expect(creationOn(point, G), 'the point signed a stranger\'s creation').toBeNull();
  }, 30_000);

  it('an UNMARKED creation the hold keeps is not acked as done: it waits in the phone\'s outbox, and is signed once the hold answers', async () => {
    let G = null;
    unmarkCreations = true;
    delaySpineActs = 4000;
    try {
      ({ groupId: G } = await createCircle(phone, { name: 'Zonder vlag' }));
      await new Promise((r) => setTimeout(r, 7000));   // past the delayed act (4 s) and the point's answer to it
      expect(creationOn(point, G), 'the hold let an unmarked creation through after the carry: the case proves nothing').toBeNull();
      const waiting = (await phone.agent.spineOutboxWaiting()).waiting.filter((w) => w.circleId === G);
      expect(waiting.length, `the phone dropped the held creation as done: ${JSON.stringify(await phone.agent.spineOutboxWaiting())}`).toBeGreaterThan(0);
      expect(waiting.every((w) => !w.acked), 'the point acked a creation it never signed').toBe(true);
    } finally { delaySpineActs = 0; unmarkCreations = false; }
    // the history answers that lane: the point tries what it kept again, signs it, and the phone's outbox lets it go
    point.agent.restoreCatchUpAnswered(G, 'membership', null, null, point.agent.restoreAskId);
    expect(await until(() => creationOn(point, G), { timeout: 20000, step: 200 }), 'the point never signed the kept creation after the answer').toBeTruthy();
    expect(await until(async () => ((await phone.agent.spineOutboxWaiting()).waiting.some((w) => w.circleId === G) ? null : true), { timeout: 20000, step: 200 }),
      `the phone still waits after the point signed: ${JSON.stringify(await phone.agent.spineOutboxWaiting())}`).toBe(true);
  }, 120_000);
});
