/**
 * A member who leaves tells the circle once, and a copy can be lost. An admin who lands the leave tells the circle again:
 * the same signed statement, the same message id. Three real nodes on a real relay; the leaver's copy to the third
 * member is dropped on purpose. That member's own catch-up may bring the leave too, so the admin's copy itself is checked. (The last admin leaving, where a member who is
 * no admin tells it: lastAdminLeaveReachesCaretaker.relay.test.js.)
 */
import { describe, it, expect, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootAppCircle, rosterOf, hasMember, untilTrue } from '../../../e2e-journeys/journeys/_app.mjs';
import { MEMBERSHIP_BROADCAST } from '../../src/v2/membershipRail.js';

let CIRCLE;

describe('a member leaves and the copy to another member is lost', () => {
  let relay; let circle;
  afterAll(async () => { await circle?.close?.(); await relay?.close?.(); });

  it('the admin who landed the leave tells the circle, so the other member drops the one who left', async () => {
    relay = await startJourneyRelay();
    circle = await bootAppCircle({ relayUrl: relay.url, setId: (id) => { CIRCLE = id; }, handles: ['anne', 'bram', 'cato'] });
    const [anne, bram, cato] = circle.people;
    const at = { anne: anne.agent.circleAddressFor(CIRCLE), bram: bram.agent.circleAddressFor(CIRCLE) };
    const live = cato._routerRef.fn;
    const leaveFrom = [];   // whose copy of the leave reached Cato's device
    cato._routerRef.fn = (env) => {
      const p = env?.payload;
      if (p?.subtype === MEMBERSHIP_BROADCAST && p?.event?.body?.kind === 'leave') {
        leaveFrom.push(env.from);
        if (env.from === at.bram || env.from === bram.pubKey) return undefined;
      }
      return live?.(env);
    };
    expect(hasMember(await rosterOf(cato, CIRCLE), bram.pubKey), 'Cato has Bram on the roster first').toBe(true);
    const left = await bram.agent.callSkill('pinboard', 'leaveGroup', { groupId: CIRCLE, confirm: true });
    expect(left?.error, JSON.stringify(left)).toBeUndefined();
    const gone = (n) => untilTrue(async () => !hasMember(await rosterOf(n, CIRCLE), bram.pubKey), 15_000);
    expect(await gone(anne), 'the admin lands the leave').toBe(true);
    expect(await gone(cato), `Cato drops Bram; copies of the leave came from ${JSON.stringify(leaveFrom)}`).toBe(true);
    expect(leaveFrom.some((f) => f === at.bram || f === bram.pubKey), 'Bram\'s own copy was the one lost').toBe(true);
    expect(leaveFrom.some((f) => f === at.anne || f === anne.pubKey), 'the admin told it').toBe(true);
  }, 180_000);
});
