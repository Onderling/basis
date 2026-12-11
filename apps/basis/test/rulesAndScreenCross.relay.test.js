/**
 * A CIRCLE'S RULES AND ITS SCREEN REACH THE OTHER MEMBERS. Two editors are hidden in the app for now, so nobody can walk
 * this by hand: an admin changes the house rules, and edits the circle's screen (its recipe). Here two real agents do it
 * over a real relay, through the ops the editors call and the receivers the shells register.
 *
 * The two travel differently. The rules are a signed statement on the governance lane, which a member can catch up on.
 * The screen is one broadcast to the members of that moment, so the last two cases ask what that means for a member who
 * was away, and for one who joined later.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, connectNodesOverBus, createCircle, joinExistingCircle, bindCircleAddresses,
  goOffline, goOnline, until, teardown,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { makeCircleRecipePeerHandler } from '../src/v2/circleRecipeReceiver.js';
import { createCircleKindPendingStore } from '../src/v2/circleKindFactory.js';

const soon = (fn, timeout = 20_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 200 }).catch(() => null);
const recipe = (name) => ({ id: 'r1', name, blocks: [{ id: 'b1', type: 'text', config: { text: name } }] });

/** The screen's receiver as the shells register it (inboundWiring): what arrives is kept until the editor opens. */
function wireScreen(node) {
  const kept = new Map();
  const refused = [];
  node.screenKept = kept;
  node.screenRefused = refused;
  const handler = makeCircleRecipePeerHandler({
    pendingStore: createCircleKindPendingStore({ load: async (c) => kept.get(c), save: async (c, d) => { kept.set(c, d); } }),
    isMember: (c, addr) => node.agent.isMemberOf(c, addr), onRefused: (why) => refused.push(why),
  });
  const inner = node._routerRef.fn;
  node._routerRef.fn = (env) => (env?.payload?.subtype === 'circle-recipe-broadcast' ? handler(env.from, env.payload) : inner?.(env));
}

const join = async (admin, joiner, C, all) => {
  const r = await joinExistingCircle(admin, joiner, { groupId: C, handle: joiner.label });
  expect(r.joined?.ok, JSON.stringify(r.joined)).toBe(true);
  await bindCircleAddresses(all, C);
  await Promise.all(all.map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: C })));
  expect(await soon(() => admin.agent.isMemberOf(C, joiner.agent.circleAddressFor(C))), 'the admin does not know the new member').toBe(true);
};
const edit = (node, C, name) => node.agent.callSkill('pinboard', 'broadcastCircleRecipe', { groupId: C, recipe: recipe(name), msgId: `recipe-${C}-${name}`, ts: Date.now() });
/** What a device knows of the rules: the version on its roster rows (the app's "rules changed" banner reads it), and the text. */
const rulesOn = async (n, C) => {
  const rows = (await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? [];
  return { version: Number(rows.find((m) => m?.rulesCurrentVersion != null)?.rulesCurrentVersion ?? 0), text: String((await n.agent.callSkill('pinboard', 'getGroupRules', { groupId: C }))?.rules ?? '') };
};

describe('over a relay', () => {
  const C = 'rules-and-screen';
  let relay; let anna; let bram; let cato;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    [anna, bram, cato] = await Promise.all(['anna', 'bram', 'cato'].map((n) => bootRealAgentNode(n, { itemsLane: true })));
    for (const n of [anna, bram, cato]) wireScreen(n);
    await connectNodesOverRelay([anna, bram, cato], { relayUrl: relay.url });
    await createCircle(anna, { groupId: C, name: 'Rules and screen' });
    await join(anna, bram, C, [anna, bram]);
  }, 120_000);
  afterAll(async () => { await teardown(anna, bram, cato); await relay?.close?.(); });

  it('a change of the house rules reaches the other member', async () => {
    const name = 'Rules and screen, quiet after ten';   // the one part of the rules this op shows as text
    expect((await rulesOn(bram, C)).version).toBe(1);
    const r = await anna.agent.callSkill('pinboard', 'editGroupRules', { groupId: C, rules: { name, purpose: 'quiet after ten', agreements: 'quiet after ten', version: 1 } });
    expect(r).toMatchObject({ version: 2 });
    expect(await soon(async () => (await rulesOn(bram, C)).version === 2), 'the new rules never reached Bram').toBe(true);
    expect((await rulesOn(bram, C)).text).toContain(name);
  }, 60_000);

  it('an edit of the circle\'s screen reaches the other member, and waits there for the editor', async () => {
    const r = await edit(anna, C, 'first');
    expect(r?.error ?? null).toBe(null);
    expect(await soon(() => bram.screenKept.get(C)?.name === 'first'), `never reached Bram (sent: ${JSON.stringify(r)}, refused: ${bram.screenRefused})`).toBe(true);
    await edit(anna, C, 'second');
    expect(await soon(() => bram.screenKept.get(C)?.name === 'second'), 'the second edit did not replace the first').toBe(true);
  }, 60_000);

  it('a member who joins after the edit holds nothing of the screen until the next edit (as built today)', async () => {
    await join(anna, cato, C, [anna, bram, cato]);
    await soon(() => cato.screenKept.get(C), 8000);
    // not a wish: nothing hands a newcomer the screen. When something does, this line changes with it.
    expect(cato.screenKept.get(C)).toBe(undefined);
    await edit(anna, C, 'third');
    expect(await soon(() => cato.screenKept.get(C)?.name === 'third'), 'not even the next edit reaches Cato: the case proves nothing').toBe(true);
  }, 90_000);
});

describe('to a member who was away', () => {
  const C = 'screen-while-away';
  let anna; let bram;
  afterAll(async () => { await teardown(anna, bram); });

  it('an edit made meanwhile is held for them, and there once they are back', async () => {
    [anna, bram] = await Promise.all(['anna', 'bram'].map((n) => bootRealAgentNode(n, { itemsLane: true })));
    for (const n of [anna, bram]) wireScreen(n);
    await connectNodesOverBus([anna, bram]);
    await createCircle(anna, { groupId: C, name: 'Away' });
    await join(anna, bram, C, [anna, bram]);
    await edit(anna, C, 'before');
    expect(await soon(() => bram.screenKept.get(C)?.name === 'before'), 'the edit before does not arrive: the case proves nothing').toBe(true);
    await goOffline(bram);
    const r = await edit(anna, C, 'meanwhile');
    await goOnline(bram, { announceTo: anna });
    expect(r.outcomes?.[0]?.outcome, 'Bram was not away: the case proves nothing').toMatch(/^held/);
    expect(await soon(() => bram.screenKept.get(C)?.name === 'meanwhile'), 'the edit made meanwhile never reached Bram').toBe(true);
  }, 90_000);
});
