/**
 * WHERE A MEMBER'S ANSWER ARRIVED reaches the agent on the shells' own road, the shared lane table behind the peer router
 * (the search for the members' epoch counts an answer by it, restoreEpochSeek.js), and WHICH QUESTION it answers (ownAsk.js).
 */
import { describe, it, expect } from 'vitest';
import { buildCircleLanes } from '../src/v2/circleLanes.js';
import { makePeerRouter } from '../src/core/handlers/peerRouter.js';

describe('the shared lane table says at which own address a catch-up answer arrived', () => {
  it('for every lane a held device waits on', async () => {
    const told = [];
    const rail = (entryKind) => ({ entryKind, ingest: async () => ({ ok: true }), storedStatements: () => [], catchUpStatements: () => [] });
    const agent = {
      membershipRail: rail('membership'), keyRail: rail('key'), itemsRail: rail('items'), chatRail: rail('chat'),
      callSkill: async () => ({}), sendPeerMessage: async () => {},
      restoreCatchUpAnswered: (circleId, lane, from, to) => { told.push({ circleId, lane, from, to }); },
    };
    const { handlers } = buildCircleLanes({ agent, govRail: rail('governance') });
    const route = makePeerRouter({ handlers, logger: {} });
    const batches = Object.keys(handlers).filter((s) => /^circle-.*catchup-batch$/.test(s));
    for (const subtype of batches) await route({ from: 'bea-there', to: 'mine-before', payload: { subtype, circleId: 'c1', statements: [], done: true } });
    expect(told.map((x) => x.lane).sort()).toEqual(['chat', 'governance', 'items', 'key', 'membership']);
    expect(told.filter((x) => x.to !== 'mine-before' || x.from !== 'bea-there')).toEqual([]);
  });

  it('a question that names its asker is answered with that name, in every lane a held device waits on', async () => {
    const rail = (entryKind) => ({ entryKind, ingest: async () => ({ ok: true }), storedStatements: () => [], catchUpStatements: () => [] });
    const sent = []; const told = [];
    const LANES = ['membership', 'key', 'governance', 'items', 'chat'];
    const agentOf = (over) => ({ membershipRail: rail('membership'), keyRail: rail('key'), itemsRail: rail('items'), chatRail: rail('chat'), callSkill: async () => ({}), mayServeCircle: async () => true, sendPeerMessage: async () => {}, ...over });
    const route = (agent) => makePeerRouter({ handlers: buildCircleLanes({ agent, govRail: rail('governance') }).handlers, logger: {} });
    const member = route(agentOf({ sendPeerMessage: async (to, payload) => { sent.push(payload); } }));
    const asker = route(agentOf({ restoreCatchUpAnswered: (circleId, lane, from, to, asker) => { told.push([lane, asker]); } }));
    for (const lane of LANES) {
      await member({ from: 'asks', to: 'member', payload: { subtype: `circle-${lane}-catchup-request`, circleId: 'c1', answerEmpty: true, frontier: [], asker: 's-1' } });
      await member({ from: 'asks', to: 'member', payload: { subtype: `circle-${lane}-catchup-request`, circleId: 'c1', answerEmpty: true, frontier: [] } });
    }
    expect(sent.map((p) => [p.subtype, p.asker])).toEqual(LANES.flatMap((lane) => [[`circle-${lane}-catchup-batch`, 's-1'], [`circle-${lane}-catchup-batch`, undefined]]));
    for (const payload of sent) await asker({ from: 'member', to: 'asks', payload });
    expect(told).toEqual(LANES.flatMap((lane) => [[lane, 's-1'], [lane, null]]));
  });

  it('…also when there is something to serve, in every piece of the answer', async () => {
    // more than one piece: a lane that pages sends its statements in chunks
    const held = Array.from({ length: 60 }, (_, i) => ({ body: { kind: 'x', hash: `h-${i}`, subject: `s-${i}`, parentHash: null, hlc: i }, sig: 'sig' }));
    const rail = (entryKind) => ({ entryKind, ingest: async () => ({ ok: true }), storedStatements: () => held, catchUpStatements: () => held, checkSigned: () => true });
    const sent = [];
    const agent = { membershipRail: rail('membership'), keyRail: rail('key'), itemsRail: rail('items'), chatRail: rail('chat'), callSkill: async () => ({}), mayServeCircle: async () => true, sendPeerMessage: async (_to, payload) => { sent.push(payload); } };
    const member = makePeerRouter({ handlers: buildCircleLanes({ agent, govRail: rail('governance') }).handlers, logger: {} });
    for (const lane of ['membership', 'key', 'governance', 'items', 'chat']) {
      sent.length = 0;
      await member({ from: 'asks', to: 'member', payload: { subtype: `circle-${lane}-catchup-request`, circleId: 'c1', answerEmpty: true, frontier: [], allowance: 100, asker: 's-1' } });
      expect(sent.flatMap((p) => p.statements).length, `${lane}: nothing was served, so this proves nothing`).toBeGreaterThan(0);
      expect(sent.map((p) => p.asker), lane).toEqual(sent.map(() => 's-1'));
    }
  });
});
