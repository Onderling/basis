/**
 * AN ADDRESS OF A CIRCLE IS NEVER A CONTACT, over a real relay. Every send puts the address it reached in the peer graph,
 * and Contacten lists that graph. Measured on a phone (2026-12-19): 24 nameless rows, 44 after leaving a circle of 20.
 * What must hold: the list is the same before and after a leave, the left circle's addresses are off the device, and
 * somebody the person knows otherwise stays.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PeerGraph } from '@onderling/core';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle,
  bindCircleAddresses, readRoster, until, teardown, sendCircleChat,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { leaveCircleLocally } from '../src/v2/circleMembershipHygiene.js';
import { listContacts, loadContactRoster } from '../src/v2/contactsSource.js';

const FRIEND = 'a-person-who-wrote-first';

describe('a member\'s circle address is no contact', () => {
  let relay; let admin; let bram; let cas; let c;
  const graph = new PeerGraph();
  const contacts = async () => (await loadContactRoster({ peerGraph: graph, agent: bram.agent, callSkill: (...a) => bram.agent.callSkill(...a) })).map((r) => r.contactId).sort();
  const inGraph = async () => (await graph.all()).map((p) => p.pubKey);

  beforeAll(async () => {
    relay = await startJourneyRelay();
    admin = await bootRealAgentNode('admin');
    bram = await bootRealAgentNode('bram', { agentOpts: { peerGraph: () => graph } });
    cas = await bootRealAgentNode('cas');
    await connectNodesOverRelay([admin, bram, cas], { relayUrl: relay.url });
    await createCircle(admin, { setId: (id) => { c = id; }, name: 'Straat' });
    await bindCircleAddresses([admin], c);
    for (const [n, handle] of [[cas, 'cas'], [bram, 'bram']]) {
      expect((await joinExistingCircle(admin, n, { groupId: c, handle })).joined.ok).toBe(true);
      await bindCircleAddresses([n], c);
    }
    for (const n of [admin, bram, cas]) await bindCircleAddressKeysFor({ agent: n.agent, circleId: c });
    await graph.upsert({ pubKey: FRIEND, lastSeen: 1 });   // what `notePeer` writes when somebody writes
  }, 120000);
  afterAll(async () => { await teardown(admin, bram, cas).catch(() => {}); await relay?.close?.(); });

  it('the list is the same before and after leaving the circle, and its addresses are off the device', async () => {
    const theirs = (await readRoster(bram, c)).filter((m) => m.webid !== bram.pubKey).flatMap((m) => m.circleAddresses ?? [m.circleAddress]).filter(Boolean);
    expect(theirs.length).toBeGreaterThan(0);
    await sendCircleChat(bram, { groupId: c, msgId: 'm1', text: 'hallo' });
    const reached = await until(async () => { const g = await inGraph(); return theirs.some((a) => g.includes(a)); }, { timeout: 15000 });
    expect(reached, 'the send put a member\'s circle address in the graph').toBeTruthy();

    const before = await contacts();
    expect(before).toContain(FRIEND);
    const left = await leaveCircleLocally({ agent: bram.agent, callSkill: (...a) => bram.agent.callSkill(...a), circleId: c });
    expect(left.ok, left.error).toBe(true);
    await new Promise((r) => setTimeout(r, 3000));   // what the leave itself still sends has gone out
    expect(await contacts()).toEqual(before);
    // …also once nothing on the device can say whose an address was (a restart after the leave)
    const unresolved = (await listContacts(graph, { identityOf: () => null })).map((r) => r.contactId);
    expect(unresolved.filter((a) => theirs.includes(a)), 'an address of the circle listed as a person').toEqual([]);
    // what arrives late does not bind them again
    expect(theirs.map((a) => bram.agent.identityOfAddress(a)), 'whose it was is forgotten').toEqual(theirs);
    const held = await inGraph();
    expect(theirs.filter((a) => held.includes(a)), 'no address of the left circle is kept').toEqual([]);
  }, 60000);
});
