/**
 * WHAT THE THREAD HEADER SAYS IS WHAT THE SEAL DOES. The header (`contactSeal.statusFor`) and the seal
 * (`contactSeal.sealFor`) make one decision (`contactSealTarget`). The header used to ask the DEFAULT persona's key,
 * while a contact filed under a persona is sealed from THAT persona's key, and not to the person at all when that
 * persona has none. The header then stayed silent, which is the strong case, for a message that went sealed to a
 * device only.
 *
 * Real agents over the shared bus: the phone takes Cor's card (so Cor's person key is known) and files Cor under a
 * persona, the add sheet's choice.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { bootRealAgentNode, connectNodesOverBus, teardown } from '../support/pairRealAgents.js';
import { EventLog } from '../../src/eventLog.js';
import { contactIdOf } from '../../src/v2/contactId.js';
import { contactSealMark } from '../../src/v2/contactSealMark.js';

const log = () => new EventLog({ initial: [], muted: [] });

describe('the contact header follows the seal', () => {
  let phone; let cor; let personaId; let contactId;

  beforeAll(async () => {
    phone = await bootRealAgentNode('phone', { contactChannel: true, pairRoster: false, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    cor = await bootRealAgentNode('cor', { contactChannel: true, pairRoster: false, agentOpts: { deviceLog: log() } });
    await connectNodesOverBus([phone, cor]);
    const card = await cor.agent.callSkill('pinboard', 'getContactShareQr', {});
    const r = await phone.agent.callSkill('pinboard', 'addContactFromQr', { payload: card.payload });
    expect(r?.error, JSON.stringify(r)).toBeUndefined();
    personaId = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Buurt' })).id;
    expect((await phone.agent.callSkill('pinboard', 'setContactPersona', { webid: cor.pubKey, persona: personaId }))?.error ?? null).toBe(null);
    contactId = contactIdOf(cor.pubKey, personaId);
  }, 120_000);
  afterAll(async () => { await teardown(phone, cor); });

  const both = async () => ({
    status: await phone.agent.contactSeal.statusFor(cor.pubKey, { contactId }),
    sealed: await phone.agent.contactSeal.sealFor(cor.pubKey, { text: 'hoi' }, { contactId }),
  });

  it('the default holds a person key and Cor\'s is known: the precondition of the case', async () => {
    expect(phone.agent.persona('default')?.personKey, 'the default has a person key').toBeTruthy();
    expect(await phone.agent.contactSeal.statusFor(cor.pubKey), 'Cor, read as the default\'s contact').toMatchObject({ sealed: 'person' });
  });

  it('a contact under a persona WITHOUT a key: the seal is not made, and the header is not silent', async () => {
    const rt = phone.agent.persona(personaId);
    expect(rt, 'the persona runs').toBeTruthy();
    const kept = rt.personKey;
    rt.personKey = null;   // the persona holds no person key (one made before keys, or not restored yet)
    try {
      const { status, sealed } = await both();
      expect(sealed, 'the message is sealed to the device only').toBe(null);
      expect(status, 'the header says the strong case for a message sealed to a device only').toMatchObject({ sealed: 'device' });
      expect(contactSealMark(status).header, 'silence in the header').not.toBe(null);
    } finally { rt.personKey = kept; }
  });

  it('a contact under a persona WITH a key: the header says the person, sealed to the key the seal used', async () => {
    const rt = phone.agent.persona(personaId);
    expect(rt.personKey, 'the persona holds its own person key (the case above takes it away)').toBeTruthy();
    const { status, sealed } = await both();
    expect(sealed, 'sealed from the persona').toBeTruthy();
    expect(status).toMatchObject({ sealed: 'person', to: { version: sealed.to.version, pubKey: sealed.to.pubKey } });
  });
});
