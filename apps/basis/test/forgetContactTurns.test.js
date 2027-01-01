/**
 * `/vergeet` ON A BOT'S NODE TAKES THE CONTACT TURNS TOO. A person who talks to the household bot from the Basis app
 * writes into the bot's inbox: each line (and each reply) is first kept as a contact turn in the node's contact store,
 * beside the thread's turns on the device log. `/vergeet` said "I no longer have any of our conversation" while every
 * one of those turns stayed. The door's forget now reaches the host's own store through `conversation.forget`, and the
 * store lets one person's threads go: theirs under any persona, nobody else's.
 */
import { describe, it, expect } from 'vitest';
import { EventLog } from '../src/eventLog.js';
import { createBotThreads, memoryThreadStore } from '../src/v2/botThreads.js';
import { withAssistantOps } from '../src/v2/assistantOps.js';
import { createContactDmStore } from '../src/v2/contactDmStore.js';
import { contactIdOf } from '../src/v2/contactId.js';

const BEA = 'bea-webid';
const COR = 'cor-webid';
const turn = (threadKey, text, direction = 'in') => ({ type: 'chat-message', text, source: { dm: true, threadKey, direction, nonce: `${threadKey}:${text}` } });

async function setUp() {
  const dms = createContactDmStore();
  await dms.addItems([
    turn(BEA, 'hallo bot'), turn(BEA, 'hallo Bea', 'out'),
    turn(contactIdOf(BEA, 'work'), 'from my work persona'),
    turn(COR, 'Cor here'),
  ]);
  const threads = createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() });
  await threads.load();
  const people = [{ id: BEA, channel: 'web', role: 'member' }, { id: COR, channel: 'web', role: 'member' }];
  const call = withAssistantOps({
    callSkill: async () => ({ ok: true }), threads, t: (k) => k, admin: { users: async () => people },
    conversation: { forget: (person) => dms.forgetPerson(person) },
  });
  return { dms, call };
}

describe('/vergeet takes the contact turns the inbox kept', () => {
  it('the person\'s turns go, under any persona; the bot\'s replies to them go; another person\'s stay', async () => {
    const { dms, call } = await setUp();
    const r = await call('assistant', 'assistant-forget', {}, { caller: BEA, threadId: BEA });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const left = (await dms.listOpen()).map((x) => x.text);
    expect(left).toEqual(['Cor here']);
  });

  it('forgetPerson counts what went and leaves an unknown person\'s call as nothing', async () => {
    const { dms } = await setUp();
    expect(await dms.forgetPerson('nobody')).toBe(0);
    expect(await dms.forgetPerson(COR)).toBe(1);
    expect((await dms.listOpen()).length).toBe(3);
  });

  it('a host whose store fails does not say the conversation is gone', async () => {
    const threads = createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() });
    await threads.load();
    const call = withAssistantOps({
      callSkill: async () => ({ ok: true }), threads, t: (k) => k, admin: { users: async () => [{ id: BEA, channel: 'web' }] },
      conversation: { forget: async () => { throw new Error('disk'); } },
    });
    const r = await call('assistant', 'assistant-forget', {}, { caller: BEA, threadId: BEA }).catch((e) => ({ thrown: e.message }));
    expect(r?.ok).not.toBe(true);
  });
});
