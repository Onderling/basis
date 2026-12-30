/**
 * A NEWCOMER IS HEARD WHILE THE ADMIN WHO LET THEM IN IS AWAY. Ann alone signs Bob's join, and only her device sends it
 * out. When nothing of it left her device before she went off, nobody else in the circle holds it, and the circle's box
 * refused Bob at the door: his key is not on its roster, so his catch-up ask was refused too, until Ann came back.
 *
 * Bob holds Ann's signed join of him (the redeem's reply) and his own address statement. So a stranger refused in a
 * circle is asked back once for the membership lane (restoredCircleAskBack.js, which did this only for a circle
 * restored from a file): Bob answers with what he holds, the box folds it as any statement (Ann's signature, Ann admin
 * there), and hears him. The real box (`device-runner.mjs`) over a real relay that withholds everything Ann sends it
 * from before Bob's join.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readRoster } from './support/pairRealAgents.js';
import { boxInAnnsCircle, botRow, soon, boxHears } from './support/boxInACircle.js';

describe("a newcomer whose admin's introduction never left her device", () => {
  let walk; let meddle = null;
  afterEach(async () => { meddle?.stop(); meddle = null; await walk?.stop(); walk = null; });

  it('the box asks Bob back once, folds the join he holds, and hears him', async () => {
    walk = await boxInAnnsCircle('newcomer', {
      bobAfterBox: async ({ relay, ann, C, boxAddresses }) => {
        const annRow = (await readRoster(ann, C)).find((m) => m.webid === ann.agent.circleSelf(C)?.webid);
        meddle = relay.meddle();
        meddle.set('drop', { sentBy: [ann.pubKey, annRow?.circleAddress].filter(Boolean), sentTo: boxAddresses });
      },
    });
    const { bob, C } = walk;
    // Bob knows the box (Ann tells a newcomer where every member is: that reaches Bob)
    expect(await soon(async () => botRow(await readRoster(bob, C))?.circleAddress, 60_000), 'Bob never learned the box\'s circle address').toBe(true);
    // Ann's device goes off: nothing of her introduction of Bob ever reached the box
    await walk.away('ann');
    expect(meddle.counts().dropped, 'the relay withheld nothing from the box: the walk does not hold Ann\'s word').toBeGreaterThan(0);
    const boxAddress = botRow(await readRoster(bob, C)).circleAddress;
    expect(await boxHears(bob, C, boxAddress, { timeout: 90_000 }), `the box never answered Bob: it refuses him as a stranger and asks him nothing\nthe box log, last 30 lines:\n${walk.out().split('\n').slice(-30).join('\n')}`).toBe(true);
  }, 400_000);
});
