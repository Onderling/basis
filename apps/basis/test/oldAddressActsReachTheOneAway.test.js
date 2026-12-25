/**
 * WHAT A PERSON DID BEFORE A RE-KEY REACHES THE MEMBER WHO WAS AWAY. Anna posts while Cato's phone is off, then removes a
 * device, which moves her to a new address and retires the old one. Cato catches up from Bram: the retirement comes
 * first, then the line the old address signed before it. Bram has that line, so Cato must get it too.
 *
 * Real agents over a shared bus; the bindings are the production ones, and the catch-up is the shells' own lane table.
 */
import { describe, it, expect, afterAll } from 'vitest';
import {
  bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown, goOffline, goOnline, sendCircleChat,
} from './support/pairRealAgents.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { EventLog } from '../src/eventLog.js';

const boot = (label) => bootRealAgentNode(label, {
  agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) }, verifyChatBinding: 'production',
});

describe('a line said before a re-key, and a member who was away', () => {
  let A; let B; let C; let G;
  afterAll(async () => { await teardown(A, B, C); });

  it('the member who catches up afterwards has the line, as the one who was there', async () => {
    [A, B, C] = await Promise.all(['anna', 'bram', 'cato'].map(boot));
    await connectNodesOverBus([A, B, C]);
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Weg en terug', handle: 'bram' });
    await pairCircle(A, C, { groupId: G, handle: 'cato' });
    const own = ownAnnouncementFor({ agent: A.agent, circleId: G });
    for (const n of [A, B, C]) expect((await n.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: G, memberWebid: A.pubKey, ...own }))?.ok).toBe(true);
    const row = async (n) => (await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === A.pubKey);
    const retired = async (n, addr) => !!(await row(n))?.retiredAddresses?.some((r) => r.address === addr);
    const has = (n, id) => n.chatEvents.some((e) => e.id === id);
    const say = (id) => sendCircleChat(A, { groupId: G, text: id, msgId: id, ts: Date.now() });

    // the first ceremony cuts a root-custody device over; everybody takes that before the story starts
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const revoke = (deviceId) => A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId, circleIds: [G] });
    expect((await revoke('gone-0')).ok).toBe(true);
    const old = A.agent.circleAddressFor(G);
    for (const n of [B, C]) expect(await until(async () => ((await row(n))?.circleAddresses?.includes(old) ? true : null), { timeout: 20_000, step: 100 }), 'took the first move').toBe(true);
    await say('everyone-here');
    for (const n of [B, C]) expect(await until(() => (has(n, 'everyone-here') ? true : null), { timeout: 15_000, step: 100 })).toBe(true);

    await goOffline(C);
    const AWAY = ['away-1', 'away-2', 'while-cato-was-away'];
    for (const id of AWAY) await say(id);
    expect(await until(() => (AWAY.every((id) => has(B, id)) ? true : null), { timeout: 15_000, step: 100 }), 'Bram has them').toBe(true);
    // …and she goes on writing while the removal runs: signed by whichever address she stands at, it must count
    let moving = true; const during = [];
    const writes = (async () => { for (let i = 0; moving && i < 40; i += 1) { during.push(`during-${i}`); await say(`during-${i}`); await new Promise((res) => { setTimeout(res, 25); }); } })();
    const moved = await revoke('gone-1');
    moving = false; await writes;
    expect(moved.rekey?.ok).toBe(true);
    expect(await until(() => (during.every((id) => has(B, id)) ? true : null), { timeout: 20_000, step: 100 }), `Bram misses ${during.filter((id) => !has(B, id))}`).toBe(true);
    expect(A.agent.circleAddressFor(G), 'Anna did not move').not.toBe(old);
    expect(await until(async () => ((await retired(B, old)) ? true : null), { timeout: 20_000, step: 100 }), 'Bram holds the retirement').toBe(true);
    expect(has(C, 'while-cato-was-away'), 'Cato had it before he was back').toBe(false);

    // Anna's phone is off now: what she kept for Cato does not come, Bram serves him
    await goOffline(A);
    // the retirement comes first, the chat after it: mail for a phone that was off comes in any order
    const route = C._routerRef.fn; const later = []; let first = true;
    C._routerRef.fn = (env) => (first && /chat/.test(String(env?.payload?.subtype ?? '')) ? void later.push(env) : route(env));
    await goOnline(C, { announceTo: B });
    await C.pullLanes(G);
    expect(await until(async () => ((await retired(C, old)) ? true : null), { timeout: 20_000, step: 100 }), 'Cato holds the retirement').toBe(true);
    expect(has(C, 'while-cato-was-away'), 'the line came before the retirement').toBe(false);
    first = false;
    for (const env of later) await route(env);
    const all = [...AWAY, ...during];
    const got = await until(async () => { if (all.every((id) => has(C, id))) return true; await C.pullLanes(G); return null; }, { timeout: 20_000, step: 1_000 });
    expect(got, `Cato never got what Anna said before she removed the device; Bram has it: ${all.filter((id) => !has(C, id))}`).toBe(true);
  }, 240_000);
});
