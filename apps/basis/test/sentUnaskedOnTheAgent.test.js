/**
 * What goes to a company's model without asking, kept on the real agent: the box on the card writes it through the
 * list's own op, the next line reads it, Mij shows it and takes it off, and the person-facing property op cannot touch it.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createPlusDoor } from '../src/assistant/plusDoor.js';
import { createBotThreads, memoryThreadStore } from '../src/v2/botThreads.js';
import { sentUnaskedRow } from '../src/v2/sentUnaskedRow.js';

const LINE = 'can you think about the plumber, account NL91 ABNA 0417 1643 00, some day';

describe('the list of what is sent without asking, on the real agent', () => {
  let agent;
  afterAll(async () => { await agent?.shutdown?.(); });

  it('ticked on the card, used by the next line, shown and taken off in Mij', async () => {
    agent = await createRealHouseholdAgent({ seedHousehold: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() });
    const call = (app, op, args) => agent.callSkill(app, op, args);
    const kinds = async (id) => (await call('agents', 'getSentUnasked', { id }))?.kinds;
    expect(await kinds('default')).toEqual({});

    const sent = [];
    const door = createPlusDoor({
      llm: { invoke: async (req) => { sent.push(JSON.stringify(req.messages)); return { replyText: 'fine' }; } },
      threads: createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() }),
      threadId: 'own:me', t: (k) => k, lang: 'en', readAs: () => call,
      ownRoute: () => ({ set: true, kind: 'cloud', confidential: false, host: 'model.example' }),
    });
    const asked = await door.read(LINE);
    expect(asked.askSend?.kinds, JSON.stringify(asked)).toEqual(['iban']);
    expect(sent).toEqual([]);
    await door.answerSend(asked.askSend, { how: 'without', remember: true });
    expect(await kinds('default')).toEqual({ iban: 'without' });
    expect((await door.read(LINE)).askSend).toBeUndefined();
    expect(sent).toHaveLength(2);
    expect(sent.join()).not.toContain('0417');

    // a persona with no list of its own has the general persona's; taking a kind off there leaves the general one
    const made = await call('agents', 'createProfile', { name: 'Werk' });
    expect(await kinds(made.id)).toEqual({ iban: 'without' });
    const row = sentUnaskedRow({ id: made.id, properties: {} }, { general: { id: 'default', properties: (await call('agents', 'getProfileProperties', { id: 'default' })).properties } });
    expect(row.entries.map((e) => e.kind)).toEqual(['iban']);
    const { app, opId, args } = row.entries[0].remove;
    expect((await call(app, opId, args)).ok).toBe(true);
    expect(await kinds(made.id)).toEqual({});
    expect(await kinds('default')).toEqual({ iban: 'without' });

    expect(await call('agents', 'setProfileProperty', { id: 'default', key: '_send.unasked', value: { kinds: { bsn: 'written' } } })).toMatchObject({ ok: false, reason: 'reserved-key' });
    // a kind the manifest does not name never reaches the list
    await expect(call('agents', 'setSentUnasked', { id: 'default', kind: 'shoe-size', how: 'written' })).rejects.toThrow(/must be one of/);

    // a place a typed line goes to at once stands on the same list, beside the kinds, by the same op
    const list = async (id) => { const { kinds: k, to } = await call('agents', 'getSentUnasked', { id }); return { kinds: k, to }; };
    expect((await call('agents', 'setSentUnasked', { id: 'default', to: 'circle:c1', name: 'Thuis', how: 'written' })).ok).toBe(true);
    expect(await list('default')).toEqual({ kinds: { iban: 'without' }, to: { 'circle:c1': 'Thuis' } });
    const props = (await call('agents', 'getProfileProperties', { id: 'default' })).properties;
    const place = sentUnaskedRow({ id: 'default', properties: props }).entries.at(-1);
    expect(place.name).toBe('Thuis');
    expect((await call(place.remove.app, place.remove.opId, place.remove.args)).ok).toBe(true);
    expect(await list('default')).toEqual({ kinds: { iban: 'without' }, to: {} });
    // what is no place, both at once, or neither: refused, and nothing changed
    for (const bad of [{ to: 'c1' }, { to: 'circle:c1', kind: 'bsn' }, {}, { to: 'circle:c1', how: 'without' }]) {
      expect((await call('agents', 'setSentUnasked', { id: 'default', how: 'written', ...bad })).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(await list('default')).toEqual({ kinds: { iban: 'without' }, to: {} });
  }, 60_000);
});
