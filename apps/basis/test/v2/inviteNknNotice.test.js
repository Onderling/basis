/**
 * The line under an invite made with no connection point (decision 2026-12-03: NKN stays on for the admin persona
 * until the invite ends, and the admin is told so). Since a join over NKN needs a circle that keeps a shared pod
 * (`redeemMayAskOverNkn`, the admin refuses `circle-cannot-reach-you` otherwise), the line says who can join only
 * where someone can: with no pod it says that nobody can join with this invite.
 */
import { describe, it, expect, vi } from 'vitest';
import { buildCircleInviteUri } from '../../src/v2/circleInvite.js';
import { tEn } from '../support/bundleTranslator.js';

const callSkill = vi.fn(async (_app, op) => (op === 'getCurrentMembershipCode' ? { code: 'C', expiresAt: 1 } : {}));
const inviteNkn = async (a) => ({ nknAddr: 'nkn-addr', keptOn: !!a.noConnectionPoint });

describe('the NKN line under an invite with no connection point', () => {
  it('a circle with a shared pod: a persona with NKN on can join over it', async () => {
    const r = await buildCircleInviteUri({ callSkill, circleId: 'c', inviteNkn, podBacked: true, podUrl: 'https://pod.example.test/c/' });
    expect(r.nknKeptOn).toBe(true);
    expect(r.nknNotice).toBe('circle.invite.nkn_kept_on');
  });

  it('a circle with no pod: the line says nobody can join with this invite', async () => {
    const r = await buildCircleInviteUri({ callSkill, circleId: 'c', inviteNkn });
    expect(r.nknNotice).toBe('circle.invite.nkn_kept_on_no_pod');
    expect(tEn(r.nknNotice)).toMatch(/nobody can join/i);
    expect(tEn(r.nknNotice)).not.toMatch(/can join over it/i);
  });

  it('with a connection point there is no line', async () => {
    const r = await buildCircleInviteUri({ callSkill, circleId: 'c', inviteNkn, relayUrl: 'wss://relay.test' });
    expect('nknNotice' in r).toBe(false);
  });
});
