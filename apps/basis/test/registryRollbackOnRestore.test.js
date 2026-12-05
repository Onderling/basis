/**
 * A POD HOST SERVES A GENUINE BUT OLD REGISTRY COPY TO A RESTORING DEVICE (L1299 scenario 4a, Fable's ruling
 * 2026-12-01). The copy is validly sealed to the person's phrase, only older: from before a device was retired, a circle
 * was left, a persona was removed. A device that has READ the pod before keeps resource-level last-write-wins and is
 * safe; a RESTORED device takes a copy it has not read through `mergeUnreadPodCopy`, and the tombstones it could set
 * against it (`unionTombstones`) are only those it already holds: none, on a fresh restore.
 *
 * Each of the three things an old copy can undo is asserted on its own, as the SAFE outcome, and pinned `test.fails`
 * (L1299 (4a)). The pins call the pure merge with the fresh copy and the old one only, so they turn loud only if the
 * merge itself changes; a fix past the registry (a revoke read off a circle's lane) gets its own red-first test at the
 * device list. Not a fix: what a pod host may do to a person who restores is
 * Frits's to weigh (with L1307 (c)/(e)). The consequences past the registry are read from the code, not driven here:
 * a live delegation makes the restored device count the retired one among its own devices and carry its own rows to it
 * (realAgent.js `deviceDelegationsOf` → the own-device addresses); a circle back on the restore list is re-opened and
 * registered on its relay at boot (reopenMemberCircles).
 */
import { describe, it, expect } from 'vitest';
import { setCircleMembership, removeCircleMembership, circleMembershipsOf, deviceDelegationsOf, DEVICE_DELEGATIONS_KEY } from '@onderling/agent-registry';
import { mergeUnreadPodCopy } from '../src/v2/registryCarrier.js';

const DAY = (d) => `2026-11-${String(d).padStart(2, '0')}T10:00:00.000Z`;
const delegation = (revoked) => ({
  profileId: 'default', deviceId: 'old-phone', pubKey: 'pk-old', by: 'root', sig: 'sig', issuedAt: DAY(1),
  ...(revoked ? { revoked: true, revocation: { profileId: 'default', deviceId: 'old-phone', by: 'root', sig: 'sig-revoke' } } : {}),
});
const withDelegation = (props, revoked) => ({ ...props, [DEVICE_DELEGATIONS_KEY]: { mode: 'own', value: { 'old-phone': delegation(revoked) } } });
const body = (agents, updatedAt) => ({ v: 1, agents, updatedAt });

// The OLD copy (Nov 5): the old phone delegated, circle c1 held, persona p-werk present.
const oldProps = withDelegation(setCircleMembership({}, 'c1', { handle: 'me', address: 'relay:me', at: DAY(1) }), false);
const OLD = body([{ agentId: 'default', properties: oldProps }, { agentId: 'p-werk', name: 'Werk', properties: {} }], DAY(5));
// What a fresh restore holds of its own before it reads the pod: nothing of the person's history.
const FRESH = body([{ agentId: 'default', properties: {} }], DAY(28));
// The NEW copy (Nov 25), which the host does not serve: retired, left, persona removed.
const NEW = body([{ agentId: 'default', properties: withDelegation(removeCircleMembership(oldProps, 'c1', { at: DAY(20) }), true) }], DAY(25));

const restoredFrom = (pod) => mergeUnreadPodCopy(FRESH, pod);
const defaultOf = (b) => b.agents.find((a) => a.agentId === 'default');

describe('a restored device served an OLD registry copy (L1299 4a)', () => {
  it('control: served the NEW copy, the restore holds the retire, the leave and no removed persona', () => {
    const r = restoredFrom(NEW);
    expect(deviceDelegationsOf(defaultOf(r))['old-phone']?.revoked).toBe(true);
    expect(Object.keys(circleMembershipsOf(defaultOf(r)))).not.toContain('c1');
    expect(r.agents.some((a) => a.agentId === 'p-werk')).toBe(false);
  });

  // L1299 (4a)(1): proves a RETIRED device comes back in the merged registry from an old copy. The registry stays so; the
  // device list answers it (the person's signed retire on a circle's lane wins: retiredDeviceStaysRetired.test.js)
  it.fails('L1299 4a(1): the retired device stays retired', () => {
    expect(deviceDelegationsOf(defaultOf(restoredFrom(OLD)))['old-phone']?.revoked).toBe(true);
  });

  // L1299 (4a)(2): proves a LEFT circle comes back on the restore list (re-opened and registered at boot) from an old copy
  it.fails('L1299 4a(2): a left circle stays off the restore list', () => {
    expect(Object.keys(circleMembershipsOf(defaultOf(restoredFrom(OLD))))).not.toContain('c1');
  });

  // L1299 (4a)(3): proves a REMOVED persona comes back from an old copy
  it.fails('L1299 4a(3): a removed persona stays removed', () => {
    expect(restoredFrom(OLD).agents.some((a) => a.agentId === 'p-werk')).toBe(false);
  });
});
