/**
 * A REMOVAL WHOSE REMOVER'S PROMOTION WAS WITHHELD (L1299, Fable's ruling 2026-11-30 20:46). The admin makes bram an
 * admin; the relay keeps that one statement from cato only. Bram then removes dora. On cato the removal does not
 * apply (its author is no admin there), and the removal's own parent is bram's, which cato holds: the missing statement
 * is a DEP of the removal, another author's. Cato must see that gap, ask the circle, receive the promotion, and then
 * fold the removal: dora off cato's roster.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, until, teardown } from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { primeCircleSecurity } from '../../src/v2/circleSecurityPriming.js';
import { EventLog } from '../../src/eventLog.js';

const CIRCLE = 'circle-removal-withheld-promotion';
const settle = (ms = 1500) => new Promise((r) => setTimeout(r, ms));
const settleMember = async (node, circleId) => { await bindCircleAddresses([node], circleId); await bindCircleAddressKeysFor({ agent: node.agent, circleId }); };
const webids = (roster) => roster.map((m) => m?.webid).filter(Boolean);

describe('a removal by an admin whose promotion one device never received', () => {
  let relay; let meddle; let admin; let bram; let cato; let dora;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    meddle = relay.meddle();   // before anyone connects: it learns which addresses each socket registers
    const opts = () => ({ agentOpts: { allowAddressFallback: false, deviceLog: new EventLog({ initial: [], muted: [] }) } });
    [admin, bram, cato, dora] = await Promise.all(['admin', 'bram', 'cato', 'dora'].map((n) => bootRealAgentNode(n, opts())));
    await connectNodesOverRelay([admin, bram, cato, dora], { relayUrl: relay.url });
    await createCircle(admin, { groupId: CIRCLE, name: 'R' });
    await settleMember(admin, CIRCLE);
    for (const [n, h] of [[bram, 'bram'], [cato, 'cato'], [dora, 'dora']]) {
      expect((await joinExistingCircle(admin, n, { groupId: CIRCLE, handle: h })).joined.ok).toBe(true);
      await settleMember(n, CIRCLE);
    }
    await Promise.all([admin, bram, cato, dora].map((n) => primeCircleSecurity({ agent: n.agent, onWarn: () => {} })));
    await settle(1500);
    for (const n of [admin, bram, cato, dora]) await bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE });
  }, 240_000);

  afterAll(async () => {
    try { meddle?.stop(); } catch { /* */ }
    try { await teardown(admin, bram, cato, dora); } catch { /* */ }
    try { await relay?.close(); } catch { /* */ }
  });

  it('cato asks for the missing promotion and then folds dora out', async () => {
    for (const who of [admin, bram, cato, dora]) {
      expect(await until(async () => (webids(await readRoster(who, CIRCLE)).includes(dora.pubKey) ? true : null), { timeout: 20_000, step: 400 }), `${who.label} has dora`).toBe(true);
    }
    // the promotion, kept from cato's sockets only (its chat key and its circle address)
    meddle.set('drop', { to: [cato.pubKey, cato.agent.circleAddressFor(CIRCLE)] });
    const promoted = await admin.agent.callSkill('pinboard', 'setMemberRole', { groupId: CIRCLE, memberWebid: bram.pubKey, role: 'admin' });
    expect(promoted?.error, JSON.stringify(promoted)).toBeFalsy();
    const bramIsAdmin = async (who) => (await readRoster(who, CIRCLE)).some((m) => m?.webid === bram.pubKey && m?.role === 'admin');
    expect(await until(async () => ((await bramIsAdmin(bram)) ? true : null), { timeout: 20_000, step: 300 }), 'bram knows he is admin').toBe(true);
    await settle(1500);
    meddle.set('pass');
    expect(await bramIsAdmin(cato), 'cato never received the promotion').toBe(false);

    const removed = await bram.agent.callSkill('pinboard', 'removeMember', { groupId: CIRCLE, memberWebid: dora.pubKey, reason: 'test' });
    expect(removed?.error, JSON.stringify(removed)).toBeFalsy();
    expect(await until(async () => (webids(await readRoster(admin, CIRCLE)).includes(dora.pubKey) ? null : true), { timeout: 20_000, step: 400 }), 'admin folds dora out').toBe(true);
    const out = await until(async () => (webids(await readRoster(cato, CIRCLE)).includes(dora.pubKey) ? null : true), { timeout: 20_000, step: 400 });
    expect(out, `cato still has dora; bram admin on cato: ${await bramIsAdmin(cato)}`).toBe(true);
    expect(await bramIsAdmin(cato), 'the promotion reached cato by the ask').toBe(true);
  }, 120_000);
});
