// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * AN ADMIN-ONLY ACT IS OFFERED TO AN ADMIN ONLY, IN EVERY "+". A walk on the Samsung (a member) was offered
 * "+ → Announcement" and refused after typing it. The open circle's composer asks the roster and keeps an admin act out
 * while the role is unknown; the person's own "+" (which reads every circle) and the pinned bookmarks composed each
 * circle's availability WITHOUT the viewer, and `makeOpAvailability` reads "no viewer named" as "do not judge the role":
 * every admin act was offered. Now those ask the roster too (`viewerAdminState`), and an unknown role keeps it out.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { attachEntriesFor } from '../../src/v2/attachEntries.js';
import { catalogueManifests } from '../../src/v2/manifestSources.js';
import * as av from '../../src/v2/opAvailability.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const viewerAdminState = (...a) => av.viewerAdminState(...a);
const manifestsByOrigin = Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
const offersAnnouncement = (isAdmin) => attachEntriesFor({
  manifestsByOrigin, availability: av.makeOpAvailability({ manifestsByOrigin, isAdmin }),
}).some((e) => e.opId === 'postAnnouncement');

const roster = (rows) => async (app, op) => {
  if (op === 'whoAmI') return { webid: 'me' };
  if (op === 'listGroupMembers') return { members: rows };
  throw new Error(`unexpected ${app}.${op}`);
};

describe('the role, asked of a circle that is not the open one', () => {
  it('a member: false; an admin: true; not on the roster: false', async () => {
    expect(await viewerAdminState('c1', { callSkill: roster([{ webid: 'me', role: 'member' }]) })).toBe(false);
    expect(await viewerAdminState('c1', { callSkill: roster([{ webid: 'me', role: 'admin' }]) })).toBe(true);
    expect(await viewerAdminState('c1', { callSkill: roster([{ webid: 'other', role: 'admin' }]) })).toBe(false);
  });

  it('cannot be told (no roster, no self, a throw): null', async () => {
    expect(await viewerAdminState('c1', { callSkill: async () => { throw new Error('offline'); } })).toBeNull();
    expect(await viewerAdminState('c1', { callSkill: async (a, op) => (op === 'whoAmI' ? {} : { members: [] }) })).toBeNull();
    expect(await viewerAdminState('c1', { callSkill: async (a, op) => (op === 'whoAmI' ? { webid: 'me' } : {}) })).toBeNull();
    expect(await viewerAdminState('c1', { callSkill: null })).toBeNull();
  });

  it('a persona\'s circle asks for the persona, not the device', async () => {
    const asked = [];
    const call = async (a, op) => { asked.push(op); return { members: [{ webid: 'persona', role: 'admin' }] }; };
    expect(await viewerAdminState('c1', { callSkill: call, self: 'persona' })).toBe(true);
    expect(asked).toEqual(['listGroupMembers']);
  });
});

describe('a "+" drawn before the role answer offers no admin act', () => {
  it('unknown (null) and a member (false): not offered; an admin: offered', () => {
    expect(offersAnnouncement(null)).toBe(false);
    expect(offersAnnouncement(false)).toBe(false);
    expect(offersAnnouncement(true)).toBe(true);
  });

  it('the open circle\'s composer starts unknown on both shells, and redraws when the roster answers', () => {
    const web = read('../../web/v2/circleApp.js');
    expect(web).toMatch(/circleOpAvailability\(id, \{ isAdmin: null \}\)/);
    expect(web).toMatch(/circleOpAvailability\(id, \{ isAdmin: adminStateOf\(role\) \}\)/);
    const mobile = (read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js') + '\n' + read('../../../basis-mobile/src/screens/v2/CircleDetailScreen.js'));
    expect(mobile).toMatch(/useState\(\{ viewerWebid: null, isAdmin: null \}\)/);
    expect(mobile).toMatch(/isAdmin: mandateViewer\.isAdmin/);
  });

  it('the own "+" circles and the pinned bookmarks name the viewer, on both shells', () => {
    const web = read('../../web/v2/circleApp.js');
    const plus = web.slice(web.indexOf('const plusCircles = '), web.indexOf('const plusCircles = ') + 900);
    expect(plus).toMatch(/availability: await circleOpAvailability\(c\.id, \{ isAdmin: await viewerAdminState\(/);
    const pins = web.slice(web.indexOf('const refreshPins = '), web.indexOf('const refreshPins = ') + 700);
    expect(pins).toMatch(/circleOpAvailability\(cid, \{ isAdmin: await viewerAdminState\(/);
    const mobile = (read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js') + '\n' + read('../../../basis-mobile/src/screens/v2/CircleDetailScreen.js'));
    const calls = [...mobile.matchAll(/circleAvailabilityFor\(/g)].map((m) => mobile.slice(m.index, m.index + 400));
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const c of calls) expect(c, c).toMatch(/isAdmin: await viewerAdminState\(/);
  });
});
