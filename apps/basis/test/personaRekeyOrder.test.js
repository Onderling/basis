/**
 * The order inside a persona's re-key: what only the root can sign is kept BEFORE the move, without the next root's seed;
 * and the person's other devices hold the next root BEFORE the address they stand at is retired.
 */
import { describe, it, expect } from 'vitest';
import { createPersonaRekey } from '../src/core/agent/personaRekey.js';

const G = 'circle-1';
function rekeyWith({ signs = true, moves = true } = {}) {
  const order = []; const kept = []; const ended = [];
  let at = 'old';
  const rt = { circleRoot: { epoch: 0, seed: new Uint8Array(32) }, switchCircleRoot: async () => { if (moves) { at = 'new'; order.push('move'); } return moves; } };
  const root = { deriveAgentSeed: () => new Uint8Array(32).fill(7) };
  const rekey = createPersonaRekey({
    personas: new Map([['default', rt]]), pidOf: () => 'default', circleSelfRef: () => 'me', circleAddressFor: () => at,
    callSkill: async () => ({ circles: [G], members: [] }), signsHere: () => signs, takePointFrom: async () => {},
    membersEpoch: { highestEpochOnRows: async () => 0 }, rootMove: { installIn: async () => {}, tell: async () => {} }, speakAsHeard: { moved: () => {} },
    introductions: { introduceNext: async () => { order.push('introduce'); return 'told'; }, introduceLeftAgain: async () => false, introduceWhereTheyAnswered: async () => {}, addressesBehind: () => new Map() },
    moveCircleRootHeld: async (pid, circles, move) => move(), handOverCircleRoot: async () => { order.push('hand over'); return { handed: 1, to: 1 }; },
    rotatePastLeft: async () => { order.push('rotate'); return { circleId: G }; }, keepWhatItOpens: async () => {},
    retireLeft: async () => { order.push('retire'); return [{ circleId: G, address: 'old' }]; },
    owed: {
      keep: async (pid, k) => { order.push('keep'); kept.push(k); }, introduced: async () => {},
      notMoved: async () => { ended.push('not moved'); }, ran: async () => { ended.push('ran'); },
    },
    signRetirement: ({ circleId, address }) => ({ circleId, address, reveal: { r: 1 }, upTo: 'tip' }),
    makeCircleRootProofs: () => [{ circleId: G, reveal: { p: 1 } }], liveDevicesOf: async () => ['box'],
  });
  return { order, kept, ended, run: () => rekey({ root, pid: 'default', circleIds: [G] }) };
}

describe('the order inside a re-key', () => {
  it('this device signs: introduce, keep, move, rotate, hand over, retire', async () => {
    const t = rekeyWith(); await t.run();
    expect(t.order).toEqual(['introduce', 'keep', 'move', 'rotate', 'hand over', 'retire']);
    expect(t.ended).toEqual(['ran']);
  });
  it('another device signs: it needs the root before it can rotate, and is handed it once', async () => {
    const t = rekeyWith({ signs: false }); await t.run();
    expect(t.order).toEqual(['introduce', 'keep', 'move', 'hand over', 'rotate', 'retire']);
  });
  it('what is kept lets nobody speak as the person: signatures only, no seed', async () => {
    const t = rekeyWith(); await t.run();
    expect(t.kept).toEqual([{ epoch: 1, root: { proofs: [{ circleId: G, reveal: { p: 1 } }], to: ['box'] }, left: [{ circleId: G, address: 'old', reveal: { r: 1 }, upTo: 'tip', introduced: true }] }]);
  });
  it('a move that did not happen: what was kept for it is dropped', async () => {
    const t = rekeyWith({ moves: false }); await t.run();
    expect(t.ended).toEqual(['not moved']);
  });
});
