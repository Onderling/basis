/**
 * A CIRCLE RESTORED FROM A FILE IS NEVER TAKEN AS COMPLETE: a member the file did not know, refused here as a stranger,
 * is asked back once for the membership lane, and only that lane's answer to that ask passes.
 */
import { describe, it, expect } from 'vitest';
import { createRestoredCircleAskBack } from '../../src/v2/restoredCircleAskBack.js';

const BATCH = 'membership-catchup-batch';
const S = 'circle-s';
const BEA = 'addr-bea';

describe('the ask-back of a circle restored from a file', () => {
  it('asks a stranger back once, and a second request from the same stranger asks nothing', () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.mark([S]);
    const first = ab.strangerRefused(S, BEA);
    expect(first, 'asked back').toBeTruthy();
    expect(ab.strangerRefused(S, BEA), 'the same stranger again: nothing').toBeNull();
    expect(ab.strangerRefused(S, 'addr-cas'), 'another address: its own one ask').toBeTruthy();
  });

  it('asks nothing in a circle that is not marked, or after the first member lane folded there', () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    expect(ab.strangerRefused(S, BEA), 'not restored from a file').toBeNull();
    ab.mark([S]);
    ab.memberLaneFolded(S);
    expect(ab.strangerRefused(S, BEA), 'cleared at the first member lane folded').toBeNull();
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

  it('awaits nothing more once the circle is cleared', () => {
    const ab = createRestoredCircleAskBack({ askerId: () => 'start-1', batchSubtype: BATCH });
    ab.mark([S]);
    const asker = ab.strangerRefused(S, BEA);
    ab.memberLaneFolded(S);
    expect(ab.awaits(S, BEA)).toBe(false);
    expect(ab.admits(S, BEA, { subtype: BATCH, circleId: S, asker })).toBe(false);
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
});
