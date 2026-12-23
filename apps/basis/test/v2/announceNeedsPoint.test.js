/**
 * AN ANNOUNCER WITH NO CONNECTION POINT IS TOLD, beside "Also announce", that people nearby cannot join yet: a join
 * leaves only as the joiner's own circle address, which a local network does not carry, so an invite that names no
 * relay cannot be redeemed over the room. The invite builder says so on its answer (never on the wire), and one shared
 * function turns that into the line both shells paint.
 */
import { describe, it, expect, vi } from 'vitest';
import { buildCircleInviteUri } from '../../src/v2/circleInvite.js';
import { announceReachNote } from '../../src/v2/nearbyRoomBinding.js';
import en from '../../src/locales/circle.en.json';

const t = (k) => k.split('.').reduce((o, p) => o?.[p], { circle: en })?.text ?? k;
const callSkill = vi.fn(async (app, op) => (op === 'getCurrentMembershipCode' ? { code: 'C', expiresAt: 1 } : {}));

describe('the announcer is told a connection point is needed', () => {
  it('no relay on the invite: the note; a relay: none', async () => {
    const none = await buildCircleInviteUri({ callSkill, circleId: 'c', adminPeerAddr: 'PUBKEY' });
    expect(none.noRelayPoint).toBe(true);
    expect(announceReachNote(none, t)).toBe(en.invite.announce_nearby_needs_point.text);
    const withRelay = await buildCircleInviteUri({ callSkill, circleId: 'c', adminPeerAddr: 'PUBKEY', relayUrl: 'wss://relay.test' });
    expect('noRelayPoint' in withRelay).toBe(false);
    expect(announceReachNote(withRelay, t)).toBeNull();
  });
  it('the note is the admin\'s own: never on the wire', async () => {
    const none = await buildCircleInviteUri({ callSkill, circleId: 'c', adminPeerAddr: 'PUBKEY' });
    const d = Buffer.from(none.uri.replace(/^onderling-invite:\/\//, '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
    expect(d).not.toMatch(/noRelayPoint/);
  });
});
