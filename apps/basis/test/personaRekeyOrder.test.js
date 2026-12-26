/**
 * The order inside a persona's re-key. Before the first introduction the device keeps the next root (sealed, in its own
 * slot) and what only the phrase can sign. Then three rounds, each over every circle: the introductions, the hand-over to
 * the person's other devices, the retirements. Then the device moves itself, and rotates.
 */
import { describe, it, expect } from 'vitest';
import { deriveCircleAddress, deriveCircleRoot } from '@onderling/core';
import { createPersonaRekey } from '../src/core/agent/personaRekey.js';

const SEED = new Uint8Array(32).fill(7);
const target = (c, epoch = 1) => deriveCircleAddress(deriveCircleRoot(SEED, epoch), c);
/** `lane(c)`: the introduction is said on the lane there (its hash comes back); else by the live announce only. */
function rekeyWith({ signs = true, moves = true, lane = () => true, circles = ['g1', 'g2'], slotWrites = true, vaultWrites = () => true, live = {}, tip = () => 'tip', gone = [], signsWhole = true } = {}) {
  const order = []; const kept = []; const ended = []; const reveals = []; const saidKept = [];
  let at = 'old'; let writes = 0;
  const rt = {
    circleRoot: { epoch: 0, seed: new Uint8Array(32) },
    keepNextRoot: async ({ epoch }) => { if (!slotWrites) throw new Error('disk full'); order.push(`next ${epoch}`); return true; },
    switchCircleRoot: async () => { if (moves === 'throws') throw new Error('disk full'); if (moves) { at = 'new'; order.push('move'); } return moves; },
  };
  const root = { deriveAgentSeed: () => SEED };
  const sign = ({ circleId, address, upTo = tip(circleId, address, at) }) => { reveals.push({ circleId, address, upTo }); return { circleId, address, upTo, reveal: { of: upTo } }; };
  const rekey = createPersonaRekey({
    personas: new Map([['default', rt]]), pidOf: () => 'default', circleSelfRef: () => 'me', circleAddressFor: () => at,
    callSkill: async (app, op) => (op === 'listMyCircles' ? { circles } : { members: [{ webid: 'me', retiredAddresses: gone.map((address) => ({ address })) }] }),
    signsHere: () => signs, takePointFrom: async () => {},
    membersEpoch: { highestEpochOnRows: async () => 0, liveOwnAddresses: async () => new Map(Object.entries(live)) },
    rootMove: { installIn: async () => {}, tell: async () => {} }, speakAsHeard: { moved: () => {} },
    introductions: {
      introduceNext: async (c) => { order.push(`introduce ${c}`); return { told: true, hash: lane(c) ? `intro-${c}` : null }; },
      introduceLeftAgain: async () => false, introduceWhereTheyAnswered: async () => { order.push('tell who is behind'); }, addressesBehind: () => new Map(),
    },
    moveCircleRootHeld: async (pid, cs, move) => move(), handOverCircleRoot: async () => { order.push('hand over'); return { handed: 1, to: 1 }; },
    rotatePastLeft: async (c, left) => { order.push(`rotate ${c} past ${left.join('+')}`); return { circleId: c }; }, keepWhatItOpens: async () => {},
    retireLeft: async ({ circleIds, before }) => circleIds.map((c) => { order.push(`retire ${c} ${before[c]}`); return { circleId: c, address: before[c] }; }),
    sayRetirement: async (k, { ban = true, asKept = false } = {}) => { if (asKept) saidKept.push(k.statement?.body?.hash); order.push(`${ban ? 'retire' : 'retire early'} ${k.circleId} ${k.address} at ${k.upTo}`); return true; },
    owed: {
      keep: async (pid, k) => { writes += 1; if (!vaultWrites(writes)) throw new Error('disk full'); order.push('keep'); kept.push(structuredClone(k)); }, introduced: async () => {},
      notMoved: async () => { ended.push('not moved'); }, interrupted: () => { ended.push('interrupted'); }, ran: async (pid, { retired }) => { ended.push(`ran ${retired.length}`); },
    },
    // the whole statement, by the address presented at that moment, after the one named
    signStatement: async (k, { after }) => (signsWhole ? { body: { hash: `stmt-${k.circleId}-${k.address}`, author: at, parentHash: after } } : null),
    holdActs: (cs) => { order.push(`acts wait in ${cs.join('+')}`); return () => { order.push('acts go'); }; },
    signRetirement: sign, makeCircleRootProofs: () => [{ circleId: 'g1', reveal: { p: 1 } }], liveDevicesOf: async () => ['box'],
  });
  return { order, steps: () => order.filter((x) => !x.startsWith('acts ')), kept, ended, reveals, saidKept, run: (a = {}) => rekey({ root, pid: 'default', circleIds: circles, ...a }), acts: () => order.filter((x) => x !== 'keep' && !x.startsWith('acts ')) };
}

describe('the order inside a re-key', () => {
  it('every introduction, then the hand-over, then every retirement, then the move; the ban and the rotation after it', async () => {
    const t = rekeyWith(); await t.run();
    expect(t.acts()).toEqual([
      'next 1', 'introduce g1', 'introduce g2', 'hand over', 'retire early g1 old at intro-g1', 'retire early g2 old at intro-g2',
      'move', 'rotate g1 past old', 'rotate g2 past old', 'retire g1 old at intro-g1', 'retire g2 old at intro-g2',
    ]);
    expect(t.steps().slice(0, 3), 'both are kept before anybody hears of the next address').toEqual(['keep', 'next 1', 'introduce g1']);
    expect(t.ended).toEqual(['ran 2']);
  });
  it('also before those who are behind hear of it', async () => {
    const t = rekeyWith({ circles: ['g1'] }); await t.run({ behind: [{ circleId: 'g1', epoch: 0, from: 'x' }] });
    expect(t.steps().slice(0, 4)).toEqual(['keep', 'next 1', 'tell who is behind', 'introduce g1']);
  });
  it('one cut leaves the device per address: the kept reveal is replaced in the write that follows its introduction', async () => {
    const t = rekeyWith(); await t.run();
    const cuts = t.kept.map((k) => Object.fromEntries(k.left.map((l) => [l.circleId, [l.upTo, l.early === true, l.ahead === true]])));
    expect(cuts[0], 'made before the first introduction: every circle').toEqual({ g1: ['tip', false, true], g2: ['tip', false, true] });
    expect(cuts[1]).toEqual({ g1: ['intro-g1', true, false], g2: ['tip', false, true] });
    expect(cuts[2]).toEqual({ g1: ['intro-g1', true, false], g2: ['intro-g2', true, false] });
    expect(cuts.at(-1), 'never signed again with another cut').toEqual(cuts[2]);
  });
  it('an introduction by the live announce only has no hash: nothing goes early there, its retirement comes after the move', async () => {
    const t = rekeyWith({ lane: (c) => c === 'g1' }); await t.run();
    expect(t.acts().filter((x) => x.startsWith('retire'))).toEqual(['retire early g1 old at intro-g1', 'retire g1 old at intro-g1', 'retire g2 old']);
    expect(t.kept.at(-1).left.find((l) => l.circleId === 'g2')).toMatchObject({ upTo: 'tip', introduced: true });
    expect(t.kept.at(-1).left.find((l) => l.circleId === 'g2').ahead).toBeFalsy();
  });
  it('the next root could not be kept: nothing is retired before the move, and the devices are handed it where they were', async () => {
    const t = rekeyWith({ slotWrites: false, circles: ['g1'] }); await t.run();
    expect(t.acts()).toEqual(['introduce g1', 'move', 'rotate g1 past old', 'hand over', 'retire g1 old']);
  });
  it('the reveal could not be kept with its new cut: that circle goes the later way', async () => {
    const t = rekeyWith({ vaultWrites: (n) => n !== 2 }); await t.run();
    expect(t.acts().filter((x) => x.startsWith('retire'))).toEqual(['retire early g2 old at intro-g2', 'retire g2 old at intro-g2', 'retire g1 old']);
  });
  it('another device signs: it needs the root before it can rotate, and is handed it once', async () => {
    const t = rekeyWith({ signs: false, lane: () => false, circles: ['g1'] }); await t.run();
    expect(t.acts()).toEqual(['next 1', 'introduce g1', 'hand over', 'move', 'rotate g1 past old', 'retire g1 old']);
  });
  it('what is kept beside the slot lets nobody speak as the person: signatures only, no seed', async () => {
    const t = rekeyWith({ circles: ['g1'] }); await t.run();
    expect(t.kept.at(-1)).toEqual({ epoch: 1, root: { proofs: [{ circleId: 'g1', reveal: { p: 1 } }], to: ['box'] }, left: [{ circleId: 'g1', address: 'old', reveal: { of: 'intro-g1' }, upTo: 'intro-g1', introduced: true, early: true, statement: { body: { hash: 'stmt-g1-old', author: 'old', parentHash: 'intro-g1' } } }] });
  });
  it('the whole statement is kept, signed by the address being left, one after the other: a later start signs nothing', async () => {
    const t = rekeyWith({ live: { g1: ['old', 'never-moved-to'] }, tip: (c, a) => (a === 'old' ? 'tip' : null) }); await t.run();
    const kept = t.kept.at(-1).left.map((l) => [l.circleId, l.address, l.statement?.body?.author, l.statement?.body?.parentHash]);
    expect(kept).toEqual([
      ['g1', 'old', 'old', 'intro-g1'], ['g1', 'never-moved-to', 'old', 'stmt-g1-old'], ['g2', 'old', 'old', 'intro-g2'],
    ]);
  });
  it('before the move the kept statement itself is said, and nothing else of the person is signed from the first introduction until the move', async () => {
    const t = rekeyWith(); await t.run();
    expect(t.saidKept, 'only the two before the move').toEqual(['stmt-g1-old', 'stmt-g2-old']);
    const at = (x) => t.order.indexOf(x);
    expect([at('acts wait in g1+g2') < at('introduce g1'), at('move') < at('acts go'), at('acts go') < at('rotate g1 past old')]).toEqual([true, true, true]);
    const failed = rekeyWith({ moves: 'throws' }); await expect(failed.run()).rejects.toThrow('disk full');
    expect(failed.order, 'a move that failed holds nobody').toContain('acts go');
  });
  it('the statement could not be signed ahead: the retirement still goes early, by its reveal', async () => {
    const t = rekeyWith({ circles: ['g1'], signsWhole: false }); await t.run();
    expect(t.acts()).toContain('retire early g1 old at intro-g1');
    expect(t.kept.at(-1).left[0].statement).toBeUndefined();
  });
  it('the move failed after the retirements went out: nothing kept is dropped, a later try finishes it', async () => {
    const t = rekeyWith({ moves: 'throws' }); await expect(t.run()).rejects.toThrow('disk full');
    expect(t.ended).toEqual(['interrupted']);
  });
  it('the move failed with no next root kept: what was kept for it is dropped', async () => {
    const t = rekeyWith({ moves: 'throws', slotWrites: false }); await expect(t.run()).rejects.toThrow('disk full');
    expect(t.ended).toEqual(['not moved']);
  });
  it('an address of the phrase still live on the own row goes too, also one above the present; never the target, nor one already retired', async () => {
    const live = { g1: ['old', 'never-moved-to', target('g1')], g2: ['old', 'gone-already'] };
    const t = rekeyWith({ live, tip: (c, a) => (a === 'old' ? 'tip' : null), gone: ['gone-already'] }); await t.run();
    expect(t.acts().filter((x) => x.startsWith('retire early'))).toEqual(['retire early g1 old at intro-g1', 'retire early g1 never-moved-to at null', 'retire early g2 old at intro-g2']);
    expect(t.acts()).toContain('rotate g1 past old+never-moved-to');
  });
});
