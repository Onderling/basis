/**
 * TWO MEMBERS WHO MISSED EACH OTHER'S ADDRESS FIND EACH OTHER AGAIN. An address is told once, at the join; a word told
 * once can be lost (the app closed, the line dropped). Neither can then tell the other: each refuses a key that is on no
 * roster of its own. So a device that asks the circle for what it missed names the members it has no address for, and
 * whoever answers hands over the proven addresses it holds, the asker's to those members too.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { CIRCLE_ADDRESS_ANNOUNCE_KIND, announcementsFromRoster } from '../src/v2/circleAddressAnnounce.js';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, sendCircleChat, teardown, until,
} from './support/pairRealAgents.js';

let relay = null; let nodes = [];
afterEach(async () => { await teardown(...nodes); nodes = []; await relay?.close?.(); relay = null; });

const person = (name) => bootRealAgentNode(name, {
  itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() },
});
const rowAt = async (at, of, circleId) => (await readRoster(at, circleId)).find((m) => m.webid === of.pubKey) ?? null;
const reaches = async (at, of, circleId) => !!(await rowAt(at, of, circleId))?.circleAddress;
const holds = (node, circleId, text) => node.chatRail.storedStatements(circleId).some((s) => s?.body?.payload?.text === text);
const says = async (from, circleId, text) => sendCircleChat(from, { groupId: circleId, msgId: `m-${text}`, text });

/** `node` never hears the address of any of `others` until the returned function is called. */
function deaf(node, others) {
  const prior = node._routerRef.fn; let on = true;
  node._routerRef.fn = (env) => {
    const p = env?.payload;
    if (!on || p?.subtype !== CIRCLE_ADDRESS_ANNOUNCE_KIND) return prior?.(env);
    const announcements = p.announcements.filter((a) => !others.some((o) => o.pubKey === a.memberWebid));
    return announcements.length ? prior?.({ ...env, payload: { ...p, announcements } }) : undefined;
  };
  return () => { on = false; };
}

/** Ann's circle with Dee in it, then Bo and Cas, who each miss the other's address at the join. */
async function missedEachOther({ quietMs = 0 } = {}) {
  relay = await startJourneyRelay();
  const ann = await person('ann'); const dee = await person('dee'); const bo = await person('bo'); const cas = await person('cas');
  nodes = [ann, dee, bo, cas];
  await connectNodesOverRelay(nodes, { relayUrl: relay.url });
  const { groupId: c } = await createCircle(ann, { name: 'Missed', handle: 'ann' });
  await joinExistingCircle(ann, dee, { groupId: c, handle: 'dee' });
  const hears = [deaf(bo, [cas]), deaf(cas, [bo])];
  await joinExistingCircle(ann, bo, { groupId: c, handle: 'bo' });
  await joinExistingCircle(ann, cas, { groupId: c, handle: 'cas' });
  await bindCircleAddresses(nodes, c);
  const settled = await until(async () => (
    await reaches(bo, dee, c) && await reaches(cas, dee, c) && await reaches(dee, bo, c) && await reaches(dee, cas, c)
    // Dee holds each one's own word too: without it she can hand no address on
    && !!(await rowAt(dee, bo, c)).memberProof && !!(await rowAt(dee, cas, c)).memberProof
    && !!(await rowAt(bo, cas, c)) && !!(await rowAt(cas, bo, c)) ? true : null), { timeout: 30_000, step: 200 });
  expect(settled, 'everyone else knows everyone, and the two are on each other\'s list by name').toBe(true);
  await new Promise((r) => setTimeout(r, quietMs));   // what the joins still have under way is answered first
  hears.forEach((hear) => hear());
  expect(await reaches(bo, cas, c), 'Bo has no address for Cas').toBe(false);
  expect(await reaches(cas, bo, c), 'nor Cas for Bo').toBe(false);
  return { ann, dee, bo, cas, c };
}
/** What a start asks of the circle (the reconnect kick of the membership lane). */
const start = (node) => node.membershipCatchUp.requestAll({ callSkill: (...a) => node.agent.callSkill(...a) });

describe('two members who missed each other', () => {
  it('reach each other after one start of one of them, and a line goes both ways', async () => {
    const { bo, cas, c } = await missedEachOther();
    await start(bo);
    expect(await until(async () => (await reaches(bo, cas, c) && await reaches(cas, bo, c) ? true : null), { timeout: 20_000, step: 200 })).toBe(true);
    await says(bo, c, 'from bo'); await says(cas, c, 'from cas');
    expect(await until(() => (holds(cas, c, 'from bo') && holds(bo, c, 'from cas') ? true : null), { timeout: 20_000, step: 200 })).toBe(true);
  }, 120_000);

  it('also with the admin away: any member who holds the addresses answers', async () => {
    const { ann, bo, cas, c } = await missedEachOther();
    await ann.agent.sa?.relay?.disconnect?.();
    await start(cas);
    expect(await until(async () => (await reaches(bo, cas, c) && await reaches(cas, bo, c) ? true : null), { timeout: 40_000, step: 200 })).toBe(true);
  }, 150_000);

  it('the one who answers does not hold the asker\'s word yet: the ask brings it, so the other takes the address too', async () => {
    const { ann, dee, bo, cas, c } = await missedEachOther({ quietMs: 4000 });
    await ann.agent.sa?.relay?.disconnect?.();
    // Dee's list as it was when this went wrong: Cas's address, told early, without Cas's word, until Dee hears that word
    let heard = false; const call = dee.agent.callSkill;
    dee.agent.callSkill = async (app, op, a) => {
      if (op === 'recordCircleAddressAnnouncement' && a?.memberWebid === cas.pubKey && a.memberProof) heard = true;
      const r = await call(app, op, a);
      if (op !== 'listGroupMembers' || heard) return r;
      return { ...r, members: r.members.map((m) => (m.webid === cas.pubKey ? { ...m, memberProof: null } : m)) };
    };
    await start(cas);
    expect(await until(async () => (await reaches(cas, bo, c) ? true : null), { timeout: 20_000, step: 100 }), 'Cas is told of Bo').toBe(true);
    expect(await until(async () => (await reaches(bo, cas, c) ? true : null), { timeout: 10_000, step: 100 }).catch(() => null), 'and Bo of Cas').toBe(true);
  }, 120_000);

  it('an address somebody else made for the missing one is not taken', async () => {
    const { bo, cas, dee, c } = await missedEachOther();
    // Ann and Dee answer with Dee's own address in Cas's name
    const forged = { ...announcementsFromRoster({ members: await readRoster(dee, c), circleId: c }).find((a) => a.memberWebid === dee.pubKey), memberWebid: cas.pubKey };
    const prior = bo._routerRef.fn; let offered = 0;
    bo._routerRef.fn = (env) => {
      if (env?.payload?.subtype !== CIRCLE_ADDRESS_ANNOUNCE_KIND) return prior?.(env);
      offered += 1;
      return prior?.({ ...env, payload: { ...env.payload, announcements: [forged] } });
    };
    await start(bo);
    expect(await until(() => (offered > 0 ? true : null), { timeout: 20_000, step: 200 }), 'an answer came').toBe(true);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await reaches(bo, cas, c)).toBe(false);
  }, 120_000);
});

describe('what an ask carries', () => {
  it('names nobody when nobody is missing; names a missing member once per start; a stranger is told nothing', async () => {
    const { ann, bo, cas, c } = await missedEachOther();
    const asks = []; const told = [];
    const priorAnn = ann._routerRef.fn;
    const bosAddress = bo.agent.circleAddressFor(c);
    ann._routerRef.fn = (env) => { if (env?.from === bosAddress && env.payload?.subtype === MEMBERSHIP_CATCHUP_SUBTYPES.request) asks.push(env.payload); return priorAnn?.(env); };
    await start(bo);
    expect(await until(async () => (asks.length && await reaches(bo, cas, c) ? true : null), { timeout: 20_000, step: 200 })).toBe(true);
    expect(asks.map((p) => p.noAddressFor)).toEqual([[cas.pubKey]]);
    asks.length = 0;
    await start(bo);
    expect(await until(() => (asks.length ? true : null), { timeout: 20_000, step: 200 })).toBe(true);
    expect('noAddressFor' in asks[0], 'nothing missing: nothing more on the wire').toBe(false);
    // somebody who is no member asks
    const out = ann.agent.sendPeerMessage;
    ann.agent.sendPeerMessage = (addr, p, o) => { told.push(p); return out(addr, p, o); };
    await ann.membershipCatchUp.onRequest('a-stranger', { subtype: MEMBERSHIP_CATCHUP_SUBTYPES.request, circleId: c, noAddressFor: [cas.pubKey] });
    expect(told).toEqual([]);
  }, 120_000);
});
