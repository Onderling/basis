/**
 * A QUESTION ABOUT WHAT I OFFER IS MINE ALONE, over a real relay. Anna's phone and her always-on device are one
 * person; Bea is a member of the same circle. A question kept on Anna's phone (handed in here by the test: nothing
 * arriving writes one yet) and Anna's answer to it reach Anna's other device, and NO other member's device ever gets
 * the row or its state. Three ways it could leak, each pinned:
 *
 *   (a) the row written through a store a circle id opens (the older bridge minted a task into the circle's store):
 *       the circle's store holds nothing new on any device, before or after the answer;
 *   (b) the accept or decline put on the circle (a task, a post, a roster field): the same, after the answer;
 *   (c) the roster row carrying something of it: Bea's view of Anna's roster row is the same before and after.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { until } from '../support/pairRealAgents.js';
import { bootAnnaTwoDevices } from '../support/annaTwoDevices.js';
import { createOfferingAsks } from '../../../pinboard/src/lib/OfferingAsks.js';

let GROUP;
const idsIn = async (node, circleId) => (await (await node.agent.circleStoreFor(circleId)).list()).map((r) => `${r.type}:${r.id}`).sort();
const rosterRowOf = async (node, circleId, webid) => {
  const rows = (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
  return JSON.stringify(rows.find((m) => m.webid === webid) ?? null);
};

describe('a question about what I offer stays on my own devices', () => {
  let w;
  beforeAll(async () => { w = await bootAnnaTwoDevices({ setGroup: (id) => { GROUP = id; } }); }, 180_000);
  afterAll(async () => { await w?.close?.(); });

  it('the row and its answer reach my other device, and no other member\'s device, and nothing lands in the circle', async () => {
    const before = { A: await idsIn(w.A, GROUP), A2: await idsIn(w.A2, GROUP), B: await idsIn(w.B, GROUP), roster: await rosterRowOf(w.B, GROUP, w.A.pubKey) };

    // the fixture: a question kept on the phone, as the general self (the keeper the receiving side will call)
    const asks = createOfferingAsks({ store: () => w.A.agent.ownStore(), selfFor: () => ({ id: 'default', writer: w.A.pubKey }) });
    const kept = await asks.keep({ from: w.B.pubKey, circleId: GROUP, offering: 'Fietsen maken', askId: 'q1', text: 'Kun je mijn band plakken?' });
    expect(kept.kept, JSON.stringify(kept)).toBe(true);

    // the list op on the phone shows it; the answer goes through the op
    const listed = await w.A.agent.callSkill('pinboard', 'listOfferingAsks', {});
    expect(listed?.asks?.map((a) => [a.offering, a.state])).toEqual([['Fietsen maken', 'open']]);
    const answered = await w.A.agent.callSkill('pinboard', 'decideOfferingAsk', { id: kept.ask.id, verdict: 'answer', text: 'Ja, zaterdag.' });
    expect(answered?.ask?.state, JSON.stringify(answered)).toBe('answered');

    // my other device gets the row WITH its state, through its own list op
    const onOther = await until(async () => {
      const r = await w.A2.agent.callSkill('pinboard', 'listOfferingAsks', {});
      return r?.asks?.[0]?.state === 'answered' ? r.asks[0] : null;
    }, { timeout: 20_000, step: 300 });
    expect(onOther, 'the question and its answer crossed to my other device').toMatchObject({ id: kept.ask.id, answer: 'Ja, zaterdag.' });

    // Bea: nothing, anywhere (her own store raw, her list op, her copy of the circle), also after a wait
    await new Promise((r) => { setTimeout(r, 2000); });
    expect((await (await w.B.agent.ownStore()).listByType('offering-ask')).length, 'Bea holds no question row').toBe(0);
    expect((await w.B.agent.callSkill('pinboard', 'listOfferingAsks', {}))?.asks ?? []).toEqual([]);
    // (a) + (b): the circle's store is what it was, on every device
    expect(await idsIn(w.A, GROUP), 'the circle on my phone').toEqual(before.A);
    expect(await idsIn(w.A2, GROUP), 'the circle on my other device').toEqual(before.A2);
    expect(await idsIn(w.B, GROUP), 'the circle on Bea\'s device').toEqual(before.B);
    expect(JSON.stringify(await (await w.B.agent.circleStoreFor(GROUP)).list())).not.toContain('Fietsen maken');
    // (c): my roster row as Bea sees it carries nothing of it
    expect(await rosterRowOf(w.B, GROUP, w.A.pubKey)).toBe(before.roster);
  }, 120_000);
});
