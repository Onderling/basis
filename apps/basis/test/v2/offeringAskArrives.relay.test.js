/**
 * A QUESTION ABOUT WHAT I OFFER ARRIVES, over a real relay. Anna's phone and her always-on device are one person; Bea is
 * a member of the same circle and asks about something Anna offers there. The question is a field on an ordinary 1:1
 * turn, sent to Anna's address in that circle. What decides where it lands is judged behind the contact door:
 *
 *   - shown and "people may ask me" on: ONE row in Anna's list, the same row on both her devices;
 *     and such questions do not count against the door's daily number for someone not yet answered;
 *   - unknown, not shown, or not askable: a plain message with one refusal-log line, and nothing different sent back;
 *   - a repeat, or a second question while the first is open: the same row;
 *   - from someone this device blocks: nothing at all;
 *   - an answer reaches Bea only for a question she asked; any other "answer" is a plain message.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { until } from '../support/pairRealAgents.js';
import { bootAnnaTwoDevices } from '../support/annaTwoDevices.js';
import { processRefusalLog } from '../../src/v2/refusalLog.js';

let GROUP;
const asksOf = async (node) => (await node.agent.callSkill('pinboard', 'listOfferingAsks', {}))?.asks ?? [];
const threadOf = async (node, who) => (await node.contactThreadChannel.rehydrate(who)) ?? [];
const turnSaying = (node, who, text) => until(async () => (await threadOf(node, who)).find((t) => t.text === text) ?? null, { timeout: 20_000, step: 150 });
const settle = (ms = 1500) => new Promise((r) => { setTimeout(r, ms); });

describe('a question about what I offer arrives', () => {
  let w; let A; let A2; let B;
  const offer = async (text, policy) => {
    const key = text.toLowerCase();
    expect((await A.agent.callSkill('agents', 'setProfileDriver', { id: 'default', key, kind: 'offering', text }))?.ok).toBe(true);
    if (policy) expect((await A.agent.callSkill('agents', 'setProfileDisclosure', { id: 'default', contextId: GROUP, key, ...policy }))?.ok).toBe(true);
  };
  const ask = (offering, text, extra = {}) => B.agent.offeringAsks.ask({ circleId: GROUP, who: A.pubKey, offering, text, ...extra });

  beforeAll(async () => {
    w = await bootAnnaTwoDevices({ setGroup: (id) => { GROUP = id; }, nodeOpts: { contactChannel: true }, byOffer: true });
    ({ A, A2, B } = w);
    await offer('Fietsen maken', { enabled: true, requestable: true });
    await offer('Boormachine', { enabled: true });                      // shown, no questions
    // questions on, no longer shown: the op refuses asking without showing, so it was shown when that was switched on
    await offer('Behang afstomen', { enabled: true, requestable: true });
    await offer('Behang afstomen', { enabled: false });
    await offer('Tuin sproeien', null);                                 // nothing set
  }, 240_000);
  afterAll(async () => { await w?.close?.(); });

  it('kept: one row in my list, the same on my other device; the thread quotes it; the asker is told nothing', async () => {
    const wire = vi.spyOn(B.agent, 'sendPeerMessage');
    const sent = await ask('Fietsen maken', 'Kun je mijn band plakken?');
    const out = wire.mock.calls.filter(([, p]) => p?.subtype === 'contact-msg');
    wire.mockRestore();
    // what leaves: one turn, to Anna's address in that circle, sealed; the relay reads no offering, and it names nobody
    expect(out.map(([to]) => to)).toEqual([A.agent.circleAddressFor(GROUP)]);
    expect(out[0][1].sealed, 'the turn is sealed').toBeTruthy();
    expect(JSON.stringify(out[0][1])).not.toMatch(/fietsen|band plakken|offeringAsk/i);
    for (const k of ['card', 'webid', 'displayName', 'linkToken', 'pairRequest', 'auth']) expect(out[0][1][k], k).toBeUndefined();
    expect(sent.ok, JSON.stringify(sent)).toBe(true);
    const row = await until(async () => (await asksOf(A))[0] ?? null, { timeout: 20_000, step: 150 });
    expect(row, 'no question in the list').toMatchObject({ from: B.pubKey, circleId: GROUP, offering: 'fietsen maken', askId: sent.id, text: 'Kun je mijn band plakken?', state: 'open' });
    expect((await turnSaying(A, B.pubKey, 'Kun je mijn band plakken?'))?.offeringAsk).toEqual({ circleId: GROUP, offering: 'fietsen maken', id: sent.id });
    const other = await until(async () => (await asksOf(A2))[0] ?? null, { timeout: 20_000, step: 300 });
    expect(other?.id, 'the same row on my other device').toBe(row.id);
    expect((await turnSaying(A2, B.pubKey, 'Kun je mijn band plakken?'))?.offeringAsk?.id).toBe(sent.id);
    await settle();
    expect(await asksOf(A2)).toHaveLength(1);
    // Bea: her own list holds nothing asked of her, her side of the thread shows what she asked, unanswered
    expect(await asksOf(B)).toEqual([]);
    expect((await threadOf(B, A.pubKey)).filter((t) => t.origin === 'bot'), 'something was sent back').toEqual([]);
    expect(await B.agent.offeringAsks.sent()).toMatchObject([{ askId: sent.id, state: 'open' }]);
  }, 90_000);

  it('a second question while the first is open updates that row', async () => {
    const sent = await ask('Fietsen maken', 'En de rem ook?');
    expect(await until(async () => ((await asksOf(A))[0]?.text === 'En de rem ook?' ? true : null), { timeout: 20_000, step: 150 })).toBe(true);
    expect(await asksOf(A)).toHaveLength(1);
    expect((await B.agent.offeringAsks.sent()).filter((s) => s.state === 'open').map((s) => s.askId), 'one open question on the asker\'s side too').toEqual([sent.id]);
  }, 60_000);

  it('a third, a fourth and a fifth the same day still arrive, on that one row', async () => {
    for (const text of ['En het zadel?', 'En de bel?', 'En het licht?']) {
      expect((await ask('Fietsen maken', text)).ok).toBe(true);
      expect(await until(async () => ((await asksOf(A))[0]?.text === text ? true : null), { timeout: 20_000, step: 150 }), text).toBe(true);
    }
    expect(await asksOf(A)).toHaveLength(1);
  }, 90_000);

  it('Anna writes to Bea: from here on Bea is past the door\'s budget for someone not yet answered (three turns a day)', async () => {
    const to = B.agent.circleAddressFor(GROUP);
    await A.contactThreadChannel.sendTurn({ peerAddr: to, threadId: B.pubKey, text: 'hoi Bea', inCircle: GROUP }).sent;
    expect((await turnSaying(B, A.pubKey, 'hoi Bea'))?.origin).toBe('bot');
    expect((await turnSaying(A2, B.pubKey, 'hoi Bea'))?.origin, 'the device a turn lands on knows it too').toBe('user');
  }, 60_000);

  it.each([
    ['Boormachine', 'offering-not-askable', 'ask-off'],
    ['Behang afstomen', 'offering-not-shown', 'ask-off'],
    ['Tuin sproeien', 'offering-not-shown', 'ask-off'],
    ['Ruimteschip', 'offering-unknown', 'ask-unknown'],
  ])('%s: a plain message with a remark for me, one log line (%s), nothing in the list, nothing back', async (offering, reason, held) => {
    const note = vi.spyOn(processRefusalLog(), 'note');
    const before = (await threadOf(B, A.pubKey)).filter((t) => t.origin === 'bot').length;
    expect((await ask(offering, `vraag over ${offering}`)).ok).toBe(true);
    const turn = await turnSaying(A, B.pubKey, `vraag over ${offering}`);
    expect(turn, 'the words disappeared').toMatchObject({ origin: 'bot', held });
    expect(turn.offeringAsk, 'the typed part is ignored').toBeUndefined();
    expect(note.mock.calls.map((c) => c[0]).filter((r) => r.check === 'offering-ask').map((r) => r.reason)).toEqual([reason]);
    note.mockRestore();
    await settle();
    expect((await asksOf(A)).map((a) => a.offering)).toEqual(['fietsen maken']);
    expect((await threadOf(B, A.pubKey)).filter((t) => t.origin === 'bot')).toHaveLength(before);
  }, 60_000);

  it('a question naming a circle the asker or I am not in is a plain message', async () => {
    const to = A.agent.circleAddressFor(GROUP);
    await B.contactThreadChannel.sendTurn({ peerAddr: to, threadId: A.pubKey, text: 'uit een andere kring', inCircle: GROUP, offeringAsk: { circleId: 'elders', offering: 'fietsen maken', id: 'x1' } }).sent;
    const turn = await turnSaying(A, B.pubKey, 'uit een andere kring');
    expect(turn).toMatchObject({ held: 'ask-elsewhere' });
    expect(await asksOf(A)).toHaveLength(1);
  }, 60_000);

  it('an answer nobody asked for is a plain message', async () => {
    const to = B.agent.circleAddressFor(GROUP);
    await A.contactThreadChannel.sendTurn({ peerAddr: to, threadId: B.pubKey, text: 'ja hoor', inCircle: GROUP, offeringAnswer: { id: 'never-asked', verdict: 'accept' } }).sent;
    const turn = await turnSaying(B, A.pubKey, 'ja hoor');
    expect(turn?.origin).toBe('bot');
    expect(turn.offeringAnswer).toBeUndefined();
  }, 60_000);

  it('my answer reaches the asker, closes her row, and is shown as an answer', async () => {
    const [row] = await asksOf(A);
    const done = await A.agent.callSkill('pinboard', 'decideOfferingAsk', { id: row.id, verdict: 'answer', text: 'Ja, zaterdag.' });
    expect(done, JSON.stringify(done)).toMatchObject({ ask: { state: 'answered' }, told: true });
    expect((await turnSaying(B, A.pubKey, 'Ja, zaterdag.'))?.offeringAnswer).toEqual({ id: row.askId, verdict: 'answer', offering: 'fietsen maken' });
    expect((await B.agent.offeringAsks.sent()).find((s) => s.askId === row.askId)).toMatchObject({ state: 'answered' });
  }, 60_000);

  it('declining and saying so reaches the asker and closes her row', async () => {
    await ask('Fietsen maken', 'En een bakfiets?');
    const row = await until(async () => (await asksOf(A)).find((a) => a.text === 'En een bakfiets?') ?? null, { timeout: 20_000, step: 150 });
    expect(await A.agent.callSkill('pinboard', 'decideOfferingAsk', { id: row.id, verdict: 'decline-told' })).toMatchObject({ ask: { state: 'declined' }, told: true });
    expect(await until(async () => ((await B.agent.offeringAsks.sent()).find((s) => s.askId === row.askId)?.state === 'declined' ? true : null), { timeout: 20_000, step: 150 })).toBe(true);
    expect((await threadOf(B, A.pubKey)).find((t) => t.offeringAnswer?.id === row.askId)?.offeringAnswer.verdict).toBe('decline');
  }, 60_000);

  it('declining quietly sends nothing', async () => {
    await ask('Fietsen maken', 'Nog een fiets?');
    const row = await until(async () => (await asksOf(A)).find((a) => a.text === 'Nog een fiets?') ?? null, { timeout: 20_000, step: 150 });
    const before = (await threadOf(B, A.pubKey)).length;
    const done = await A.agent.callSkill('pinboard', 'decideOfferingAsk', { id: row.id, verdict: 'decline' });
    expect(done?.ask?.state).toBe('declined');
    expect(done.told).toBeUndefined();
    await settle();
    expect(await threadOf(B, A.pubKey)).toHaveLength(before);
    expect((await B.agent.offeringAsks.sent()).find((s) => s.askId === row.askId)?.state).toBe('open');
  }, 60_000);

  it('from someone this device blocks: nothing, neither a row nor a message', async () => {
    // a block holds on the device it was set on, and a turn lands on whichever device holds the address: both
    for (const node of [A, A2]) {
      await node.agent.callSkill('basis', 'mute', { peer: B.pubKey });
      expect(await node.agent.messageRequests.isBlocked(B.agent.circleAddressFor(GROUP)), 'the block covers her address in the circle').toBe(true);
    }
    await ask('Fietsen maken', 'geblokkeerd');
    await settle(3000);
    expect((await asksOf(A)).map((a) => a.text)).not.toContain('geblokkeerd');
    expect((await threadOf(A, B.pubKey)).map((t) => t.text)).not.toContain('geblokkeerd');
  }, 60_000);
});
