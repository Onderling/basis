/**
 * A STRANGER REFUSED IN A CIRCLE IS ASKED BACK ONCE for the membership lane, and only that lane's answer to that ask
 * passes: a member a recovery file did not know, and a newcomer whose admin's introduction never left her device. The
 * restored-from-file mark is kept beside it, and asks nothing of its own.
 */
import { describe, it, expect } from 'vitest';
import { createRestoredCircleAskBack, isAskBack, ASK_BACK_MAX, ASK_BACK_WINDOW_MS, ASK_BACK_HOLD_MAX } from '../../src/v2/restoredCircleAskBack.js';

const BATCH = 'membership-catchup-batch';
const S = 'circle-s';
const BEA = 'addr-bea';
const by = (authorRef) => ({ body: { payload: { authorRef } } });

describe('the ask-back of a circle restored from a file', () => {
  it('asks a stranger back once, and a second request from the same stranger asks nothing', () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.mark([S]);
    const first = ab.strangerRefused(S, BEA);
    expect(first, 'asked back').toBeTruthy();
    expect(ab.strangerRefused(S, BEA), 'the same stranger again: nothing').toBeNull();
    expect(ab.strangerRefused(S, 'addr-cas'), 'another address: its own one ask').toBeTruthy();
  });

  it('asks back in a circle that is not marked too, and a mark that clears asks the same address nothing again', async () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    expect(ab.strangerRefused('circle-t', BEA), 'a circle never restored from a file: a newcomer is asked too').toBeTruthy();
    ab.mark([S]);
    expect(ab.strangerRefused(S, BEA)).toBeTruthy();
    await ab.landed(S, by('bea'), { selfRef: 'me', membersOf: async () => [{ webid: 'bea' }] });
    expect(ab.isMarked(S), 'cleared at the first statement of another member').toBe(false);
    expect(ab.strangerRefused(S, BEA), 'asked once: the clearing does not ask again').toBeNull();
  });

  it('asks only an address the circle never bound; a read that fails, or no reader, asks nobody', async () => {
    const sent = [];
    const make = (boundOf) => { const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH, boundOf }); ab.setSend((c, a) => { sent.push(a); }); return ab; };
    const settle = () => new Promise((go) => { setTimeout(go, 0); });
    const known = make(async () => ['addr-removed', 'addr-retired']);
    known.askBack(S, 'addr-removed'); known.askBack(S, 'addr-retired'); known.askBack(S, BEA);
    await settle();
    expect(sent, 'a removed member and a retired address are known: refused unasked; the newcomer is asked').toEqual([BEA]);
    expect(known.awaits(S, 'addr-removed'), 'nothing awaited from a known address: the sender check refuses it').toBe(false);
    sent.length = 0;
    make(async () => { throw new Error('no roster'); }).askBack(S, BEA);
    make(async () => null).askBack(S, BEA);
    make(null).askBack(S, BEA);
    await settle();
    expect(sent, 'fail closed').toEqual([]);
  });

  it('holds what an asked address sends besides the answer, and delivers it once that address may speak there', async () => {
    let member = false;
    const got = [];
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.strangerRefused(S, BEA);
    const io = { ownAddressOf: (c) => (c === S ? 'my-s' : null), isMember: () => member, deliver: (e) => { got.push(e.payload.text); } };
    expect(ab.receive({ from: BEA, to: 'my-s', payload: { subtype: 'chat-line', circleId: S, text: 'one' } }, io)).toEqual({ refused: true, held: true });
    expect(ab.receive({ from: BEA, to: 'my-s', payload: { subtype: 'chat-line', circleId: S, text: 'two' } }, io)).toEqual({ refused: true, held: true });
    expect(ab.rosterGained(S), 'not a member yet: still held').toBe(0);
    member = true;
    expect(ab.rosterGained(S), 'a member now: both, in order').toBe(2);
    await new Promise((go) => { setTimeout(go, 0); });
    expect(got).toEqual(['one', 'two']);
    expect(ab.rosterGained(S), 'nothing is delivered twice').toBe(0);
  });

  it('holds at most so many from one address, and nothing past the window', () => {
    let t = 0;
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH, now: () => t });
    ab.strangerRefused(S, BEA);
    const io = { ownAddressOf: () => 'my-s', isMember: () => true, deliver: () => {} };
    const line = () => ab.receive({ from: BEA, to: 'my-s', payload: { subtype: 'chat-line', circleId: S } }, { ...io, isMember: () => false });
    for (let i = 0; i < Number(ASK_BACK_HOLD_MAX); i += 1) expect(line()).toEqual({ refused: true, held: true });
    expect(line(), 'one past the most: dropped').toEqual({ refused: true });
    t += Number(ASK_BACK_WINDOW_MS);
    expect(ab.rosterGained(S), 'the window ended: nothing held').toBe(0);
    void io;
  });

  it('lets through only the membership answer from that address, naming that ask', () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.mark([S]);
    const asker = ab.strangerRefused(S, BEA);
    expect(ab.awaits(S, BEA), 'an answer is awaited from Bea').toBe(true);
    expect(ab.awaits(S, 'addr-cas'), '…from nobody else').toBe(false);
    expect(ab.admits(S, BEA, { subtype: BATCH, circleId: S, asker })).toBe(true);
    expect(ab.admits(S, BEA, { subtype: 'chat-line', circleId: S, asker }), 'another subtype').toBe(false);
    expect(ab.admits(S, BEA, { subtype: BATCH, circleId: S, asker: 'start-1/other' }), 'another ask').toBe(false);
    expect(ab.admits(S, BEA, { subtype: BATCH, circleId: 'circle-t', asker }), 'another circle').toBe(false);
    expect(ab.admits(S, 'addr-cas', { subtype: BATCH, circleId: S, asker }), 'another address').toBe(false);
  });

  it('an ask made while the circle was marked is still awaited once the mark clears', async () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.mark([S]);
    const asker = ab.strangerRefused(S, BEA);
    await ab.landed(S, by('bea'), { selfRef: 'me', membersOf: async () => [{ webid: 'bea' }] });
    expect(ab.awaits(S, BEA)).toBe(true);
    expect(ab.admits(S, BEA, { subtype: BATCH, circleId: S, asker })).toBe(true);
  });

  it('the receive admits the answer at my circle address, drops anything else the asked address sends there, and leaves the rest alone', () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.mark([S]);
    const asker = ab.strangerRefused(S, BEA);
    const mine = (c) => (c === S ? 'my-s' : null);
    const notMember = () => false;
    expect(ab.received({ from: BEA, to: 'my-s', payload: { subtype: BATCH, circleId: S, asker } }, mine, notMember)).toBe('admit');
    expect(ab.received({ from: BEA, to: 'my-s', payload: { subtype: 'chat-line', circleId: S } }, mine, notMember)).toBe('drop');
    expect(ab.received({ from: BEA, to: 'my-device', payload: { subtype: 'hello' } }, mine, notMember), 'not to the circle address').toBeNull();
    expect(ab.received({ from: 'addr-cas', to: 'my-s', payload: { subtype: BATCH, circleId: S, asker } }, mine, notMember), 'not asked back').toBeNull();
    expect(ab.received({ from: BEA, to: 'my-s', payload: { subtype: 'chat-line', circleId: S } }, mine, () => true), 'a member now: as any member').toBeNull();
  });

  it('stays marked for anything but a member\'s own landed statement', async () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.mark([S]);
    const members = [{ webid: 'me' }, { webid: 'bea' }];
    await ab.landed(S, by('me'), { selfRef: 'me', membersOf: async () => members });
    expect(ab.isMarked(S), 'my own statement').toBe(true);
    await ab.landed(S, by('zed'), { selfRef: 'me', membersOf: async () => members });
    expect(ab.isMarked(S), 'signed by someone who is no member').toBe(true);
    await ab.landed(S, by('bea'), { selfRef: 'me', membersOf: async () => { throw new Error('no roster'); } });
    expect(ab.isMarked(S), 'the roster cannot be read').toBe(true);
    await ab.landed(S, by('me'), { selfRef: 'me', membersOf: async () => members });
    expect(ab.isMarked(S), 'Bea\'s landed before the one that made her a member').toBe(false);
  });

  it('keeps the mark over a restart, and its clearing too; an unreadable one marks nothing', async () => {
    const m = new Map();
    const vault = { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } };
    const start = async () => { const ab = createRestoredCircleAskBack({ askerId: () => 'start', batchSubtype: BATCH, vault }); await ab.load(); return ab; };
    await (await start()).mark([S, 'circle-t']);
    const second = await start();
    expect([second.isMarked(S), second.isMarked('circle-t')]).toEqual([true, true]);
    await second.landed(S, by('bea'), { selfRef: 'me', membersOf: async () => [{ webid: 'bea' }] });
    const third = await start();
    expect([third.isMarked(S), third.isMarked('circle-t')]).toEqual([false, true]);
    for (const k of m.keys()) m.set(k, '{not json');
    expect((await start()).isMarked('circle-t')).toBe(false);
  });

  it('asks at most so many addresses in a window, per circle; one not asked then is asked later', () => {
    let t = 0;
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH, now: () => t });
    ab.mark([S, 'circle-t']);
    const max = Number(ASK_BACK_MAX);
    for (let i = 0; i < max; i += 1) expect(ab.strangerRefused(S, `zed-${i}`)).toBeTruthy();
    expect(ab.strangerRefused(S, BEA), 'the circle asked as many as it may').toBeNull();
    expect(ab.strangerRefused('circle-t', BEA), 'another circle has its own').toBeTruthy();
    t = Number(ASK_BACK_WINDOW_MS);
    expect(ab.strangerRefused(S, BEA), 'the window has passed: Bea is not shut out').toBeTruthy();
    expect(ab.strangerRefused(S, 'zed-0'), 'asked once per start').toBeNull();
  });
  it('an ask-back is told by its id (its question and its answer); any other ask is not one', () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'ask-start', batchSubtype: BATCH });
    const id = ab.strangerRefused(S, BEA);
    expect(isAskBack({ subtype: 'membership-catchup-request', circleId: S, asker: id })).toBe(true);
    expect(isAskBack({ subtype: BATCH, circleId: S, asker: id })).toBe(true);
    for (const asker of ['ask-start', 'ask-start/members-1', undefined, 'x'.repeat(80) + '/ask-back-1']) {
      expect(isAskBack({ subtype: BATCH, circleId: S, asker }), String(asker)).toBe(false);
    }
  });
});
