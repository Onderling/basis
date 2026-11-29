/**
 * The room's reach counts what WENT OUT, in the secure agent's own terms. The two-phone walk: the invite sheet said
 * "Announced to 0 of 2 nearby" while the offer arrived on the other phone. The broadcast counted only `delivered ===
 * true`, but a send that went out answers anything but `delivered: false` (createSecureAgent's convention:
 * `notDeliveredThrows`; a held send is `{held: true, delivered: false}`). One shared rule, `sendWentOut`, the one
 * siblingCarry already spelled inline.
 */
import { describe, it, expect } from 'vitest';
import { createAskChannel } from '../../src/v2/nearbyAskChannel.js';
import { sendWentOut } from '../../src/v2/deliveryState.js';

describe('sendWentOut', () => {
  it('a send that went out, in each shape the agent answers', () => {
    expect(sendWentOut({ held: false, delivered: true, msgId: 'm' })).toBe(true);
    expect(sendWentOut({ msgId: 'm' })).toBe(true);               // a route's raw answer: no `delivered: false`
    expect(sendWentOut({ ok: true })).toBe(true);
  });
  it('held, refused or nothing: not out', () => {
    expect(sendWentOut({ held: true, delivered: false, reason: 'unknown-address' })).toBe(false);
    expect(sendWentOut({ held: false, delivered: false, reason: 'no-eligible-route' })).toBe(false);
    expect(sendWentOut(null)).toBe(false);
    expect(sendWentOut(undefined)).toBe(false);
  });
});

describe('the room broadcast counts what went out', () => {
  it('two peers, both sends went out (no `delivered: true` in the answer): reached 2 of 2', async () => {
    const ch = createAskChannel({
      listPeers: () => [{ pubKey: 'p1' }, { pubKey: 'p2' }],
      sendTo: async () => ({ msgId: 'm' }),
    });
    expect(await ch.broadcastKind('nearby-invite', { invite: {} })).toMatchObject({ reached: 2, peers: 2, sent: 2 });
  });
  it('one held for an unreachable peer: reached 1 of 2', async () => {
    const ch = createAskChannel({
      listPeers: () => [{ pubKey: 'p1' }, { pubKey: 'p2' }],
      sendTo: async (a) => (a === 'p1' ? { held: false, delivered: true } : { held: true, delivered: false }),
    });
    expect(await ch.broadcastKind('nearby-invite', { invite: {} })).toMatchObject({ reached: 1, peers: 2 });
  });
});
