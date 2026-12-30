// An op only an admin may run (`role: 'admin'`, the word the circle menu entries already use) is not offered to a member
// the roster says is not one. Availability judges it only when the caller says who the viewer is: the bot and the slash
// door ask without a viewer, and there the op's own handler stays the gate, so an admin is never refused by a guess.
import { describe, it, expect } from 'vitest';
import { makeOpAvailability, UNAVAILABLE, UNAVAILABLE_KEYS } from '../../src/v2/opAvailability.js';
import { attachEntriesFor } from '../../src/v2/attachEntries.js';
import pinboardManifest from '../../../pinboard/manifest.js';

const manifestsByOrigin = { pinboard: pinboardManifest };

describe('an admin-only op and the viewer\'s role', () => {
  it('the announcement declares it is for an admin', () => {
    expect(pinboardManifest.operations.find((o) => o.id === 'postAnnouncement')?.role).toBe('admin');
  });
  it('a known non-admin: hidden, said as admin-only; a known admin: available', () => {
    const member = makeOpAvailability({ manifestsByOrigin, isAdmin: false }).of('postAnnouncement');
    expect(member).toEqual({ state: 'hidden', reason: UNAVAILABLE.ROLE });
    expect(UNAVAILABLE_KEYS[UNAVAILABLE.ROLE]).toBe('circle.op.admin_only');
    expect(makeOpAvailability({ manifestsByOrigin, isAdmin: true }).of('postAnnouncement').state).toBe('available');
  });
  it('asked, not yet answered (null): greyed; not asked at all: the handler gates, availability says nothing', () => {
    expect(makeOpAvailability({ manifestsByOrigin, isAdmin: null }).of('postAnnouncement')).toEqual({ state: 'greyed', reason: UNAVAILABLE.ROLE });
    expect(makeOpAvailability({ manifestsByOrigin }).of('postAnnouncement').state).toBe('available');
  });
  it('an op with no role is not touched by the viewer', () => {
    expect(makeOpAvailability({ manifestsByOrigin, isAdmin: false }).of('postRequest').state).toBe('available');
  });
});

describe('the "+" offers the announcement to an admin only', () => {
  const plus = (isAdmin) => attachEntriesFor({ manifestsByOrigin, availability: makeOpAvailability({ manifestsByOrigin, isAdmin }) })
    .filter((e) => e.opId === 'postAnnouncement');
  it('an admin has it, named as the admin screen names it', () => {
    expect(plus(true).map((e) => e.label)).toEqual(['circle.admin.announce']);
  });
  it('a member has not; nor has anyone while the roster has not answered (it would tap into a refusal)', () => {
    expect(plus(false)).toEqual([]);
    expect(plus(null)).toEqual([]);
  });
});
