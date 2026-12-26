/**
 * A LINE PASSED ON FROM THE "+" ARRIVES: the op runs through the agent as a card's button runs it, goes out by the
 * contact thread's own send, crosses a real relay, and stands in the other person's thread and in the sender's own.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { sendContactLine } from '../src/v2/passLine.js';
import { loadBookRows } from '../src/v2/contactsSource.js';
import { contactReplyRows, passedReplies } from '../src/v2/passedReply.js';

describe('a line passed on to a contact', () => {
  let relay; let ann; let cor;
  const boot = (name) => bootRealAgentNode(name, { contactChannel: true, agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } });
  const call = (node) => (app, op, args) => node.agent.callSkill(app, op, args);

  beforeAll(async () => {
    relay = await startJourneyRelay();
    ann = await boot('ann'); cor = await boot('cor');
    await connectNodesOverRelay([ann, cor], { relayUrl: relay.url });
    // each kept the other: a first message from someone Cor did not choose would wait as a request
    await ann.agent.callSkill('pinboard', 'addContact', { webid: cor.pubKey, pubKey: cor.pubKey, displayName: 'Cor' });
    await cor.agent.callSkill('pinboard', 'addContact', { webid: ann.pubKey, pubKey: ann.pubKey, displayName: 'Ann' });
  }, 120_000);
  afterAll(async () => { await teardown(ann, cor); await relay?.close?.(); });

  it('before a shell gave its sends the op sends nothing and says so', async () => {
    expect(await ann.agent.callSkill('messages', 'passLine', { to: `contact:${cor.pubKey}`, text: 'te vroeg' })).toMatchObject({ ok: false, error: 'no-way-to-send' });
  });

  it('the op reaches the other person, once, and the sender\'s own thread has it', async () => {
    ann.agent.passLineBy({ contact: async (contactId, text) => sendContactLine({ channel: ann.contactThreadChannel, rows: await loadBookRows(call(ann)), contactId, text }) });
    expect(await ann.agent.callSkill('messages', 'passLine', { to: `contact:${cor.pubKey}`, text: 'ik ben later' })).toMatchObject({ ok: true, passed: { name: 'Cor' } });
    const texts = async (node, id) => ((await node.contactThreadChannel.rehydrate(id)) ?? []).map((m) => m.text);
    await until(async () => ((await texts(cor, ann.pubKey)).includes('ik ben later') ? true : null), { timeout: 20_000, step: 250 });
    expect((await texts(cor, ann.pubKey)).filter((x) => x === 'ik ben later')).toHaveLength(1);
    expect(await texts(cor, ann.pubKey)).not.toContain('te vroeg');
    expect(await texts(ann, cor.pubKey)).toContain('ik ben later');
  }, 60_000);

  it('what the other person writes back is found as the reply, by when it arrived', async () => {
    const at = Date.now();
    await ann.agent.callSkill('messages', 'passLine', { to: `contact:${cor.pubKey}`, text: 'neem ik brood mee?' });
    const replies = () => passedReplies([{ passed: { to: `contact:${cor.pubKey}`, name: 'Cor', at } }], { contact: async (id) => contactReplyRows(await ann.contactThreadChannel.rehydrate(id)) });
    expect(await replies()).toEqual([]);
    cor.agent.passLineBy({ contact: async (contactId, text) => sendContactLine({ channel: cor.contactThreadChannel, rows: await loadBookRows(call(cor)), contactId, text }) });
    expect(await cor.agent.callSkill('messages', 'passLine', { to: `contact:${ann.pubKey}`, text: 'ja graag' })).toMatchObject({ ok: true });
    const got = await until(async () => { const r = await replies(); return r.length ? r : null; }, { timeout: 20_000, step: 250 });
    expect(got).toMatchObject([{ name: 'Cor', text: 'ja graag' }]);
    const [turn] = (await ann.contactThreadChannel.rehydrate(cor.pubKey)).filter((m) => m.text === 'ja graag');
    expect(turn.receivedAt, 'the arrival is kept with the turn, so a clock that differs does not hide it').toBeGreaterThan(at);
  }, 60_000);

  it('a contact that asked for the filter never receives the number: it is out before the line leaves, and the answer says so', async () => {
    const rows = (await loadBookRows(call(ann))).map((r) => (r.contactId === cor.pubKey ? { ...r, redact: 'pre-send' } : r));
    expect(rows.some((r) => r.redact === 'pre-send'), 'Cor is on the list').toBe(true);
    ann.agent.passLineBy({ contact: (contactId, text) => sendContactLine({ channel: ann.contactThreadChannel, rows, contactId, text }) });
    const r = await ann.agent.callSkill('messages', 'passLine', { to: `contact:${cor.pubKey}`, text: 'mijn rekening is NL91ABNA0417164300 hoor' });
    expect(r).toMatchObject({ ok: true, passed: { filtered: true } });
    const got = async () => ((await cor.contactThreadChannel.rehydrate(ann.pubKey)) ?? []).map((m) => m.text).find((x) => x?.startsWith('mijn rekening')) ?? null;
    expect(await until(got, { timeout: 20_000, step: 250 })).toBe('mijn rekening is [iban] hoor');
  }, 60_000);
});
