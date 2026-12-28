/**
 * THE TWO SIDES OF A QUESTION ABOUT AN OFFERING, without a network: the shapes that travel, every reason a question does
 * not reach the list, and what leaves when the person answers. The relay test proves the road; this pins the branches it
 * does not walk.
 */
import { describe, it, expect, vi } from 'vitest';
import { setDisclosure } from '@onderling/agent-registry';
import { createOfferingAskSides, offeringFieldsOf, offeringFieldsOnWire, offeringTurnLine } from '../../src/v2/offeringAskTurn.js';
import { heldNoteKey, heldNoteDismissable, HELD_NOTES } from '../../src/v2/heldNote.js';
import { createContactDmStore } from '../../src/v2/contactDmStore.js';
import { REFUSAL_CODES } from '../../src/v2/refusalLog.js';
import en from '../../src/locales/circle.en.json';
import nl from '../../src/locales/circle.nl.json';

const at = (tree, key) => key.split('.').reduce((o, k) => o?.[k], tree.circle ? tree : { circle: tree });
const ANN = { webid: 'pk-ann', circleAddress: 'addr-ann' };

function sides({ policy = { perContext: {} }, keep = { kept: true }, ready = true, member = ANN, ...o } = {}) {
  const asks = { ready: vi.fn(async () => ready), keep: vi.fn(async () => keep), noteSent: vi.fn(async () => ({ kept: true })), takeAnswer: vi.fn(async () => null), sent: vi.fn(async () => []) };
  const refused = vi.fn();
  const s = createOfferingAskSides({
    asks: () => asks, myAddressIn: (c) => (c === 'k1' ? 'addr-me' : null), myCircles: async () => ['k1'],
    memberIn: async (c, who) => (member && (who === member.circleAddress || who === member.webid) ? member : null),
    personaIn: () => 'default', driversOf: async () => ({ p1: { kind: 'offering', text: 'Fietsen maken' }, p2: { kind: 'need', text: 'Oppas' } }),
    policyOf: async () => policy, acceptWords: (x) => `ja: ${x}`, declineWords: (x) => `nee: ${x}`, canSeal: async () => true, refused, genId: () => 'q1', now: () => 1000, ...o,
  });
  return { s, asks, refused };
}
const both = setDisclosure(setDisclosure({ perContext: {} }, 'k1', 'p1', { enabled: true }), 'k1', 'p1', { enabled: true, requestable: true });
const turn = (o = {}, ask = {}) => ({ fromAddr: 'addr-ann', to: 'addr-me', text: 'Kan het?', sealed: true, ts: 500, offeringAsk: { circleId: 'k1', offering: 'Fietsen Maken ', id: 'q1', ...ask }, ...o });

describe('what travels', () => {
  it('a question has three bounded names, an answer an id and a verdict; anything else is no question', () => {
    expect(offeringFieldsOf({ offeringAsk: { circleId: 'k1', offering: ' Fietsen Maken', id: 'q', more: 1 } })).toEqual({ offeringAsk: { circleId: 'k1', offering: 'fietsen maken', id: 'q' } });
    expect(offeringFieldsOf({ offeringAsk: { circleId: 'k1', offering: 'x', id: 'q'.repeat(129) } })).toEqual({});
    expect(offeringFieldsOf({ offeringAsk: { circleId: 'k1', id: 'q' } })).toEqual({});
    expect(offeringFieldsOf({ offeringAnswer: { id: 'q', verdict: 'decline' } })).toEqual({ offeringAnswer: { id: 'q', verdict: 'decline' } });
    expect(offeringFieldsOf({ offeringAnswer: { id: 'q', verdict: 'maybe' } })).toEqual({});
    expect(offeringFieldsOnWire({ offeringAnswer: { id: 'q', verdict: 'accept', offering: 'fietsen maken' } })).toEqual({ offeringAnswer: { id: 'q', verdict: 'accept' } });
  });
});

describe('where a question lands', () => {
  it('kept as the member the roster names, never later than now', async () => {
    const { s, asks, refused } = sides({ policy: both });
    expect(await s.arrived(turn({ ts: 9_999_999 }))).toEqual({ offeringAsk: { circleId: 'k1', offering: 'fietsen maken', id: 'q1' } });
    expect(asks.keep).toHaveBeenCalledWith({ from: 'pk-ann', circleId: 'k1', offering: 'fietsen maken', askId: 'q1', text: 'Kan het?', ts: 1000, persona: 'default' });
    expect(refused).not.toHaveBeenCalled();
  });

  it.each([
    ['a circle I am not in', turn({}, { circleId: 'k2' }), {}, 'ask-other-circle', 'ask-elsewhere'],
    ['another address of mine', turn({ to: 'addr-profile' }), {}, 'ask-other-address', 'ask-elsewhere'],
    ['someone not in that circle', turn({ fromAddr: 'addr-zed' }), {}, 'not-a-member', 'ask-elsewhere'],
    ['something I need, not offer', turn({}, { offering: 'oppas' }), {}, 'offering-unknown', 'ask-unknown'],
    ['a policy with nothing set', turn(), { policy: null }, 'offering-not-shown', 'ask-off'],
    ['one that came unsealed', turn({ sealed: false }), {}, 'ask-unsealed', 'ask-unsealed'],
    ['something shown as a category only', turn(), { policy: setDisclosure(both, 'k1', 'p1', { rung: 'category' }) }, 'offering-unknown', 'ask-unknown'],
    ['a list that is full', turn(), { keep: { kept: false, reason: 'full' } }, 'ask-not-kept', 'ask-not-kept'],
  ])('%s: the words stay, with a remark and one logged code', async (_n, m, o, reason, held) => {
    const { s, refused } = sides({ policy: both, ...o });
    expect(await s.arrived(m)).toEqual({ held });
    expect(refused.mock.calls).toEqual([[reason]]);
    expect(REFUSAL_CODES).toContain(reason);
  });

  it('a member\'s question is known before the door counts it, whether or not the list would take it', async () => {
    const { s, asks, refused } = sides({ policy: both });
    expect(await s.isMemberQuestion(turn())).toBe(true);
    expect(await s.isMemberQuestion(turn({ sealed: false })), 'unsealed: still a member\'s question').toBe(true);
    expect(await s.isMemberQuestion(turn({}, { offering: 'iets anders' })), 'an offering I do not have').toBe(true);
    expect(await s.isMemberQuestion(turn({ fromAddr: 'addr-zed' })), 'someone not in that circle').toBe(false);
    expect(await s.isMemberQuestion(turn({}, { circleId: 'k2' })), 'a circle I am not in').toBe(false);
    expect(await s.isMemberQuestion({ fromAddr: 'addr-ann', to: 'addr-me', text: 'hoi', sealed: true })).toBe(false);
    expect(asks.keep).not.toHaveBeenCalled();
    expect(refused).not.toHaveBeenCalled();
  });

  it('a member\'s question the door could not let on is told to its sender as not delivered, naming no offering state', async () => {
    const { s } = sides({ policy: both, undeliveredWords: (x) => `niet bezorgd: ${x}` });
    const sent = []; const turns = [];
    // a notice, never a stored turn: a stored turn would count them as written to, and let on all they send after it
    s.sendWith((t) => { turns.push(t); return { sent: Promise.resolve({ delivered: true }) }; }, async (t) => { sent.push(t); return { delivered: true }; });
    expect(await s.undelivered(turn())).toBe(true);
    expect(turns, 'not through sendTurn').toEqual([]);
    expect(sent).toEqual([{ peerAddr: 'addr-ann', threadId: 'pk-ann', inCircle: 'k1', text: 'niet bezorgd: fietsen maken', offeringAnswer: { id: 'q1', verdict: 'undelivered', offering: 'fietsen maken' } }]);
    expect(await s.undelivered(turn({ fromAddr: 'addr-zed' })), 'no member there: nobody to tell').toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('a notice that did not go (unsealed, blocked, failed) does not use up the tell', async () => {
    const { s } = sides({ policy: both, undeliveredWords: (x) => `niet bezorgd: ${x}` });
    const answers = [{ refused: 'unsealed' }, { delivered: true }, { delivered: true }];
    const notice = vi.fn(async () => answers.shift());
    s.sendWith(() => ({ sent: Promise.resolve({}) }), notice);
    expect(await s.undelivered(turn())).toBe(false);
    expect(await s.undelivered(turn()), 'tried again: it was not told').toBe(true);
    expect(await s.undelivered(turn()), 'told now: once').toBe(false);
    expect(notice).toHaveBeenCalledTimes(2);
  });

  it('a question the list already holds from that member is not told undelivered (a repeat, as after a restart)', async () => {
    const { s, asks } = sides({ policy: both, undeliveredWords: (x) => `niet bezorgd: ${x}` });
    asks.list = vi.fn(async () => [{ from: 'pk-ann', circleId: 'k1', askId: 'q1', state: 'open' }]);
    const notice = vi.fn(async () => ({ delivered: true }));
    s.sendWith(() => ({ sent: Promise.resolve({}) }), notice);
    expect(await s.undelivered(turn())).toBe(false);
    expect(notice).not.toHaveBeenCalled();
    expect(await s.undelivered(turn({}, { id: 'q2' })), 'another question of theirs is told').toBe(true);
  });

  it('the asker takes a not-delivered answer for the question it closes, with its own line', async () => {
    const { s, asks } = sides();
    asks.takeAnswer.mockResolvedValue({ offering: 'fietsen maken' });
    expect(await s.arrived({ fromAddr: 'addr-ann', to: 'addr-me', text: 'x', sealed: true, offeringAnswer: { id: 'q1', verdict: 'undelivered' } }))
      .toEqual({ offeringAnswer: { id: 'q1', verdict: 'undelivered', offering: 'fietsen maken' } });
    expect(asks.takeAnswer).toHaveBeenCalledWith({ askId: 'q1', fromAddr: 'addr-ann', verdict: 'undelivered', text: 'x' });
    expect(offeringTurnLine({ offeringAnswer: { id: 'q1', verdict: 'undelivered', offering: 'fietsen maken' } })).toEqual({ key: 'circle.contacts.questions.turn.undelivered', params: { offering: 'fietsen maken' } });
    for (const tree of [en, nl]) expect(at(tree, 'circle.contacts.questions.turn.undelivered')?.text).toMatch(/\{\{offering\}\}/);
  });

  it('an answer that came unsealed closes nothing', async () => {
    const { s, asks, refused } = sides();
    expect(await s.arrived({ fromAddr: 'addr-ann', to: 'addr-me', text: 'ja', offeringAnswer: { id: 'q1', verdict: 'accept' } })).toEqual({});
    expect(asks.takeAnswer).not.toHaveBeenCalled();
    expect(refused.mock.calls).toEqual([['answer-unsealed']]);
    expect(REFUSAL_CODES).toContain('answer-unsealed');
  });

  it('an answer to nothing I asked is a plain message', async () => {
    const { s, refused } = sides();
    expect(await s.arrived({ fromAddr: 'addr-ann', to: 'addr-me', text: 'ja', sealed: true, offeringAnswer: { id: 'nope', verdict: 'accept' } })).toEqual({});
    expect(refused.mock.calls).toEqual([['answer-not-asked']]);
  });
});

describe('what leaves', () => {
  const sent = (r = {}) => vi.fn(() => ({ messageId: 'm1', sent: Promise.resolve(r) }));
  it('a question goes to the member\'s address in that circle, noted once it left; not to myself, not without words', async () => {
    const { s, asks } = sides();
    expect(await s.ask({ circleId: 'k1', who: 'pk-ann', offering: 'Fietsen maken', text: 'Kan het?' })).toEqual({ ok: false, reason: 'not-composed' });
    const send = sent(); s.sendWith(send);
    expect(await s.ask({ circleId: 'k1', who: 'pk-ann', offering: 'Fietsen maken', text: 'Kan het?' })).toEqual({ ok: true, id: 'q1', messageId: 'm1' });
    expect(send).toHaveBeenCalledWith({ peerAddr: 'addr-ann', threadId: 'pk-ann', text: 'Kan het?', inCircle: 'k1', offeringAsk: { circleId: 'k1', offering: 'fietsen maken', id: 'q1' } });
    expect(send.mock.invocationCallOrder[0]).toBeLessThan(asks.noteSent.mock.invocationCallOrder[0]);
    expect(await s.ask({ circleId: 'k1', who: 'pk-zed', offering: 'x', text: 'y' })).toEqual({ ok: false, reason: 'not-a-member' });
    expect(await s.ask({ circleId: 'k1', who: 'pk-ann', offering: 'x', text: '  ' })).toEqual({ ok: false, reason: 'no-text' });
    const me = sides({ member: { webid: 'pk-me', circleAddress: 'addr-me' } }); me.s.sendWith(send);
    expect(await me.s.ask({ circleId: 'k1', who: 'pk-me', offering: 'x', text: 'y' })).toEqual({ ok: false, reason: 'not-a-member' });
  });

  it('no seal for that member: not sent and not noted, so an earlier open question keeps its id', async () => {
    const { s, asks } = sides({ canSeal: async () => false }); const send = sent(); s.sendWith(send);
    expect(await s.ask({ circleId: 'k1', who: 'pk-ann', offering: 'Fietsen maken', text: 'Kan het?' })).toEqual({ ok: false, reason: 'unsealed' });
    expect(asks.noteSent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each(['unsealed', 'blocked'])('a send refused as %s after the check: not noted, so the open question keeps its place', async (reason) => {
    const { s, asks } = sides(); s.sendWith(sent({ refused: reason }));
    expect(await s.ask({ circleId: 'k1', who: 'pk-ann', offering: 'Fietsen maken', text: 'Kan het?' })).toEqual({ ok: false, reason });
    expect(asks.noteSent).not.toHaveBeenCalled();
  });

  it('a self this device does not hold asks nothing: no answer could be taken here', async () => {
    const { s } = sides({ ready: false }); const send = sent(); s.sendWith(send);
    expect(await s.ask({ circleId: 'k1', who: 'pk-ann', offering: 'Fietsen maken', text: 'Kan het?' })).toEqual({ ok: false, reason: 'ask-not-kept' });
    expect(send).not.toHaveBeenCalled();
  });

  it('declining says so only when the person chose to say it', async () => {
    const { s } = sides(); const send = sent(); s.sendWith(send);
    const row = { from: 'pk-ann', circleId: 'k1', offering: 'fietsen maken', askId: 'q7', state: 'declined' };
    expect(await s.tell(row)).toBe(null);
    expect(await s.tell(row, { verdict: 'decline' })).toBe(null);
    expect(send).not.toHaveBeenCalled();
    expect(await s.tell(row, { verdict: 'decline-told' })).toBe(true);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ peerAddr: 'addr-ann', inCircle: 'k1', text: 'nee: fietsen maken', offeringAnswer: { id: 'q7', verdict: 'decline', offering: 'fietsen maken' } }));
  });

  it('accept sends the shell\'s words, an answer the person\'s; an asker who left is not told', async () => {
    const { s } = sides(); const send = sent(); s.sendWith(send);
    const row = { from: 'pk-ann', circleId: 'k1', offering: 'fietsen maken', askId: 'q7' };
    expect(await s.tell({ ...row, state: 'accepted' })).toBe(true);
    expect(await s.tell({ ...row, state: 'answered', answer: 'Zaterdag' })).toBe(true);
    expect(send.mock.calls.map(([a]) => [a.peerAddr, a.inCircle, a.text, a.offeringAnswer.verdict])).toEqual([['addr-ann', 'k1', 'ja: fietsen maken', 'accept'], ['addr-ann', 'k1', 'Zaterdag', 'answer']]);
    expect(await s.tell({ ...row, from: 'pk-gone', state: 'accepted' })).toBe(false);
    s.sendWith(sent({ refused: 'blocked' }));
    expect(await s.tell({ ...row, state: 'accepted' })).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('what the person reads', () => {
  it('every remark and every line above a turn has words in both languages', () => {
    const ask = { circleId: 'k1', offering: 'x', id: 'q' };
    const keys = [...HELD_NOTES.map(heldNoteKey), 'circle.contacts.held.dismiss', 'circle.contacts.questions.accept_words', 'circle.contacts.questions.decline_words', 'circle.contacts.questions.decline', 'circle.contacts.questions.decline-told', 'circle.contacts.questions.not_told',
      offeringTurnLine({ origin: 'user', offeringAsk: ask }).key, offeringTurnLine({ origin: 'bot', offeringAsk: ask }).key,
      ...['accept', 'answer', 'decline'].map((verdict) => offeringTurnLine({ offeringAnswer: { id: 'q', verdict, offering: 'x' } }).key)];
    for (const k of keys) for (const tree of [en, nl]) expect(typeof at(tree, k)?.text, k).toBe('string');
    expect(offeringTurnLine({ origin: 'bot', text: 'hoi' })).toBe(null);
    expect(offeringTurnLine({ offeringAnswer: { id: 'q', verdict: 'accept' } })).toBe(null);
  });

  it('a remark on a question can be put away and stays away; one about what was lost cannot', async () => {
    const store = createContactDmStore();
    await store.addItems([{ type: 'chat-message', text: 'a', source: { nonce: 'm1', held: 'ask-off', contactId: 'pk-ann' } }, { type: 'chat-message', text: 'b', source: { nonce: 'm2', held: 'cut' } }]);
    expect(await store.dropHeld('m1', heldNoteDismissable)).toBe(true);
    expect(await store.dropHeld('m2', heldNoteDismissable)).toBe(false);
    const rows = await store.listOpen();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.source.nonce === 'm1')).toMatchObject({ text: 'a', source: { contactId: 'pk-ann' } });
    expect(rows.map((r) => r.source.held ?? null).sort()).toEqual(['cut', null].sort());
  });
});
