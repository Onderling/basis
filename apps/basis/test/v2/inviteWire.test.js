/**
 * A CIRCLE INVITE A CAMERA CAN READ (Frits 2026-12-23: the codes are too dense on some screens and cameras). Measured on
 * a real invite from that day's walk: 735 characters, QR version 22 (105 modules a side) at the level the phone draws.
 * The wire form is now the shared field codec (keys and ids as raw bytes, a rule's word as one byte), in base32, which a
 * QR packs in alphanumeric mode and which is safe inside the web's `?join=` link. Lossless: every field comes back as
 * it went in, the ones the codec does not name included.
 */
import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import { encodeInviteUri, encodeMembershipCodeUrl } from '../../src/core/wizards/createGroupState.js';
import { decodeInvite } from '../../src/core/wizards/joinGroupState.js';
import { decodeInviteUri } from '@onderling/core';

// the walk's invite (Club Zuid), its addresses replaced by test ones of the same shape
const CLUB = {
  kind: 'membershipCode', groupId: '0123456789abcdef01234567', code: 'CODE1234test', expiresAt: 1798042865113,
  adminPeerAddr: 'aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY5zA7bC9d',
  rules: {
    accessPolicy: 'invite-only', leavePolicy: 'anyone', conflictPolicy: 'admin-decides',
    purpose: 'Staying in touch and arranging things together', keyRotationMode: 'admin-only', rotationDays: 30,
    inviteExpiresInHours: 1, inviteMaxRedemptions: 15, storage: { policy: 'none' }, version: 1, name: 'Club Zuid',
  },
  name: 'Club Zuid', relayUrl: 'wss://relay.test',
};
const read = (uri) => { const st = {}; decodeInvite(uri, st); return st; };

describe('the invite on the wire', () => {
  it('comes back exactly as it went in', () => {
    expect(decodeInviteUri(encodeInviteUri(CLUB))).toEqual(CLUB);
    expect(read(encodeInviteUri(CLUB))).toEqual({ invite: CLUB });
  });

  it('keeps what the codec does not name: capabilities, apps, the pod, an NKN address, an unknown rule', () => {
    const more = {
      ...CLUB, adminNknAddr: 'a'.repeat(64), capabilities: { chat: { optOut: true } }, apps: ['tasks'],
      offeringsMatching: true, podBacked: true, podUrl: 'https://pod.test/c/', future: 7,
      rules: { ...CLUB.rules, somethingNew: 'x', inviteMaxRedemptions: 1000 },
    };
    expect(decodeInviteUri(encodeInviteUri(more))).toEqual(more);
  });

  it('a camera reads it: the walk invite needs QR version 12 at most (was 22)', () => {
    const uri = encodeMembershipCodeUrl(CLUB);
    expect(QRCode.create(uri, { errorCorrectionLevel: 'M' }).version).toBeLessThanOrEqual(12);
    expect(uri).toMatch(/^onderling-invite:\/\/[0-9A-Z]+$/);    // the body in alphanumeric mode, safe in a URL query
  });

  it('a cut or altered code is refused, never half read', () => {
    const uri = encodeInviteUri(CLUB);
    expect(decodeInviteUri(uri.slice(0, uri.length - 9))).toBeNull();
    expect(decodeInviteUri('onderling-invite://NOT*BASE32')).toBeNull();
    expect(read(uri.slice(0, uri.length - 9)).inviteParseError).toBeTruthy();
  });
});

describe('what only LOOKS like a key comes back as it was', () => {
  it('a name that reads as hex or base64url, and negative or fractional numbers, are unchanged', () => {
    const odd = {
      ...CLUB, name: 'deadbeef', code: 'Vrienden', groupId: 'DEADBEEF00', adminPeerAddr: 'abcdefgh',
      expiresAt: -5, future: 1.5, rules: { ...CLUB.rules, name: 'Vrienden', rotationDays: -1, inviteExpiresInHours: 0.5 },
    };
    expect(decodeInviteUri(encodeInviteUri(odd))).toEqual(odd);
  });
});
