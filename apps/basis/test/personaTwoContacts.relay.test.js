/**
 * A PERSON TWO PERSONAS KNOW IS TWO CONTACTS. Cor is persona A's contact and writes to persona B. B says yes: now A and B
 * each have their own Cor, each with its own thread, and each answers as itself. Nothing moves away from A.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown, pairCircleWith } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { contactIdOf } from '../src/v2/contactId.js';
import { loadContactRoster } from '../src/v2/contactsSource.js';
import { changeContactLens } from '../src/v2/contactLens.js';
import { createLocalBuiltins } from '../src/core/localBuiltins.js';
import { acceptMessageRequest } from '../src/v2/messageRequestAccept.js';

describe('one person, a contact of two personas', () => {
  let relay; let phone; let cor; let A; let B; let aId; let bId;
  const callOf = (node) => (a, o, x) => node.agent.callSkill(a, o, x);
  const cors = async () => ((await phone.agent.callSkill('pinboard', 'listContacts', {}))?.contacts ?? []).filter((c) => c.webid === cor.pubKey);
  const requestTo = (node, from, persona = null) => until(async () => ((await node.agent.callSkill('pinboard', 'listMessageRequests', persona ? { persona } : {}))?.requests ?? []).find((q) => q.from === from) ?? null, { timeout: 20_000, step: 200 });

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone', { contactChannel: true, pairRoster: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    cor = await bootRealAgentNode('cor', { contactChannel: true, pairRoster: true, agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } });
    await connectNodesOverRelay([phone, cor], { relayUrl: relay.url });
    aId = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Club' })).id;
    bId = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Buurt' })).id;
    A = phone.agent.persona(aId); B = phone.agent.persona(bId);
    for (const p of [A, B]) await phone.agent.sa.relays.add(relay.url, { identity: p.chatId, awaitReady: true });
    await phone.agent.callSkill('pinboard', 'addContact', { webid: cor.pubKey, pubKey: cor.pubKey, displayName: 'Cor' });
    await phone.agent.callSkill('pinboard', 'setContactPersona', { webid: cor.pubKey, persona: aId });
    await cor.agent.callSkill('pinboard', 'addContact', { webid: B.chatId.pubKey, pubKey: B.chatId.pubKey, displayName: 'Buur' });
    await cor.contactThreadChannel.sendTurn({ peerAddr: B.chatId.pubKey, threadId: B.chatId.pubKey, text: 'hoi buur', messageId: 'n-1' }).sent;
    expect(await requestTo(phone, cor.pubKey, bId), 'a request at B').toBeTruthy();
    expect((await acceptMessageRequest({ callSkill: callOf(phone), channel: phone.contactThreadChannel, from: cor.pubKey, persona: bId }))?.accepted).toBe(true);
  }, 120_000);
  afterAll(async () => { await teardown(phone, cor); await relay?.close?.(); });

  it('after the yes, A and B each have their own Cor', async () => {
    expect((await cors()).map((c) => c.persona).sort()).toEqual([aId, bId].sort());
  });

  it('hiding Cor at B leaves A\'s Cor shown', async () => {
    await phone.agent.callSkill('pinboard', 'setContactHidden', { webid: cor.pubKey, persona: bId, hidden: true });
    expect(Object.fromEntries((await cors()).map((c) => [c.persona, c.hidden]))).toEqual({ [aId]: false, [bId]: true });
    await phone.agent.callSkill('pinboard', 'setContactHidden', { webid: cor.pubKey, persona: bId, hidden: false });
  });

  it('each has its own thread, and each answers as itself', async () => {
    const thread = async (persona) => ((await phone.contactThreadChannel.rehydrate(contactIdOf(cor.pubKey, persona))) ?? []).map((t) => t.text);
    expect(await thread(bId), 'what Cor wrote to B is in B\'s thread').toContain('hoi buur');
    expect(await thread(aId), 'and not in A\'s').not.toContain('hoi buur');
    const say = (persona, text, messageId) => phone.contactThreadChannel.sendTurn({ peerAddr: cor.pubKey, threadId: contactIdOf(cor.pubKey, persona), text, messageId }).sent;
    await say(bId, 'dag van B', 'n-2');
    await say(aId, 'dag van A', 'n-3');
    expect(await requestTo(cor, A.chatId.pubKey), 'A\'s line is from A').toBeTruthy();
    const atCor = await until(async () => { const t = ((await cor.contactThreadChannel.rehydrate(B.chatId.pubKey)) ?? []).map((x) => x.text); return t.includes('dag van B') ? t : null; }, { timeout: 20_000, step: 200 });
    expect(atCor, 'B\'s line is from B, and A\'s is not').not.toContain('dag van A');
    expect(await thread(aId)).toEqual(['dag van A']);
    expect(await thread(bId)).toEqual(['hoi buur', 'dag van B']);
    // Cor answers B: B's thread again
    await cor.contactThreadChannel.sendTurn({ peerAddr: B.chatId.pubKey, threadId: B.chatId.pubKey, text: 'tot zo buur', messageId: 'n-4' }).sent;
    expect(await until(async () => ((await thread(bId)).includes('tot zo buur') ? true : null), { timeout: 20_000, step: 200 }).catch(() => null), 'in B\'s thread').toBe(true);
    expect(await thread(aId)).toEqual(['dag van A']);
  }, 90_000);

  it('the contacts list has a row for each, told apart by whose contact it is', async () => {
    const rows = (await loadContactRoster({ agent: phone.agent, callSkill: callOf(phone), peerGraph: { all: async () => [{ pubKey: cor.pubKey }] } })).filter((r) => r.webid === cor.pubKey);
    expect(rows.map((r) => r.contactId).sort()).toEqual([contactIdOf(cor.pubKey, aId), contactIdOf(cor.pubKey, bId)].sort());
    expect(new Set(rows.map((r) => r.lookalike)).size, 'each says which of mine').toBe(2);
    expect(rows.every((r) => r.lookalike && !r.lookalike.includes(':'))).toBe(true);
  });

  it('a file from A\'s thread leaves as A', async () => {
    const sent = [];
    const agent = { ...phone.agent, isPeerReachable: () => true, sendPeerMessage: async (to, payload, opts) => { sent.push({ to, payload, opts }); return { delivered: true }; } };
    const builtins = createLocalBuiltins({ agent, t: (k) => k, openFilePicker: async () => ({ name: 'a.txt', type: 'text/plain', size: 2, dataB64: 'aGk=' }) });
    for (const [persona, me] of [[aId, A], [bId, B]]) {
      sent.length = 0;
      const r = await builtins['send-file']({ peer: cor.pubKey, contactId: contactIdOf(cor.pubKey, persona) });
      expect(r?.error).toBeUndefined();
      const [{ opts, payload }] = sent;
      const as = opts.circleId ? phone.agent.circleSelf(opts.circleId).webid : opts.sendAs;
      expect(as).toBe(me.chatId.pubKey);
      if (payload.sealed) expect(payload.sealed.from.pubKey, 'sealed from it too').toBe(me.personIdentity.pubKey);
    }
  });

  it('named without a persona, Cor is nobody: the general persona has no Cor', async () => {
    const act = (op, args = {}) => phone.agent.callSkill('pinboard', op, { webid: cor.pubKey, ...args });
    const before = (await cors()).map((c) => [c.persona, c.trustLevel]).sort();
    expect((await act('setContactTrust', { level: 'trusted' }))?.error).toBeTruthy();
    expect((await act('setContactPersona', { persona: bId }))?.error).toBeTruthy();
    expect(await phone.agent.isKeptContact(cor.pubKey, phone.agent.pubKey), 'a turn to the general address is a stranger\'s').toBe(false);
    expect((await cors()).map((c) => [c.persona, c.trustLevel]).sort()).toEqual(before);
    // …and a list of contacts names each row by its own id, so an act on a row is about that one
    const items = (await phone.agent.callSkill('pinboard', 'listContacts', {})).items.filter((i) => i.webid === cor.pubKey);
    expect(items.map((i) => i.id).sort()).toEqual([contactIdOf(cor.pubKey, aId), contactIdOf(cor.pubKey, bId)].sort());
  });

  it('an appointment is shared by the persona whose contact was picked', async () => {
    // the pair circle of Buurt and Cor forms behind their first turns; a share goes into it
    expect(await pairCircleWith(phone, cor.pubKey, { self: B.chatId.pubKey, timeout: 30_000 })).toBeTruthy();
    const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const made = await phone.agent.callSkill('calendar', 'addEvent', { title: 'Tandarts', startsAt: `${day}T10:00:00.000Z` });
    expect(made?.itemId, JSON.stringify(made)).toBeTruthy();
    const share = (who) => phone.agent.callSkill('calendar', 'shareEvent', { id: made.itemId, with: who });
    expect((await share(cor.pubKey))?.code, 'the general persona has no Cor').toBe('no-contact');
    const picks = ((await phone.agent.callSkill('calendar', 'shareTargets', {}))?.items ?? []).map((i) => i.id);
    expect(picks).toContain(contactIdOf(cor.pubKey, bId));
    expect(picks).not.toContain(cor.pubKey);
    expect((await share(contactIdOf(cor.pubKey, bId)))?.ok).toBe(true);
  }, 60_000);

  it('a contact given to another persona takes the thread along; the one who keeps it keeps its own', async () => {
    const C = await phone.agent.createPersona?.({ name: 'Cee' }).catch(() => null);
    const to = C?.id ?? 'default';
    const r = await changeContactLens({ callSkill: callOf(phone), contactId: contactIdOf(cor.pubKey, bId), persona: to });
    expect(r.error).toBeUndefined();
    expect(r.contactId).toBe(contactIdOf(cor.pubKey, to));
    const texts = async (id) => (await phone.contactThreadChannel.rehydrate(id)).map((t) => t.text);
    expect(await texts(r.contactId)).toEqual(['hoi buur', 'dag van B', 'tot zo buur']);
    expect(await texts(contactIdOf(cor.pubKey, bId))).toEqual([]);
    expect(await texts(contactIdOf(cor.pubKey, aId))).toEqual(['dag van A']);
  });
});
