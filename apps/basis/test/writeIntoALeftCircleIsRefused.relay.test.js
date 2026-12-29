// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A WRITE INTO A CIRCLE THE PERSON HAS LEFT IS REFUSED, and nothing reaches the store. A write opens its circle first
 * (`openForWrite`), and it opened a circle the person had left as readily as any other: the row went into the store
 * and onto the lane, where every other member's roster refuses a leaver's statement. Now the open asks the leave's own
 * mark first: the person's signed `leave`, folded (`listMyCircles` → `left`; an admin's removal → `removed`), and
 * refuses with words (`circle.membership.write_after_leave` / `write_after_removal`), before the op writes anything.
 *
 * Two real agents on one relay: Bea joins Anna's circle, leaves it, and then adds a list to it through the waist (the
 * op every door compiles to) and shares into it (the share's own write door).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { circleListsOverAgent } from '../src/v2/circleListsService.js';
import { writableStoreOf } from '../src/v2/circleShare.js';
import { t } from '../src/localisation.js';

describe('a write into a circle the person has left', () => {
  let relay; let A; let B;
  afterAll(async () => { await teardown(A, B); await relay?.close?.(); });

  it('is refused with the reason, and nothing reaches the store', async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('anna-left', { itemsLane: true });
    B = await bootRealAgentNode('bea-left', { itemsLane: true });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    let G;
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Samen', handle: 'bea' });
    await bindCircleAddresses([A, B], G);
    await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: G })));

    // before the leave a write goes in (the story's control)
    const before = await B.agent.callSkill('lists', 'createList', { circleId: G, text: 'voor het vertrek' });
    expect(before?.ok, JSON.stringify(before)).toBe(true);

    const left = await B.agent.callSkill('pinboard', 'leaveGroup', { groupId: G, confirm: true });
    expect(left?.error, JSON.stringify(left)).toBeUndefined();
    const says = await until(async () => (((await B.agent.callSkill('pinboard', 'listMyCircles', {}))?.left ?? []).includes(G) ? true : null), { timeout: 10_000, step: 200 }).catch(() => false);
    expect(says, 'Bea\'s own fold does not say she left').toBe(true);
    const rowsBefore = ((await B.agent.circleStorePeek(G)?.list?.()) ?? []).map((r) => r.text);

    // the op every door compiles to
    const after = await B.agent.callSkill('lists', 'createList', { circleId: G, text: 'na het vertrek' });
    expect(after?.ok, `a list was added to a circle Bea left: ${JSON.stringify(after)}`).toBe(false);
    expect(after?.code).toBe('circle-left');
    // said in the op's language (a bare agent's table is the key itself: the shells hand their translator)
    expect([t('circle.membership.write_after_leave'), 'circle.membership.write_after_leave']).toContain(after?.error);

    // the share's write door
    const svc = circleListsOverAgent(() => B.agent);
    expect(await writableStoreOf(svc, G), 'the share door hands a store for a circle Bea left').toBe(null);

    const rowsAfter = ((await B.agent.circleStorePeek(G)?.list?.()) ?? []).map((r) => r.text);
    expect(rowsAfter).toEqual(rowsBefore);
    expect(rowsAfter).not.toContain('na het vertrek');
  }, 180_000);

  it('the words exist in both languages', async () => {
    const { readFileSync } = await import('node:fs');
    for (const lang of ['en', 'nl']) {
      const d = JSON.parse(readFileSync(new URL(`../src/locales/circle.${lang}.json`, import.meta.url), 'utf8'));
      for (const k of ['write_after_leave', 'write_after_removal']) expect(d.membership?.[k]?.text, `${lang}: ${k}`).toBeTruthy();
    }
  });
});
