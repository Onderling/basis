/**
 * A CHAT LINE AND A LIST WHOSE COPY TO A GIVEN-UP MEMBER WAS REFUSED OR DROPPED REACH HER AT HER NEXT SIGN OF LIFE.
 *
 * As the membership lane's statements do (lateRecipientGivenUp.relay.test.js): the sender remembers whom it gave up on,
 * and tells her alone again, by the lane's own fan. Bea asks for nothing here: her catch-up is not run.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { RelayTransport } from '@onderling/transports';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { createAppDeliveryMap } from '../src/v2/deliveryState.js';
import { rehydrateDeliveryState } from '../src/v2/deliverySettings.js';
import { classifyFanOut } from '@onderling/kring-host/circleBroadcast';
import { announceOwnCircleAddress } from '../src/v2/circleAddressAnnounce.js';

let GROUP;
const QUIET = { info() {}, warn() {}, log() {} };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

describe('a chat line and a list whose copy to a member was given up on', () => {
  let relay; let A; let B; let away = false; const said = []; const fans = [];
  const bubbles = createAppDeliveryMap();   // Anna's bubbles, following her own log as a shell's do
  beforeAll(async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('anna-cg', { itemsLane: true });
    B = await bootRealAgentNode('bea-cg', { itemsLane: true });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { setId: (id) => { GROUP = id; }, name: 'Traag', handle: 'bea' });
    await bindCircleAddresses([A, B], GROUP);
    rehydrateDeliveryState({ eventLog: A.deviceLog, deliveryMap: bubbles, localActor: 'anna' });
    vi.spyOn(console, 'warn').mockImplementation((...a) => { said.push(a.join(' ')); });
    const hers = new Set([B.pubKey, B.agent.circleAddressFor(GROUP)]);
    const put = RelayTransport.prototype._put;
    vi.spyOn(RelayTransport.prototype, '_put').mockImplementation(function send(to, ...rest) {
      return away && hers.has(to) ? Promise.reject(new Error('relay: the peer did not answer')) : put.call(this, to, ...rest);
    });
    const live = B._routerRef.fn;
    B._routerRef.fn = (env) => { const s = env?.payload?.subtype; if (s === 'circle-chat-statement' || s === 'circle-items-broadcast') fans.push(s); return live?.(env); };
  }, 120_000);
  afterAll(async () => { vi.restoreAllMocks(); await teardown(A, B); await relay?.close?.(); });

  const write = async (name) => {
    const r = await sendCircleChat(A, { groupId: GROUP, msgId: `line-${name}`, text: `line ${name}` });
    bubbles.set(`line-${name}`, classifyFanOut(r));
    await A.agent.callSkill('lists', 'createList', { text: `list ${name}`, circleId: GROUP });
    return r?.outcomes?.map((o) => o.outcome);
  };
  const holds = async (name) => ({
    line: B.chatRail.storedStatements(GROUP).some((s) => s?.body?.payload?.text === `line ${name}`),
    list: JSON.stringify(await B.agent.callSkill('lists', 'listLists', { circleId: GROUP })).includes(`"list ${name}"`),
  });
  const speaks = async (name) => {
    expect(await holds(name), 'Bea got them while she was away: this proves nothing').toEqual({ line: false, list: false });
    away = false; fans.length = 0;
    await announceOwnCircleAddress({ agent: B.agent, circleId: GROUP, logger: QUIET }).catch(() => null);
    await until(async () => { const h = await holds(name); return h.line && h.list ? true : null; }, { timeout: 30_000, step: 250 });
    expect(await holds(name), 'what Anna wrote while she had given up on Bea').toEqual({ line: true, list: true });
    await wait(3_000);
    expect(bubbles.get(`line-${name}`), 'the bubble of the line that was told again').toBe('maybe-received');
    expect(fans.sort(), 'told once each').toEqual(['circle-chat-statement', 'circle-items-broadcast']);
  };

  it('refused: both reach her when she speaks again', async () => {
    away = true;
    let flip = 0;
    const gaveUp = await until(async () => {
      if (said.some((l) => l.includes('giving up on'))) return true;
      flip += 1;
      await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: GROUP, memberWebid: B.pubKey, role: flip % 2 ? 'admin' : 'member' }).catch(() => null);
      return null;
    }, { timeout: 200_000, step: 500 });
    expect(gaveUp, 'Anna never gave up on Bea: this proves nothing').toBe(true);
    expect(await write('refused')).toEqual(['peer-unreachable']);
    expect(bubbles.get('line-refused')).toBe('failed');
    await wait(1_500);
    await speaks('refused');
  }, 300_000);

  it('the line held, then dropped by a flush (the list held or refused, as it falls): both reach her when she speaks again', async () => {
    said.length = 0; away = true;
    const out = await write('dropped');
    expect(out?.[0], 'the copy was not held: this proves nothing').toMatch(/^held/);
    const dropped = await until(async () => {
      if (said.some((l) => l.includes('dropping held message') && l.includes('peer-unreachable') && l.includes('msgId line-dropped'))) return true;
      await A.agent.sa.flushHeld();
      return null;
    }, { timeout: 150_000, step: 500 });
    expect(dropped, 'no flush dropped the held line: this proves nothing').toBe(true);
    bubbles.set('line-dropped', 'failed');   // what a shell's give-up report does
    await speaks('dropped');
  }, 300_000);
});
