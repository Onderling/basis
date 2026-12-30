/**
 * The Circles list says how many members a circle has ("2 members", the row's quiet line) on every shell. A circle made
 * here is known to the launcher only through `listMyCircles` (ids and names), which never said the count, so a new
 * circle's row had no line on the phone (seen 2026-11-29). The op reads each circle's roster already (to drop the ones
 * left); it now says the count beside the name.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { founder } from './support/founding.js';
import { InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { createNeighbourhoodAgent } from '../src/index.js';

let F = null;
let ADMIN = null;
let GROUP = null;
beforeAll(async () => { F = await founder(); ADMIN = F.webid; GROUP = await F.mint(); });

async function callSkill(agent, skillId, args, from = ADMIN) {
  return agent.skills.get(skillId).handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent, envelope: null });
}

describe('listMyCircles says each circle\'s member count', () => {
  it('a circle just made counts its founder', async () => {
    const id = F.identity;
    const b = await createNeighbourhoodAgent({
      identity: id, joinPairFor: F.joinPairFor, transport: new InternalTransport(new InternalBus(), id.pubKey),
      offeringMatch: { group: GROUP, localActor: ADMIN, peers: [] }, members: [{ webid: ADMIN, role: 'admin' }],
    });
    await b.offeringMatch.start();
    await callSkill(b.agent, 'createGroupV2', { groupId: GROUP, name: 'Thuis', rules: { purpose: 'circle', admins: [ADMIN] } });
    const mine = await callSkill(b.agent, 'listMyCircles', {});
    expect(mine.circles).toContain(GROUP);
    expect(mine.memberCounts?.[GROUP]).toBe(1);
  });
});
