/**
 * THE MEMBER'S OWN KEY IS ON EVERY DEVICE OF THAT MEMBER. A member's row in a circle names them by their persona's chat
 * key; a new address for that row is to be kept only when that key signs it (who may give an existing member a new
 * address). That works only if every device of the member holds the key: a device restored from the phrase, and a device
 * ENROLLED with it (the add-a-device ceremony, whose per-circle keys come from a delegation). A stranger has neither.
 *
 * Booted real agents, no relay: the phone, a device enrolled from it, a device restored from its phrase. For the general
 * persona and a persona of its own, each device's chat key is the phone's, and it signs the circle link message so that
 * the phone's key verifies it.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { AgentIdentity, circleLinkMessage } from '@onderling/core';
import { bootRealAgentNode, createCircle, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer } from '../src/v2/enrollOffer.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const vaults = () => ({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() });

/** The persona's chat key on a device, and whether it signs the link message as that key. */
const memberKeyOf = (node, pid, address) => {
  const id = node.agent.persona(pid)?.chatId ?? null;
  if (!id) return { pubKey: null, signs: false };
  const msg = circleLinkMessage('c-test', address, id.pubKey);
  let sig = null; try { sig = id.sign(msg); } catch { sig = null; }
  return { pubKey: id.pubKey, sig, msg };
};

let THUIS;   // the circle ids, as the helper mints them

describe("the member's own key is on every device of that member", () => {
  const nodes = [];
  afterAll(async () => { await teardown(...nodes); });

  it('an enrolled device and a restored device hold the general persona\'s key and a persona\'s, and sign as it', async () => {
    const phone = await bootRealAgentNode('phone', { agentOpts: vaults() });
    nodes.push(phone);
    const b = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Buurt' })).id;
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect(typeof phrase, 'the phone shows its phrase').toBe('string');

    // ENROLLED: the add-a-device ceremony, with both personas picked (an offer names the circles to bring along)
    await createCircle(phone, { setId: (id) => { THUIS = id; }, name: 'Thuis' });
    const offer = await phone.agent.callSkill('household', 'buildEnrollOffer', {});
    const storage = memStorage();
    const stashed = await stashEnrollOffer(storage, offer.uri);
    expect(stashed.ok, `the enrol offer: ${JSON.stringify(offer).slice(0, 200)} → ${JSON.stringify(stashed)}`).toBe(true);
    const ev = vaults();
    const pre = await bootRealAgentNode('enrol-pre', { agentOpts: { ...ev, enrollOfferStorage: storage } });
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'tweede', personas: [b] })).ok).toBe(true);
    await teardown(pre);
    const enrolled = await bootRealAgentNode('enrolled', { agentOpts: { ...ev, enrollOfferStorage: storage } });
    nodes.push(enrolled);

    // RESTORED: the phrase and the recovery file on a new device, the persona received, then the boot (as a restore runs)
    const file = (await phone.agent.callSkill('household', 'exportRecoveryFile', {}))?.file;
    const rv = vaults();
    const rpre = await bootRealAgentNode('restore-pre', { agentOpts: { ...rv } });
    expect((await rpre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).ok).toBe(true);
    await teardown(rpre);
    const rmid = await bootRealAgentNode('restore-mid', { agentOpts: { ...rv } });
    expect((await rmid.agent.callSkill('household', 'importRecoveryFile', { file }))?.ok).toBe(true);
    const got = await rmid.agent.callSkill('household', 'receivePersonas', { mnemonic: phrase, personas: [b] });
    expect(got?.ok, JSON.stringify(got)).toBe(true);
    await teardown(rmid);
    const restored = await bootRealAgentNode('restored', { agentOpts: { ...rv } });
    nodes.push(restored);

    const ADDR = 'some-new-address';
    for (const pid of ['default', b]) {
      const mine = memberKeyOf(phone, pid, ADDR);
      expect(mine.pubKey, `the phone has ${pid}'s key`).toBeTruthy();
      for (const [name, node] of [['enrolled', enrolled], ['restored', restored]]) {
        const theirs = memberKeyOf(node, pid, ADDR);
        expect(theirs.pubKey, `${name}: ${pid}'s member key is the phone's`).toBe(mine.pubKey);
        expect(theirs.sig, `${name}: ${pid}'s key signs`).toBeTruthy();
        expect(AgentIdentity.verify(theirs.msg, theirs.sig, mine.pubKey), `${name}: the signature verifies against the row's member key`).toBe(true);
      }
    }
  }, 120_000);
});
