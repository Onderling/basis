/**
 * A BOT'S NAME IS ITS OWN, at every door a name goes through. A person's name in circles (`handle`) reaches every circle
 * the self is on, so a name a CURRENT bot of any of them goes by (case-blind) is refused by `pinboard.setMyHandle`, the
 * one op every name-setter calls: the name card ("Your name"), a create's founder name, a join's name, Nearby's room
 * self. Only the name card asked before; a create, a join or Nearby took the bot's name.
 *
 * Real agents over one bus: the bot founds a circle and Frits joins it (so the bot is proven a function profile on his
 * roster); Cor, a person, has a circle of his own.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverBus, pairCircle, createCircle, joinExistingCircle, readRoster, until, teardown } from './support/pairRealAgents.js';

const pull = (n, gid) => n.membershipCatchUp?.requestCircle(gid, { callSkill: (a, o, x) => n.agent.callSkill(a, o, x) });
const handleOf = async (node) => (await node.agent.callSkill('pinboard', 'getMyProfile', {}))?.entry?.handle ?? null;

describe('a bot\'s name is refused at every name door', () => {
  let bot; let frits; let cor; let botName; let ownCircle;

  beforeAll(async () => {
    [bot, frits, cor] = await Promise.all(['bot', 'frits', 'cor'].map((n) => bootRealAgentNode(n, { itemsLane: true })));
    await bot.agent.markFunctionProfile();
    await connectNodesOverBus([bot, frits, cor]);
    expect((await bot.agent.callSkill('pinboard', 'setMyHandle', { handle: 'Huisbot' }))?.error ?? null, 'the bot names itself').toBe(null);
    const { joined, groupId } = await pairCircle(bot, frits, { name: 'Huis', handle: 'frits' });
    expect(joined.ok).toBe(true);
    await pull(frits, groupId);
    const row = await until(async () => (await readRoster(frits, groupId)).find((m) => m.webid === bot.pubKey && m.provenKind === 'function' && m.handle) ?? null, { timeout: 15_000, step: 100 });
    expect(row, 'Frits\'s roster proves the bot a function profile, with its name').toBeTruthy();
    botName = row.handle;
    ({ groupId: ownCircle } = await createCircle(frits, { name: 'Eigen' }));
  }, 120_000);
  afterAll(async () => { await teardown(bot, frits, cor); });

  it('the name in circles (the name card and Nearby call it so): refused, case-blind, and nothing changes', async () => {
    const r = await frits.agent.callSkill('pinboard', 'setMyHandle', { handle: botName.toUpperCase() });
    expect(r, JSON.stringify(r)).toMatchObject({ error: 'handle-taken', bot: true });
    expect(await handleOf(frits)).toBe('frits');
  });

  it('a create\'s founder name (named by the new circle, as the create wizard sets it): refused', async () => {
    const r = await frits.agent.callSkill('pinboard', 'setMyHandle', { handle: botName, groupId: ownCircle });
    expect(r, `a new circle's founder took the bot's name: ${JSON.stringify(r)}`).toMatchObject({ error: 'handle-taken', bot: true });
    expect(await handleOf(frits)).toBe('frits');
  });

  it('a join with the bot\'s name, into a circle the bot is not in: refused, and the join does not happen', async () => {
    const { groupId } = await createCircle(cor, { name: 'Bij Cor' });
    const j = await joinExistingCircle(cor, frits, { groupId, handle: botName }).catch((err) => ({ joined: { ok: false, error: String(err?.reason ?? err?.message ?? err) } }));
    expect(j.joined?.ok, `Frits joined Cor's circle as the bot: ${JSON.stringify(j.joined)}`).not.toBe(true);
    expect(await handleOf(frits)).toBe('frits');
  });

  it('a person\'s name is still free (people may share a name), and the bot may say its own', async () => {
    expect((await frits.agent.callSkill('pinboard', 'setMyHandle', { handle: 'Frits' }))?.error ?? null).toBe(null);
    expect((await bot.agent.callSkill('pinboard', 'setMyHandle', { handle: botName }))?.error ?? null).toBe(null);
  });
});
