/**
 * "AGENTS MAY CONTACT ME" BITES, through the composition every shell uses (`makeCircleMembraneOpts`). The secure agent's
 * agent gate needs three things the membrane fragment used not to hand it, so it never ran outside a hand-built test:
 *   - which circle an envelope is in: the address of mine it was sent to, as the roster read notes it;
 *   - whether the peer is an agent THERE: a row the fold proved a function profile;
 *   - the circle's policy (`agents: 'no'`), from the shell's policy store.
 *
 * Real agents over one bus: the bot founds a circle and Frits joins it. Frits's node composes the membrane as the
 * shells do (the harness's `membrane` option spreads `makeCircleMembraneOpts` over its own groups index).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverBus, pairCircle, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { reindexCircle } from '../src/v2/householdRosterPairing.js';
import { createMemberOverrideStore } from '../src/v2/circlePolicyStore.js';
import { circleOwnPatch } from '../src/v2/circleOwnSettings.js';

const memoryStore = () => { const m = new Map(); return { get: async (id) => m.get(id) ?? null, set: (id, v) => m.set(id, v) }; };
// the override store both shells write the circle-settings row into, over memory
const overrideStoreInMemory = () => { const m = new Map(); return createMemberOverrideStore({ load: async (id) => m.get(id) ?? null, save: async (id, v) => { m.set(id, v); } }); };
const pull = (n, gid) => n.membershipCatchUp?.requestCircle(gid, { callSkill: (a, o, x) => n.agent.callSkill(a, o, x) });

describe('the agent gate, as the shells compose it', () => {
  let bot; let frits; let G; const overrides = overrideStoreInMemory(); const policies = memoryStore();

  beforeAll(async () => {
    bot = await bootRealAgentNode('bot', { itemsLane: true });
    frits = await bootRealAgentNode('frits', { itemsLane: true, membrane: { overrideStore: overrides, policyStore: policies } });
    await bot.agent.markFunctionProfile();
    await connectNodesOverBus([bot, frits]);
    const { joined, groupId } = await pairCircle(bot, frits, { name: 'Huis', handle: 'frits' });
    expect(joined.ok).toBe(true);
    G = groupId;
    await pull(frits, G);
    // the roster read the shells run on a landing: it notes the circle's bots and Frits's own address there
    const known = await until(async () => { await reindexCircle({ agent: frits.agent, circleId: G }); return frits.agent._circleGroupsIndex.isAgentIn(G, bot.pubKey) ? true : null; }, { timeout: 15_000, step: 200 });
    expect(known, 'Frits\'s index knows the bot as an agent in the circle').toBe(true);
    expect(frits.agent._circleGroupsIndex.circleOfOwnAddress(frits.agent.circleAddressFor(G))).toBe(G);
  }, 120_000);
  afterAll(async () => { await teardown(bot, frits); });

  const textsAtFrits = () => (frits.chatRail.storedStatements(G) ?? []).map((st) => st?.body?.payload?.text).filter(Boolean);
  const dropped = () => frits.agent.sa.securityStatus().receiveDrops?.['circle-blocked'] ?? 0;
  const say = (text) => sendCircleChat(bot, { groupId: G, msgId: `bot-${text}`, text });

  it('with the switch on, the bot\'s line arrives (the gate lets an agent through by default)', async () => {
    await say('hallo van de bot');
    expect(await until(() => (textsAtFrits().includes('hallo van de bot') ? true : null), { timeout: 20_000, step: 200 })).toBe(true);
  }, 60_000);

  it('"Agents may contact me" off: the bot\'s next line is dropped at Frits\'s membrane', async () => {
    await overrides.update(G, circleOwnPatch('agentsMayContactMe', false));   // the row's switch, as both shells write it
    const before = dropped();
    await say('nog een van de bot');
    expect(await until(() => (dropped() > before ? true : null), { timeout: 20_000, step: 200 }), 'the membrane dropped nothing from the bot').toBe(true);
    expect(textsAtFrits()).not.toContain('nog een van de bot');
    await overrides.update(G, circleOwnPatch('agentsMayContactMe', true));
  }, 60_000);

  it('the circle says no agents: dropped too, whatever Frits chose', async () => {
    policies.set(G, { agents: 'no' });
    const before = dropped();
    await say('de kring zegt nee');
    expect(await until(() => (dropped() > before ? true : null), { timeout: 20_000, step: 200 }), 'the membrane dropped nothing under agents: no').toBe(true);
    expect(textsAtFrits()).not.toContain('de kring zegt nee');
    policies.set(G, null);
  }, 60_000);
});
