/**
 * A LINE AND A LIST ITEM A MEMBER MISSED IN THE MIDDLE COME BY HER CATCH-UP.
 *
 * Anna's device gave up on Bea's address (three deliveries unanswered), so what Anna writes then is refused for Bea, not
 * held, and nobody tells it again. Bea's catch-up is what is left. It names the newest statement she holds, and the
 * member who answers takes everything before that as hers. Asked before Anna writes again, it brings the missed ones
 * (first case). Asked after, Bea's newest is Anna's next line, and what is missing before it is taken as held
 * (second case).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { RelayTransport } from '@onderling/transports';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { announceOwnCircleAddress } from '../src/v2/circleAddressAnnounce.js';

let GROUP;
const QUIET = { info() {}, warn() {}, log() {} };

describe('what Bea missed while Anna had given up on her', () => {
  let relay; let A; let B; let away = false; const said = [];
  beforeAll(async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('anna-ml', { itemsLane: true });
    B = await bootRealAgentNode('bea-ml', { itemsLane: true });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { setId: (id) => { GROUP = id; }, name: 'Gemist', handle: 'bea' });
    await bindCircleAddresses([A, B], GROUP);
    const warn = console.warn;
    vi.spyOn(console, 'warn').mockImplementation((...a) => { said.push(a.join(' ')); warn(...a); });
    const hers = new Set([B.pubKey, B.agent.circleAddressFor(GROUP)]);
    const put = RelayTransport.prototype._put;
    vi.spyOn(RelayTransport.prototype, '_put').mockImplementation(function send(to, ...rest) {
      return away && hers.has(to) ? Promise.reject(new Error('relay: the peer did not answer')) : put.call(this, to, ...rest);
    });
  }, 120_000);
  afterAll(async () => { vi.restoreAllMocks(); await teardown(A, B); await relay?.close?.(); });

  const write = async (name) => {
    const r = await sendCircleChat(A, { groupId: GROUP, msgId: `line-${name}`, text: `line ${name}` });
    await A.agent.callSkill('lists', 'createList', { text: `list ${name}`, circleId: GROUP });
    return r;
  };
  const holds = async (name) => ({
    line: B.chatRail.storedStatements(GROUP).some((s) => s?.body?.payload?.text === `line ${name}`),
    list: JSON.stringify(await B.agent.callSkill('lists', 'listLists', { circleId: GROUP })).includes(`"list ${name}"`),
  });
  const BOTH = { line: true, list: true };
  const arrives = async (name, ms) => {
    await until(async () => { const h = await holds(name); return h.line && h.list ? true : null; }, { timeout: ms, step: 250 });
    return holds(name);
  };
  let flip = 0;
  /** Bea is away until Anna gives up on her; Anna writes `name`, refused for Bea; Bea is back and speaks. */
  const misses = async (name) => {
    said.length = 0; away = true;
    const gaveUp = await until(async () => {
      if (said.some((l) => l.includes('giving up on'))) return true;
      flip += 1;
      await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: GROUP, memberWebid: B.pubKey, role: flip % 2 ? 'admin' : 'member' }).catch(() => null);
      return null;
    }, { timeout: 200_000, step: 500 });
    expect(gaveUp, 'Anna never gave up on Bea: this proves nothing').toBe(true);
    const r = await write(name);
    expect(r?.outcomes?.map((o) => o.outcome), 'the copy for Bea was not refused: this proves nothing').toEqual(['peer-unreachable']);
    await new Promise((res) => { setTimeout(res, 1_500); });
    away = false;
    await announceOwnCircleAddress({ agent: B.agent, circleId: GROUP, logger: QUIET }).catch(() => null);
  };
  /** The pull a device makes when it connects. */
  const beaConnects = async () => {
    const callSkill = (...x) => B.agent.callSkill(...x);
    await B.chatCatchUp.requestCircle(GROUP, { callSkill });
    await B.itemsCatchUp.requestCircle(GROUP, { callSkill });
  };

  it('asked before Anna writes again: her catch-up brings both', async () => {
    await misses('one');
    await beaConnects();
    expect(await arrives('one', 20_000)).toEqual(BOTH);
  }, 280_000);

  it('asked after Anna wrote again: her catch-up brings both too', async () => {
    await misses('two');
    await new Promise((res) => { setTimeout(res, 3_000); });   // her sign of life reaches Anna
    expect((await write('three'))?.outcomes?.map((o) => o.outcome), 'Anna\'s device has not noticed she is back').toEqual(['written']);
    expect(await arrives('three', 20_000), 'Anna\'s next line and list reach Bea: she is back').toEqual(BOTH);
    await beaConnects();
    expect(await arrives('two', 20_000), 'what Bea missed before them').toEqual(BOTH);
  }, 280_000);

  it('a list Bea missed, taken away since: the late add does not put it back, and she still gets the lines', async () => {
    await misses('four');
    await new Promise((res) => { setTimeout(res, 3_000); });
    const four = (await A.agent.callSkill('lists', 'listLists', { circleId: GROUP }));
    const id = (four?.lists ?? four?.items ?? []).find((l) => l.label === 'list four')?.id;
    expect(id, `Anna's own list is not found: ${JSON.stringify(four)}`).toBeTruthy();
    // the list itself is taken off the store, as an emptied trash does it: a signed removal on the lane
    await (await A.agent.circleStoreFor(GROUP)).delete(id, { by: A.pubKey });
    await write('five');
    expect(await arrives('five', 20_000)).toEqual(BOTH);
    await beaConnects();
    await until(async () => ((await holds('four')).line ? true : null), { timeout: 20_000, step: 250 });
    await new Promise((res) => { setTimeout(res, 3_000); });   // the items answer has landed too
    const added = B.agent.itemsRail.storedStatements(GROUP).some((s) => s?.body?.kind === 'snapshot' && s.body.payload?.item?.id === id);
    expect(added, 'the late add never reached Bea: this proves nothing').toBe(true);
    expect(await holds('four')).toEqual({ line: true, list: false });
  }, 280_000);
});
