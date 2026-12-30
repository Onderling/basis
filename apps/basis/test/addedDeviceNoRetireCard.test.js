/**
 * A DEVICE ADDED TO THE PERSON HAS NOTHING TO RETIRE. Adding a device and restoring from the phrase run the same phrase
 * ceremony and leave the same note for the next boot, but only after a restore do the person's other devices still have
 * to be retired. Today's retire card reads `restoreHoldStatus().retirePending`; on an added device its button would
 * retire the phone the person still holds. The ceremony knows which of the two it was, and its note says so: an offer
 * that merely lies in this device's storage does not make a restore an add.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../src/eventLog.js';
import { bootRealAgentNode, createCircle, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, ENROLL_OFFER_STORAGE_KEY } from '../src/v2/enrollOffer.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

describe('who is asked to retire their other devices', () => {
  let nodes = [];
  afterEach(async () => { await teardown(...nodes); nodes = []; });
  const boot = async (label, agentOpts = {}) => { const n = await bootRealAgentNode(label, { agentOpts }); nodes.push(n); return n; };

  /** A phone with a circle, its phrase and its offer; and a new device that has the offer in its storage, not started. */
  const phoneAndNew = async () => {
    const phone = await boot('phone');
    await createCircle(phone, { setId: () => {}, name: 'Thuis' });
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const built = await phone.agent.callSkill('household', 'buildEnrollOffer', { relayUrl: 'wss://relay.test' });
    const enrollOfferStorage = memStorage();
    expect((await stashEnrollOffer(enrollOfferStorage, built.uri)).ok, JSON.stringify(built)).toBe(true);
    const opts = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), enrollOfferStorage };
    return { phrase, opts, pre: await boot('second-pre', opts) };
  };
  const asksToRetire = async (opts) => (await boot('second', opts)).agent.restoreHoldStatus().retirePending;

  it('a device added with an offer is not asked, also not after a restart with the offer used up', async () => {
    const { phrase, opts, pre } = await phoneAndNew();
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'second' })).ok).toBe(true);
    expect(await asksToRetire(opts), 'the added device asks to retire the phone').toBe(false);
    opts.enrollOfferStorage.removeItem(ENROLL_OFFER_STORAGE_KEY);
    expect(await asksToRetire(opts), 'after a restart').toBe(false);
  }, 60_000);

  it.each([[true, 'comes back'], [false, 'stays away']])('an added device, restarted, that has retired another one: %s; a history that shows its address was used elsewhere: the card %s', async (retires) => {
    const { phrase, opts, pre } = await phoneAndNew();
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'second' })).ok).toBe(true);
    const added = await boot('second', opts);
    if (retires) expect(await added.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase })).toMatchObject({ ok: true });
    const { agent } = await boot('second-again', { ...opts, deviceLog: new EventLog({ initial: [], muted: [] }) });
    expect(agent.restoreHoldStatus().retirePending, 'nothing came in yet').toBe(false);
    agent.membershipRail.ownAddressUsedElsewhere = async () => true;   // what the lane says then: restoreSeekMemberBehind.relay.test.js
    agent.restoreCatchUpAnswered('c', agent.membershipRail.entryKind);
    await new Promise((r) => { setTimeout(r, 50); });
    expect(agent.restoreHoldStatus().retirePending).toBe(retires);
  }, 60_000);

  it('a device restored from the phrase is asked, also with an old offer still in its storage', async () => {
    const { phrase, opts, pre } = await phoneAndNew();
    expect((await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).ok).toBe(true);
    expect(await asksToRetire(opts)).toBe(true);
  }, 60_000);
});
