/**
 * THE INBOUND DOOR HANDS A MESSAGE TO THE SELF IT WAS WRITTEN TO (the persona wall). Every persona's transports feed one
 * receive path; which self a message is for is the owner of the address it came to. An invite written to persona
 * Werk's address is Werk's appointment, not the general persona's; an invite to an address no self of mine owns is kept
 * by nobody; a message that names no address stays the general persona's, as before.
 */
import { describe, it, expect } from 'vitest';
import { memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { PERSON_NODE_STORE_OPTS } from '../src/v2/personNodeStore.js';
import { createOwnDevicesStore } from '../src/v2/ownDevicesStore.js';
import { buildInboundWiring } from '../src/v2/inboundWiring.js';
import { makePeerRouter } from '../src/core/handlers/peerRouter.js';

const QUIET = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
const SOON = () => new Date(Date.now() + 86_400_000).toISOString();
const invite = (id, title) => ({ subtype: 'calendar-invite', event: { id, title, startsAt: SOON() } });

async function boot() {
  const { VaultMemory } = await import('@onderling/vault');
  const ds = memoryDataSource();
  const a = await createRealHouseholdAgent({ seedHousehold: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), ...PERSON_NODE_STORE_OPTS, ownStore: async () => createOwnDevicesStore({ dataSource: ds }) });
  const made = await a.callSkill('agents', 'createProfile', { name: 'Werk' });
  const werk = a.persona(made.id).chatId.pubKey;
  const refused = [];
  const { handlers } = buildInboundWiring({
    agent: a, callSkill: (app, op, args, ctx) => a.callSkill(app, op, args, ctx), logger: QUIET,
    // the sender is known to whoever is asked: this test is about WHICH self keeps it, not whether it may
    contactChannel: { subtypes: { in: 'contact-reply', out: 'contact-msg' }, replyHandler: () => () => {}, messageHandler: () => () => {}, knownSender: () => true },
    onContactReply: () => {},
    calendar: { addMainBubble: () => {} },
    refusedAt: (subtype) => (why) => refused.push([subtype, why]),
  });
  const router = makePeerRouter({ handlers, logger: QUIET });
  const events = async () => createOwnDevicesStore({ dataSource: ds }).listByType('calendar-event');
  return { a, made, werk, router, events, refused };
}

describe('the inbound door: a message is handed to the self that owns the address it came to', () => {
  it('an invite written to persona Werk\'s address is Werk\'s appointment, not the general persona\'s', async () => {
    const { werk, router, events } = await boot();
    await router({ from: 'addr-cor', payload: invite('ev-werk', 'overleg'), to: werk });
    const ev = (await events()).find((e) => e.title === 'overleg');
    expect(ev, 'the invite was kept').toBeTruthy();
    expect(ev.createdBy, 'kept as Werk, not as the general persona').toBe(werk);
  }, 30_000);

  it('the door says which self: Werk for Werk\'s address, the general persona for none, nobody for one not mine', async () => {
    const { a, made, werk } = await boot();
    expect(await a.selfOfAddress(werk)).toEqual({ id: made.id, key: werk });
    expect(await a.selfOfAddress(null)).toEqual({ id: 'default', key: null });
    expect(await a.selfOfAddress('an-address-that-is-not-mine')).toBe(null);
  }, 30_000);

  it('through the one door: an invite to an address no self owns is kept by nobody; one with no address stays the general persona\'s', async () => {
    const { a, router, events, refused } = await boot();
    const { makeInboundSelfDispatch } = await import('../src/v2/inboundSelf.js');
    const door = makeInboundSelfDispatch({ selfOf: (to) => a.selfOfAddress(to), handOn: router });
    const verdict = await door({ from: 'addr-cor', payload: invite('ev-nobody', 'niemands'), to: 'an-address-that-is-not-mine' });
    expect(verdict?.refused, 'not taken').toBe(true);
    expect(refused).toContainEqual(['calendar-invite', 'no-self-owns-the-address']);
    await door({ from: 'addr-cor', payload: invite('ev-general', 'algemeen') });
    const all = await events();
    expect(all.find((e) => e.title === 'niemands'), 'nobody keeps it').toBeUndefined();
    expect(all.find((e) => e.title === 'algemeen')?.createdBy, 'no address: the general persona, as before').toBe('me');
  }, 30_000);
});
