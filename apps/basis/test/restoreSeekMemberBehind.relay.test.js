/**
 * A RETIRE AFTER A RESTORE, WITH A MEMBER WHO MISSED THE LAST RE-KEY: steps 1 to 4 (the whole story is in
 * test/support/memberBehind.js).
 *
 * Bea took the lost phone's last re-key, Cas was away. The restored phone's retire must end above the epoch the lost
 * phone holds, also where Cas answers at the epoch it already stands at, and Cas takes the new phone: from a member of
 * the same circle, or, where nobody else is there, from the retire itself.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { until } from './support/pairRealAgents.js';
import { pullCircleLanes } from '../src/v2/circleLanes.js';
import { memberBehind } from './support/memberBehind.js';

describe('a retire after a restore, with a member who missed the last re-key', () => {
  const { world, cleanup } = memberBehind();
  afterEach(cleanup);

  for (const [what, fileEpoch, together] of [
    ['in one circle, who answers where the phone already stands', 0, true],
    ['in one circle, who answers the search first', 3, true],
    ['in a circle of their own, who answers where the phone already stands', 0, false],
    ['in a circle of their own, who answers the search first', 3, false],
  ]) {
    it(`${what}: it does not move to the epoch the lost phone holds`, async () => {
      const { bea, cas, withBea, withCas, older, lost, liveAt, admits, casHears, beaHears, press, stands } = await world({ fileEpoch, together });
      cas._routerRef.fn = casHears;
      bea._routerRef.fn = (env) => { setTimeout(() => beaHears(env), 1500); };   // there, and a little slower than Cas
      const r = await press();
      const now = stands();
      console.info(`[behind] file ${fileEpoch}, lost phone ${lost.epoch}, the retire said ${JSON.stringify(r).slice(0, 300)} and stands at ${now.epoch}`);
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      expect(lost.addresses, 'the retire moved to the addresses the lost phone holds').not.toContain(now.addresses[0]);
      expect(now.epoch).toBe(lost.epoch + 1);
      expect(await admits(bea, withBea, now.addresses[0]), 'Bea never admitted the new phone').toBe(true);
      if (!together) {   // nobody else is there to tell Cas of the move they missed: the retire itself does, from the address Cas admits
        expect(await admits(cas, withCas, now.addresses[1]), 'Cas, alone in a circle with this person, never admitted the new phone').toBe(true);
        expect(await until(async () => ((await liveAt(cas, withCas)).includes(older) ? null : true), { timeout: 30_000, step: 250 }), 'the address the lost phone can still speak from stays admitted at Cas').toBe(true);
        expect(await liveAt(cas, withCas), 'Cas admits the lost phone').not.toContain(lost.addresses[1]);
        expect(await liveAt(bea, withBea), 'Bea is moved by what Cas was told').toContain(now.addresses[0]);
        return;
      }
      const callSkill = (app, op, args) => cas.agent.callSkill(app, op, args);
      const caught = await until(async () => {   // coming back, a shell asks the circle's lanes: Bea has the move Cas missed
        await pullCircleLanes({ membership: cas.membershipCatchUp, gov: cas.govCatchUp, key: cas.keyCatchUp, task: cas.itemsCatchUp, chat: cas.chatCatchUp }, withCas, { callSkill });
        return (await liveAt(cas, withCas)).includes(now.addresses[1]) ? true : null;
      }, { timeout: 60_000, step: 2000 });
      expect(caught, 'Cas, who was behind, never admitted the new phone').toBe(true);
    }, 400_000);
  }
});
