/**
 * THE CONTENT LANES ASK THREE MEMBERS, NOT ALL (the start burst, 2026-11-20).
 *
 * A start asked every member of every circle for each lane's missing statements at once: with 5 circles of 15 that is
 * 75 requests per lane. The content lanes (items, chat) now ask three per circle: this person's own other devices
 * first, the rest picked at random by this device at each start. They WIDEN to the next three when nobody of the asked
 * answered within a short wait, and when an answer leaves a GAP (a statement whose predecessor this device still lacks):
 * a member who answers with less than it holds must not end the catch-up. A member with nothing missing answers with an
 * empty batch, so silence means "not reached".
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { makeFrontierReplay } from '../../src/v2/frontierReplay.js';

const CIRCLE = 'circle:few';
const SUBTYPES = { request: 'lane-few-request', batch: 'lane-few-batch' };
const ME = 'me-webid';
const MINE = 'me-addr-here';
const SIBLING = 'me-device-phone';   // the phone's DEVICE address (the device map), never a circle address
const OWN_ROW_OTHER = 'me-addr-old';     // another address on this person's own row: never asked as a member

/** A bare rail: statements are bodies with a hash and an optional parent; ingest stores whatever arrives. */
function fakeRail(initial = []) {
  const stored = [...initial];
  return {
    storedStatements: () => stored.map((body) => ({ body })),
    ingest: async (_cid, s) => { if (stored.some((b) => b.hash === s.body.hash)) return { ok: true, existed: true }; stored.push(s.body); return { ok: true }; },
  };
}
/** A roster of 12 others plus this person's own row (this device's address and an older one); the sibling is in the device map. */
const roster = (n = 12) => [
  { webid: ME, circleAddress: MINE, circleAddresses: [MINE, OWN_ROW_OTHER] },
  ...Array.from({ length: n }, (_, i) => ({ webid: `w${i}`, circleAddress: `a${i}` })),
];
const callSkillFor = (rows) => async (app, op) => (op === 'listGroupMembers' ? { members: rows } : null);

function replay({ rail = fakeRail(), askWaitMs = 1000, sent = [] } = {}) {
  const r = makeFrontierReplay({ mayServe: () => true,
    rail,
    sendToPeer: (addr, payload) => { sent.push({ addr, payload }); },
    subtypes: SUBTYPES,
    selfWebid: ME,
    askFew: 3,
    askWaitMs,
    ownAddressFor: () => MINE,
    ownDevicesIn: async () => [SIBLING],
  });
  return { r, sent, rail };
}
const asked = (sent) => sent.filter((s) => s.payload.subtype === SUBTYPES.request).map((s) => s.addr);

afterEach(() => { vi.useRealTimers(); });

describe('a content lane asks three members per circle', () => {
  it('asks three others, and this person\'s own other devices ON TOP (first); never this device itself', async () => {
    const { r, sent } = replay();
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    const a = asked(sent);
    expect(a.length).toBe(4);
    expect(a[0]).toBe(SIBLING);
    expect(a.filter((x) => /^a\d+$/.test(x)).length, 'three others').toBe(3);
    expect(a).not.toContain(MINE);
    expect(a, 'the own row is no member').not.toContain(OWN_ROW_OTHER);
  });

  it('three MEMBERS, each at every address on their row: a member with two addresses is still one of the three', async () => {
    vi.useFakeTimers();
    const rows = [{ webid: ME, circleAddress: MINE }, ...Array.from({ length: 5 }, (_, i) => ({ webid: `w${i}`, circleAddress: `a${i}`, circleAddresses: [`a${i}`, `b${i}`] }))];
    const { r, sent } = replay();
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(rows) });
    const first = asked(sent).filter((x) => x !== SIBLING);   // the own device is asked on top
    const members = new Set(first.map((x) => x.slice(1)));
    expect(members.size, 'three members').toBe(3);
    expect(first.length, 'each at both addresses').toBe(6);
    // the second address answers: that is the member's answer, nobody more is asked
    await r.onBatch(first.find((x) => x.startsWith('b')), { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false });
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(sent).length).toBe(7);
  });

  it('the pick differs between starts (picked at random by this device)', async () => {
    const picks = new Set();
    for (let i = 0; i < 12; i += 1) {
      const { r, sent } = replay();
      await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
      picks.add(asked(sent).slice(1).sort().join(','));
    }
    expect(picks.size).toBeGreaterThan(1);
  });

  it('widens to the next three when nobody answered within the wait; not when someone answered', async () => {
    vi.useFakeTimers();
    const quiet = replay();
    await quiet.r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(quiet.sent).length, 'silence: three more asked').toBe(7);

    const answered = replay();
    await answered.r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    const first = asked(answered.sent)[1];
    await answered.r.onBatch(first, { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false });
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(answered.sent).length, 'an answer (even an empty one): nobody more asked').toBe(4);
  });

  it('an answer counts only from a member asked in this ask: an unasked member\'s empty batch does not stop the widening', async () => {
    vi.useFakeTimers();
    const { r, sent } = replay();
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    const unasked = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'].find((x) => !asked(sent).includes(x));
    await r.onBatch(unasked, { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false });
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(sent).length, 'still widened after the wait').toBe(7);
  });

  it('an answer from this person\'s own device alone does not end the wait while the others are silent', async () => {
    vi.useFakeTimers();
    const { r, sent } = replay();
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    await r.onBatch(SIBLING, { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false });
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(sent).length, 'my own device said nothing new; the three others were silent: widened').toBe(7);
  });

  it('with no other member to ask, this person\'s own devices suffice', async () => {
    vi.useFakeTimers();
    const { r, sent } = replay();
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster(0)) });
    expect(asked(sent)).toEqual([SIBLING]);
    await r.onBatch(SIBLING, { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false });
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(sent)).toEqual([SIBLING]);
  });

  it('widens at once when an answer leaves a gap: a statement whose predecessor this device lacks', async () => {
    const { r, sent } = replay({ rail: fakeRail([{ hash: 'h0' }]) });
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    const from = asked(sent)[1];
    // this member holds h1 -> h2 but sends only h2: h1 is missing here
    await r.onBatch(from, { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [{ body: { hash: 'h2', parentHash: 'h1' } }], seq: 0, done: true, more: false });
    expect(asked(sent).length, 'a gap: three more asked at once').toBe(7);
  });
});

describe('serving: nothing missing is an answer too', () => {
  it('a member with nothing the asker lacks answers with an empty batch, not silence', async () => {
    const sent = [];
    const r = makeFrontierReplay({ mayServe: () => true, rail: fakeRail([{ hash: 'h0' }]), sendToPeer: (addr, payload) => { sent.push({ addr, payload }); }, subtypes: SUBTYPES });
    await r.onRequest('asker', { subtype: SUBTYPES.request, circleId: CIRCLE, frontier: ['h0'], limit: 50 });
    expect(sent.map((s) => s.payload)).toEqual([{ subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false }]);
  });

  it('widens once when the answers leave a named hole open, and not again for one nobody can fill', async () => {
    vi.useFakeTimers();
    const bodies = [{ author: 'x', hash: 'x1' }, { author: 'x', hash: 'x3', parentHash: 'x2' }];
    const rail = { ...fakeRail(bodies) }; rail.statementsAsArrived = rail.storedStatements;
    const { r, sent } = replay({ rail });
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    expect(sent[0].payload.lacks).toEqual(['x2']);
    const empty = { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false };
    await r.onBatch(asked(sent)[1], empty);
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(sent).length, 'the first asked lacked it too: three more asked').toBe(7);
    await r.onBatch(asked(sent)[5], empty);
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked(sent).length, 'nobody more at this start').toBe(7);
  });

  it('does not widen when the first answer fills the named hole', async () => {
    vi.useFakeTimers();
    const rail = { ...fakeRail([{ author: 'x', hash: 'x1' }, { author: 'x', hash: 'x3', parentHash: 'x2' }]) }; rail.statementsAsArrived = rail.storedStatements;
    const { r, sent } = replay({ rail });
    await r.requestCircle(CIRCLE, { callSkill: callSkillFor(roster()) });
    await r.onBatch(asked(sent)[1], { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [{ body: { author: 'x', hash: 'x2', parentHash: 'x1' } }], seq: 0, done: true, more: false });
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked(sent).length).toBe(4);
  });
});
