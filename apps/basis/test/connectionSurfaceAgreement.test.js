/**
 * THE AGREEMENT: what a connection is OFFERED equals what it can actually REACH.
 *
 * Two layers hold this fact — the DO menu a person ticks (`connectionOpChoices`) and the kernel skills a
 * peer may invoke (`renderA2A`). When two layers hold one fact and nobody pins the agreement, they drift,
 * and both directions of drift are bad in a specific way:
 *
 *   menu offers what the surface refuses → a person ticks an op, the connection is told it may do it, and
 *     the call is denied at the door. The grant lies.
 *   surface exposes what the menu never showed → an op is reachable that nobody chose to delegate. The
 *     grant is silently wider than the person's intent, which is the failure this whole arc exists to stop.
 *
 * So this reads BOTH and forces whoever changes one to change the other, or to decide on purpose that they
 * differ (CLAUDE.md — "when two layers hold the same fact, pin the AGREEMENT, not either value").
 */
import { describe, it, expect } from 'vitest';
import { renderA2A, NEVER_DELEGABLE } from '@onderling/app-manifest';
import { connectionOpChoices } from '../src/v2/connections.js';
import { heavyConnectionOps } from '../src/v2/connectionCeiling.js';
import { paramsManifest } from '../src/v2/paramsManifest.js';
import { householdManifest } from '../../household/manifest.js';
import basisManifest from '../manifest.js';
import { mockTasksManifest } from '../src/core/manifests/mockManifests.js';
import { calendarManifest } from '@onderling-app/calendar/manifest';
import { agentsManifest } from '@onderling-app/agents/manifest';

/** The web shell's CONNECTION_MANIFESTS, mirrored here — the shell itself is a DOM module. */
const MANIFESTS = [paramsManifest, householdManifest, mockTasksManifest, calendarManifest, agentsManifest];
/** The surface as the agent composes it (realAgent.js): the acts too heavy for a connection withheld. */
const surfaceOf = (manifests) => renderA2A(manifests, { callSkill: async () => ({}) }, { never: heavyConnectionOps(manifests) });

describe('the connection surface agrees with the connection menu', () => {
  it('every op the menu offers is reachable over A2A — a ticked op is never refused at the door', () => {
    const offered = connectionOpChoices({ manifests: MANIFESTS }).map((c) => c.opId ?? c.id);
    const reachable = new Set(
      surfaceOf(MANIFESTS)
        .filter((s) => s.policy !== 'never')
        .map((s) => s.id),
    );
    const promisedButRefused = offered.filter((id) => !reachable.has(id));
    expect(promisedButRefused, 'the menu offers ops the A2A surface refuses').toEqual([]);
  });

  it('every op the surface exposes was offerable — nothing is reachable that nobody could choose', () => {
    const offered = new Set(connectionOpChoices({ manifests: MANIFESTS }).map((c) => c.opId ?? c.id));
    const reachable = surfaceOf(MANIFESTS)
      .filter((s) => s.policy !== 'never')
      .map((s) => s.id);
    const reachableButUnoffered = reachable.filter((id) => !offered.has(id));
    expect(
      reachableButUnoffered,
      'the A2A surface exposes ops the menu never showed — a grant wider than anyone chose',
    ).toEqual([]);
  });

  it('the escalation family is withheld on BOTH sides, not just one', () => {
    const offered = new Set(connectionOpChoices({ manifests: MANIFESTS }).map((c) => c.opId ?? c.id));
    const byId = new Map(surfaceOf(MANIFESTS).map((s) => [s.id, s]));
    for (const id of NEVER_DELEGABLE) {
      expect(offered.has(id), `${id} is offered by the menu`).toBe(false);
      // …and where it exists as a declared op, the surface refuses it outright rather than relying on
      // the menu's discretion. A menu is a convention; `never` is the gate.
      if (byId.has(id)) expect(byId.get(id).policy, `${id} is reachable over A2A`).toBe('never');
    }
  });
});

describe('the person\'s registry is theirs — a connection may see what acts for them, nothing more', () => {
  // Every registry WRITE changes who the person is, what they disclose, or who acts for them; every raw registry READ
  // returns their own record, not a release (and getPersonaRelease lets the caller pick the context, so it is a raw
  // read too). A connection may only see what acts for them and what exists — a view screen of their own shows that.
  const MAY_OFFER = ['agents.listAgents', 'agents.viewAgent', 'agents.listCatalogue', 'agents.listDataVersions'];
  it('of the agents ops, the menu offers exactly the four views; every other one is refused at the door', () => {
    const all = agentsManifest.operations.map((o) => `agents.${o.id}`);
    const offered = new Set(connectionOpChoices({ manifests: MANIFESTS }).map((c) => c.opId ?? c.id));
    const skills = surfaceOf(MANIFESTS);
    expect(all.filter((id) => offered.has(id)).sort()).toEqual([...MAY_OFFER].sort());
    for (const id of all.filter((x) => !MAY_OFFER.includes(x))) {
      expect(NEVER_DELEGABLE.has(id), `${id} on the withhold list`).toBe(true);
      expect(skills.find((sk) => sk.id === id)?.policy, `${id} refused at the door`).toBe('never');
    }
  });
});

describe('this device\'s custody is never a connection\'s to act on', () => {
  it('every DEVICE op in ANY manifest is refused at the door and absent from the menu — basis\'s pages too', () => {
    // whatever manifests a door composes (a connection's list, a bot's door): the group is the rule, not a list of ids
    const ALL = [...MANIFESTS, basisManifest];
    const deviceOps = ALL.flatMap((m) => (m.operations ?? []).filter((o) => o.group === 'device').map((o) => `${m.appId ?? m.app}.${o.id}`));
    expect(deviceOps).toContain('basis.screen-add-page');
    const surface = surfaceOf(ALL);
    const reachable = new Set(surface.filter((x) => x.policy !== 'never').map((x) => x.id));
    expect(deviceOps.filter((id) => reachable.has(id)), 'device ops a connection could reach').toEqual([]);
    const offered = new Set(connectionOpChoices({ manifests: ALL }).map((c) => c.id));
    expect(deviceOps.filter((id) => offered.has(id)), 'device ops the menu offers').toEqual([]);
  });

  // The household's `device` group is the device's own custody: enrolling and revoking devices, the recovery
  // file, restore, which persona a circle is joined as, which personas this device runs. A connection acts as
  // the person SOMEWHERE ELSE; none of these is a thing to do to this device from there. Marking an op
  // `group: 'device'` is what puts it out of reach — a new device op cannot be forgotten off the list.
  it('every household device op is refused at the door and absent from the menu', () => {
    const deviceOps = householdManifest.operations.filter((o) => o.group === 'device').map((o) => `household.${o.id}`);
    expect(deviceOps.length).toBeGreaterThan(0);
    expect(deviceOps.filter((id) => !NEVER_DELEGABLE.has(id)), 'device ops a connection could reach').toEqual([]);
    const offered = new Set(connectionOpChoices({ manifests: MANIFESTS }).map((c) => c.id));
    expect(deviceOps.filter((id) => offered.has(id))).toEqual([]);
  });
});
