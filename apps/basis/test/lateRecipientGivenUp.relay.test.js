/**
 * A STATEMENT WHOSE COPY TO A SLOW MEMBER CAME BACK "PEER-UNREACHABLE" REACHES HER AT HER NEXT SIGN OF LIFE.
 *
 * The shape captured on CI (the eight-circles restore, "she never admitted the phone"): a member's phone fell so far behind
 * that three deliveries to her timed out, and the sending device gave up on her address. Every statement it signed after
 * that came back `peer-unreachable`: refused, not held, and the fan retold only a copy it had had NO address for. So the
 * restored phone's new address and its revoke of the lost one never reached her, until a catch-up nobody waits for.
 * The same for a copy already HELD when the sender gives up: a flush drops it, and the fan had heard "held" (second case).
 * Here: Bea's transport drops what arrives for her until Anna gives up on her; Anna signs a role change; Bea comes back
 * and speaks; the statement must reach her.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { RelayTransport } from '@onderling/transports';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { announceOwnCircleAddress } from '../src/v2/circleAddressAnnounce.js';

let GROUP;
const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });

describe('a statement whose copy to a member was given up on', () => {
  let relay; let A; let B;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('anna-gu', { agentOpts: log() });
    B = await bootRealAgentNode('bea-gu', { agentOpts: log() });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { setId: (id) => { GROUP = id; }, name: 'Traag', handle: 'bea' });
    await bindCircleAddresses([A, B], GROUP);
  }, 120_000);
  afterAll(async () => { vi.restoreAllMocks(); await teardown(A, B); await relay?.close?.(); });

  it('Bea, given up on while her phone was far behind, holds the statement once she speaks again', async () => {
    const said = [];
    const warn = console.warn;
    vi.spyOn(console, 'warn').mockImplementation((...a) => { said.push(a.join(' ')); warn(...a); });
    const hers = new Set([B.pubKey, B.agent.circleAddressFor(GROUP)]);
    // her phone is gone: every relay send to her fails, the way a delivery that never answers fails, until Anna's device
    // gives up on her address (as the restored phone gave up on the slow member on CI)
    const put = RelayTransport.prototype._put;
    let away = true;
    vi.spyOn(RelayTransport.prototype, '_put').mockImplementation(function send(to, ...rest) {
      if (away && hers.has(to)) return Promise.reject(new Error('relay: the peer did not answer'));
      return put.call(this, to, ...rest);
    });
    let flip = 0;
    const gaveUp = await until(async () => {
      if (said.some((l) => l.includes('giving up on'))) return true;
      flip += 1;
      await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: GROUP, memberWebid: B.pubKey, role: flip % 2 ? 'admin' : 'member' }).catch(() => null);
      return null;
    }, { timeout: 200_000, step: 500 });
    expect(gaveUp, 'Anna never gave up on Bea: this proves nothing').toBe(true);

    // Anna signs while she has given up on Bea: the fan's copy to her comes back peer-unreachable
    const before = new Set((A.agent.membershipRail.storedStatements(GROUP) ?? []).map((x) => x?.body?.hash));
    expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: GROUP, memberWebid: B.pubKey, role: flip % 2 ? 'member' : 'admin' }))?.error ?? null).toBeNull();
    const mine = A.agent.circleAddressFor(GROUP);
    const s = await until(() => (A.agent.membershipRail.storedStatements(GROUP) ?? []).find((x) => x?.body?.author === mine && x.body.kind === 'role' && !before.has(x.body.hash)) ?? null, { timeout: 10_000, step: 100 });
    expect(s, 'Anna signed nothing').toBeTruthy();
    await new Promise((r) => { setTimeout(r, 2_000); });
    const bHas = () => (B.agent.membershipRail.storedStatements(GROUP) ?? []).some((x) => x?.body?.hash === s.body.hash);
    expect(bHas(), 'Bea got the statement while she was away: this proves nothing').toBe(false);

    // Bea is back and speaks to Anna once: her sign of life
    away = false;
    await announceOwnCircleAddress({ agent: B.agent, circleId: GROUP, logger: { info() {}, warn() {}, log() {} } }).catch(() => null);
    const got = await until(() => (bHas() ? true : null), { timeout: 30_000, step: 250 });
    expect(got, 'Bea spoke again and never received the statement Anna signed while she had given up on her').toBe(true);
  }, 300_000);

  it('…and the statement that was already held for her when a flush gave up on her', async () => {
    const hers = new Set([B.pubKey, B.agent.circleAddressFor(GROUP)]);
    const said = [];
    vi.spyOn(console, 'warn').mockImplementation((...a) => { said.push(a.join(' ')); });
    let away = true;
    const put = RelayTransport.prototype._put;
    vi.spyOn(RelayTransport.prototype, '_put').mockImplementation(function send(to, ...rest) {
      if (away && hers.has(to)) return Promise.reject(new Error('relay: the peer did not answer'));
      return put.call(this, to, ...rest);
    });
    const role = (await A.agent.callSkill('pinboard', 'listGroupMembers', { groupId: GROUP })).members.find((m) => m.webid === B.pubKey)?.role;
    const before = new Set((A.agent.membershipRail.storedStatements(GROUP) ?? []).map((x) => x?.body?.hash));
    expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: GROUP, memberWebid: B.pubKey, role: role === 'admin' ? 'member' : 'admin' }))?.error ?? null).toBeNull();
    const mine = A.agent.circleAddressFor(GROUP);
    const s = await until(() => (A.agent.membershipRail.storedStatements(GROUP) ?? []).find((x) => x?.body?.author === mine && x.body.kind === 'role' && !before.has(x.body.hash)) ?? null, { timeout: 10_000, step: 100 });
    expect(s, 'Anna signed nothing').toBeTruthy();
    const dropped = await until(async () => {
      if (said.some((l) => l.includes('dropping held message') && l.includes('peer-unreachable') && l.includes(`mem:${s.body.hash}`))) return true;
      await A.agent.sa.flushHeld();
      return null;
    }, { timeout: 120_000, step: 500 });
    expect(dropped, 'no flush dropped the held copy: this proves nothing').toBe(true);
    away = false;
    const bHas = () => (B.agent.membershipRail.storedStatements(GROUP) ?? []).some((x) => x?.body?.hash === s.body.hash);
    expect(bHas()).toBe(false);
    await announceOwnCircleAddress({ agent: B.agent, circleId: GROUP, logger: { info() {}, warn() {}, log() {} } }).catch(() => null);
    expect(await until(() => (bHas() ? true : null), { timeout: 30_000, step: 250 }), 'the dropped copy never reached Bea').toBe(true);
  }, 300_000);
});
