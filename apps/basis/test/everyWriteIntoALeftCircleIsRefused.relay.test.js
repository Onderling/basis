/**
 * EVERY WRITE OF CONTENT INTO A CIRCLE THE PERSON LEFT IS REFUSED, at the outer waist: not only the lists. A calendar
 * appointment, a task and a board post went into a left circle's store as readily as before the leave, and every
 * member's roster refuses a leaver's statement, so the person saw rows nobody else would. And a circle joined as a
 * PERSONA was not seen as left at all: the leave was read for the default self only, and the persona's own leave did
 * not even fold on its own device (the leave unbinds the persona, so its key there was no self of this device's).
 *
 * The check is one rule in shared code (`circleActRefusal`, by each op's declaration `writes.what: 'content'`), asked of
 * every self the device holds (`myCircleExit`): a leave takes the circle off the persona that was in it. Two real agents
 * on one relay: Bea joins Anna's circle as herself and another as a persona, leaves both, and writes into each through
 * the waist (the op every door compiles to), from a tap; a door-less list write is refused by the list's own open.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, createCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';

const soon = (fn, timeout = 12_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 200 }).catch(() => false);
const inAWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString();

describe('a write of content into a circle the person has left', () => {
  let relay; let A; let B;
  afterAll(async () => { await teardown(A, B); await relay?.close?.(); });

  it('is refused for the calendar, tasks and the board too, and for a circle joined as a persona', async () => {
    relay = await startJourneyRelay();
    // as a shell boots: a device log (the membership lane lives there), its own vaults and registry (personas)
    const boot = (name) => bootRealAgentNode(name, { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    [A, B] = await Promise.all([boot('anna-gate'), boot('bea-gate')]);
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    const bound = async (g) => { await bindCircleAddresses([A, B], g); for (const n of [A, B]) await bindCircleAddressKeysFor({ agent: n.agent, circleId: g }); };

    // a circle Bea joins as herself
    let G;
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Samen', handle: 'bea' });
    await bound(G);
    // a circle Bea joins as a persona
    const { groupId: P } = await createCircle(A, { name: 'Werk', handle: 'anna' });
    const personaId = (await B.agent.callSkill('agents', 'createProfile', { name: 'Werk' })).id;
    expect((await B.agent.callSkill('household', 'bindCirclePersona', { circleId: P, personaId, relayUrl: relay.url })).ok).toBe(true);
    const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => A.agent.callSkill(a, o, x), circleId: P, adminPeerAddr: A.pubKey });
    const joined = await joinCircleFromInvite({
      inviteUri: invite.uri, callSkill: (a, o, x) => B.agent.callSkill(a, o, x), sendPeerRedeem: B.sendPeerRedeem, handle: 'bea-werk', rulesAccepted: true, persona: personaId,
      circleAddressFor: (cid) => B.agent.circleAddressFor(cid), signCircleLink: (s, d, a) => B.agent.signCircleLink?.(s, d, a) ?? null,
    });
    expect(joined?.error ?? null).toBe(null);
    await bound(P);

    const writes = (circleId, tag) => [
      ['calendar', 'addEvent', { circleId, title: `afspraak ${tag}`, when: inAWeek() }],
      ['tasks', 'addTask', { circleId, text: `taak ${tag}` }],
      ['pinboard', 'postRequest', { groupId: circleId, intent: 'ask', text: `vraag ${tag}` }],
      ['lists', 'createList', { circleId, text: `lijst ${tag}` }],
    ];
    // before the leave each write goes in (the story's control)
    for (const g of [G, P]) for (const [app, op, args] of writes(g, 'voor')) {
      const r = await B.agent.callSkill(app, op, args, { door: 'tap' });
      expect(r?.error ?? null, `${app}.${op} before the leave: ${JSON.stringify(r)}`).toBe(null);
    }

    for (const g of [G, P]) expect((await B.agent.callSkill('pinboard', 'leaveGroup', { groupId: g, confirm: true }))?.error, `the leave of ${g}`).toBeUndefined();
    // both leaves folded on Bea's OWN device: her circle list says G, and the persona is off P's roster there (a leave
    // takes the circle off the persona, and its own leave, signed by the persona's key, bound to nobody here)
    expect(await soon(async () => ((await B.agent.callSkill('pinboard', 'listMyCircles', {}))?.left ?? []).includes(G)), 'Bea\'s fold does not say she left').toBe(true);
    const onP = async () => ((await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: P }))?.members ?? []).some((m) => m?.handle === 'bea-werk');
    expect(await soon(async () => !(await onP())), 'the persona is still on the roster it left').toBe(true);

    for (const g of [G, P]) {
      const rowsBefore = ((await B.agent.circleStorePeek(g)?.list?.()) ?? []).length;
      for (const [app, op, args] of writes(g, 'na')) {
        const r = await B.agent.callSkill(app, op, args, { door: 'tap' });
        expect(r?.code, `${app}.${op} into ${g === P ? 'the persona\'s' : 'her'} left circle: ${JSON.stringify(r)}`).toBe('circle-left');
        expect(r?.ok).toBe(false);
      }
      // a door-less write into a list is refused by the list's own open as before (a share's store asks it too)
      expect((await B.agent.callSkill('lists', 'createList', { circleId: g, text: 'zonder deur' }))?.code).toBe('circle-left');
      expect(((await B.agent.circleStorePeek(g)?.list?.()) ?? []).length, 'a row reached the left circle\'s store').toBe(rowsBefore);
    }
  }, 240_000);
});
