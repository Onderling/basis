/**
 * The household in a person's own app, on real agents: the bot's household circle (its own id, `household:<16 hex>`)
 * gets its rules the first time someone is invited — the bot founds it, so the bot is its admin — and the invite is
 * bound to the invitee's chat key: they join with it; someone else holding the same invite does not.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverBus, bindCircleAddresses, teardown } from './support/pairRealAgents.js';
import { joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { createHouseholdInApp } from '../src/v2/householdInApp.js';
import { HOUSEHOLD_BOT_STORE_OPTS } from '../src/v2/householdBotStore.js';

const nodes = [];
afterAll(() => teardown(...nodes));

const join = (node, uri) => joinCircleFromInvite({
  inviteUri: uri, callSkill: (a, o, x) => node.agent.callSkill(a, o, x), sendPeerRedeem: node.sendPeerRedeem,
  handle: 'bob', rulesAccepted: true,
  circleAddressFor: (cid) => node.agent.circleAddressFor?.(cid) ?? null,
  signCircleLink: (s, d, a) => node.agent.signCircleLink?.(s, d, a) ?? null,
});

describe('the household circle and the bound invite', () => {
  it('first invite makes the circle (the bot its admin); Bob joins with his; Eve with Bob\'s does not', async () => {
    const [bot, bob, eve] = await Promise.all([
      bootRealAgentNode('bot', { itemsLane: true, agentOpts: { ...HOUSEHOLD_BOT_STORE_OPTS } }),
      bootRealAgentNode('bob', { itemsLane: true }), bootRealAgentNode('eve', { itemsLane: true }),
    ]);
    nodes.push(bot, bob, eve);
    await connectNodesOverBus([bot, bob, eve]);
    const circleId = bot.agent.householdCircleId;
    expect(circleId).toMatch(/^house-[0-9a-f]+$/);   // minted at the bot's first boot
    const inApp = createHouseholdInApp({ callSkill: (a, o, x) => bot.agent.callSkill(a, o, x), circleId, selfWebid: bot.pubKey, name: () => 'Thuis', identityOf: (a) => bot.agent.identityOfAddress?.(a) ?? a,
      // as the box does after founding: the bot present at its address in the new circle
      onCreated: ({ circleId: cid }) => bindCircleAddresses([bot], cid) });

    const circlesOf = async () => (await bot.agent.callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [];
    expect(await circlesOf()).not.toContain(circleId);
    const inv = await inApp.inviteFor(bob.pubKey);
    expect(inv.ok, JSON.stringify(inv)).toBe(true);
    expect(await circlesOf()).toContain(circleId);
    // a second invite does not found it again
    expect((await inApp.ensureCircle()).created).toBe(false);

    const eveTry = await join(eve, inv.uri);
    expect(JSON.stringify(eveTry), 'refused as a wrong code, not for a harness reason').toMatch(/invalid-or-expired-code/);
    const bobJoin = await join(bob, inv.uri);
    expect(bobJoin?.error, JSON.stringify(bobJoin)).toBeFalsy();
    const roster = await bot.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    expect((roster?.members ?? []).map((m) => m.webid)).toContain(bob.pubKey);
    expect((roster?.members ?? []).map((m) => m.webid)).not.toContain(eve.pubKey);

    // `/revoke` evicts: the circle's roster loses every address that is Bob's
    const out = await inApp.evict(bob.pubKey);
    expect(out.removed, JSON.stringify(out)).toBe(1);
    const after = await bot.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    expect((after?.members ?? []).map((m) => m.webid)).not.toContain(bob.pubKey);
    expect((await inApp.evict(bob.pubKey)).removed).toBe(0);   // nobody left to remove
  }, 120_000);
});

describe('a removal the bot could not sign', () => {
  const evictWith = (answers) => createHouseholdInApp({ circleId: 'household:00', selfWebid: 'BOT', name: () => 'Thuis',
    callSkill: async (app, op) => { const a = answers[op]; if (a instanceof Error) throw a; return a; } }).evict('BOB');
  const members = { members: [{ webid: 'BOT' }, { webid: 'BOB' }] };
  it('is counted as still in, also when the op threw or the roster could not be read', async () => {
    expect(await evictWith({ listGroupMembers: members, removeMember: { error: 'not-signed' } })).toEqual({ removed: 0, left: 1 });
    expect(await evictWith({ listGroupMembers: members, removeMember: new Error('x') })).toEqual({ removed: 0, left: 1 });
    expect(await evictWith({ listGroupMembers: new Error('x') })).toEqual({ removed: 0, left: 1 });
    expect(await evictWith({ listGroupMembers: members, removeMember: { revoked: true } })).toEqual({ removed: 1 });
    expect(await evictWith({ listGroupMembers: { members: [{ webid: 'BOT' }] } }), 'not in it: nothing left').toEqual({ removed: 0 });
  });
});

describe('the invite as a link that opens the app', () => {
  it('with the app\'s address: a link that opens it with ?join= and the relay; without: the invite alone', async () => {
    const calls = [];
    const callSkill = async (app, op, args) => {
      calls.push(op);
      if (op === 'listMyCircles') return { circles: ['household:00'] };
      if (op === 'rotateMyGroupCode') return { code: 'C0DE', expiresAt: Date.now() + 1, maxRedemptions: 1 };
      return {};
    };
    const withApp = createHouseholdInApp({ callSkill, circleId: 'household:00', selfWebid: 'BOT', name: () => 'Thuis', appUrl: () => 'https://onderling.org/basis/', relayUrl: () => 'wss://relay.example' });
    const r = await withApp.inviteFor('BOB-KEY');
    expect(r.ok).toBe(true);
    expect(r.link).toMatch(/^https:\/\/onderling\.org\/basis\/\?join=onderling-invite%3A%2F%2F/);
    expect(r.link).toContain('&relay=wss%3A%2F%2Frelay.example');
    const { parseInviteDeepLink } = await import('../src/v2/inviteDeepLink.js');
    expect(parseInviteDeepLink(r.link)?.inviteUri).toBe(r.uri);
    // the tablet's setting has no trailing slash (BASIS_APP_URL=https://onderling.org/basis): the app's path is kept,
    // never read as a file name and dropped (the first live link went to onderling.org, the site, not the app)
    const bare = createHouseholdInApp({ callSkill, circleId: 'household:00', selfWebid: 'BOT', name: () => 'Thuis', appUrl: () => 'https://onderling.org/basis' });
    expect((await bare.inviteFor('BOB-KEY')).link).toMatch(/^https:\/\/onderling\.org\/basis\/\?join=/);
    const without = createHouseholdInApp({ callSkill, circleId: 'household:00', selfWebid: 'BOT', name: () => 'Thuis' });
    expect((await without.inviteFor('BOB-KEY')).link ?? null).toBeNull();
  });
});
