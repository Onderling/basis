/**
 * A NEWCOMER WHOSE RECORD OF THE CIRCLE HAS NOT ARRIVED YET knows the admin who let them in from the join reply alone: no
 * person key on that row. An address that admin moves to in that window is NOT YET to be taken, never refused for good.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { MEMBERSHIP_BROADCAST, MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';
import { makeCircleAddressAnnouncePeerHandler, ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, readRoster, teardown } from './support/pairRealAgents.js';

let relay = null; let nodes = [];
afterEach(async () => { await teardown(...nodes); nodes = []; await relay?.stop?.(); relay = null; });

describe('an address from a member whose person key is not here yet', () => {
  it('is answered as not yet, and taken once the circle\'s record is here', async () => {
    relay = await startJourneyRelay();
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() };
    const ann = await bootRealAgentNode('ann', { itemsLane: true, agentOpts: vaults });
    const cas = await bootRealAgentNode('cas', { itemsLane: true });
    nodes = [ann, cas];
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
    const { groupId } = await createCircle(ann, { name: 'Window' });
    // the circle's record does not reach Cas: no catch-up answer, no statement
    const prior = cas._routerRef.fn;
    cas._routerRef.fn = (env) => ([MEMBERSHIP_CATCHUP_SUBTYPES.batch, MEMBERSHIP_BROADCAST, 'circle-address-announce'].includes(env?.payload?.subtype) ? undefined : prior?.(env));
    expect((await joinExistingCircle(ann, cas, { groupId, handle: 'cas' })).joined?.ok).toBe(true);
    const rowOfAnn = async () => (await readRoster(cas, groupId)).find((m) => m.webid === ann.pubKey) ?? null;
    const row = await rowOfAnn();
    expect(row?.circleAddress, 'the join reply named the admin').toBeTruthy();
    expect(row.personKey, '…without a person key').toBeUndefined();

    const mnemonic = (await ann.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await ann.agent.callSkill('household', 'replaceDevice', { mnemonic }))?.rekey?.ok).toBe(true);
    const one = ownAnnouncementFor({ agent: ann.agent, circleId: groupId });
    expect(one.circleAddress, 'Ann moved to a next address').not.toBe(row.circleAddress);

    const refusals = [];
    const take = makeCircleAddressAnnouncePeerHandler({ agent: cas.agent, onRefused: (x) => refusals.push(x), logger: { info() {}, warn() {} } });
    const copy = () => take(row.circleAddress, { subtype: 'circle-address-announce', circleId: groupId, announcements: [one] });
    // not yet: nothing is written, and the copy is not remembered as dealt with
    expect(await copy()).toEqual({ recorded: 0, unproven: 0, refused: true });
    expect(refusals).toEqual([]);
    expect((await rowOfAnn()).circleAddresses).not.toContain(one.circleAddress);

    // a copy that carries no word of the member's person key has nothing to wait for
    expect(await take(row.circleAddress, { subtype: 'circle-address-announce', circleId: groupId, announcements: [{ ...one, memberProof: undefined }] }))
      .toEqual({ recorded: 0, unproven: 0 });
    expect(refusals).toEqual(['not-the-member']);

    // the circle's record arrives, and the same copy is taken
    for (const { body, ...rest } of ann.agent.membershipRail.storedStatements(groupId)) await cas.agent.membershipRail.ingest(groupId, { body, ...rest });
    expect((await rowOfAnn()).personKey, 'the record brings the key').toBeTruthy();
    expect((await copy()).recorded).toBe(1);
    expect((await rowOfAnn()).circleAddresses).toContain(one.circleAddress);
  }, 120_000);
});
