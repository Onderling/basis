/**
 * The Contacts section's "questions about what you offer": the rows both shells paint, from `listOfferingAsks`. Who
 * asked is named as this device knows them in that circle; a question from someone THIS device blocks is left out;
 * the buttons a row has follow its state. An answer goes through the one op.
 */
import { describe, it, expect, vi } from 'vitest';
import { offeringAskRows, loadOfferingAskRows, answerOfferingAsk } from '../../src/v2/offeringAskList.js';

const ask = (o = {}) => ({ id: 'offering-ask:default:c1:pk-ann:q1', from: 'pk-ann', circleId: 'c1', offering: 'Fietsen maken', text: 'Kun je mijn band plakken?', state: 'open', askedAt: 5, ...o });
const names = { nameOf: (c, who) => ({ 'pk-ann': 'Ann' }[who] ?? null), circleNameOf: (c) => ({ c1: 'Straat' }[c] ?? null) };

describe('offeringAskRows', () => {
  it('names who asked and the circle, and says what the person can still do', () => {
    const [row] = offeringAskRows([ask()], names);
    expect(row).toEqual({
      id: 'offering-ask:default:c1:pk-ann:q1', from: 'pk-ann', name: 'Ann', circle: 'Straat', offering: 'Fietsen maken', text: 'Kun je mijn band plakken?',
      label: 'circle.contacts.questions.from', state: 'open', stateLabel: null, answer: null, acts: ['accept', 'answer', 'decline-told', 'decline'],
    });
  });

  it('someone this device has no name for is "someone in <circle>", never their key', () => {
    const [row] = offeringAskRows([ask({ from: 'pk-zed' })], names);
    expect(row).toMatchObject({ name: null, label: 'circle.contacts.questions.from_unnamed' });
    expect(JSON.stringify({ name: row.name, label: row.label })).not.toContain('pk-zed');
  });

  it('a circle this device has no name for: the line does without it', () => {
    expect(offeringAskRows([ask({ circleId: 'c9' })], names)[0]).toMatchObject({ circle: null, label: 'circle.contacts.questions.from_name' });
    expect(offeringAskRows([ask({ circleId: 'c9', from: 'pk-zed' })], names)[0]).toMatchObject({ label: 'circle.contacts.questions.from_unknown' });
  });

  it('a circle this device has no name for: the line does without it', () => {
    expect(offeringAskRows([ask({ circleId: 'c9' })], names)[0]).toMatchObject({ circle: null, label: 'circle.contacts.questions.from_name' });
    expect(offeringAskRows([ask({ circleId: 'c9', from: 'pk-zed' })], names)[0]).toMatchObject({ label: 'circle.contacts.questions.from_unknown' });
  });

  it('the buttons follow the state: an accepted question can still be answered, a closed one has none', () => {
    const rows = offeringAskRows([ask({ id: 'a', state: 'accepted' }), ask({ id: 'b', state: 'answered', answer: 'Ja' }), ask({ id: 'c', state: 'declined' })], names);
    expect(rows.map((r) => [r.id, r.acts, r.stateLabel, r.answer])).toEqual([
      ['a', ['answer'], 'circle.contacts.questions.state.accepted', null],
      ['b', [], 'circle.contacts.questions.state.answered', 'Ja'],
      ['c', [], 'circle.contacts.questions.state.declined', null],
    ]);
  });

  it('a question from someone this device blocks is not shown', () => {
    expect(offeringAskRows([ask(), ask({ id: 'x', from: 'pk-bob' })], { ...names, blocked: ['pk-ann'] }).map((r) => r.from)).toEqual(['pk-bob']);
  });

  it('nothing, or rows that are not questions, give no rows', () => {
    expect(offeringAskRows(null)).toEqual([]);
    expect(offeringAskRows([null, { id: 'x' }, ask()], names)).toHaveLength(1);
  });
});

describe('loading and answering through the waist', () => {
  it('reads the questions and this device\'s block list; either failing leaves what the other gave', async () => {
    const callSkill = vi.fn(async (app, op) => (op === 'listOfferingAsks' ? { asks: [ask(), ask({ id: 'x', from: 'pk-bob' })] } : op === 'muted' ? { peers: ['pk-bob'] } : null));
    expect((await loadOfferingAskRows({ callSkill, ...names })).map((r) => r.from)).toEqual(['pk-ann']);
    expect(callSkill).toHaveBeenCalledWith('pinboard', 'listOfferingAsks', {});
    const broken = async (app, op) => { if (op === 'muted') throw new Error('x'); return { asks: [ask()] }; };
    expect(await loadOfferingAskRows({ callSkill: broken, ...names })).toHaveLength(1);
    expect(await loadOfferingAskRows({ callSkill: async () => { throw new Error('x'); }, ...names })).toEqual([]);
  });

  it('without a name reader, the asker is named as that circle\'s roster on this device names them', async () => {
    const callSkill = vi.fn(async (app, op, a) => (op === 'listOfferingAsks' ? { asks: [ask(), ask({ id: 'x', from: 'pk-zed' })] }
      : op === 'listGroupMembers' && a.groupId === 'c1' ? { members: [{ webid: 'pk-ann', handle: 'Ann van 12' }, { webid: 'pk-zed' }] } : { peers: [] }));
    const rows = await loadOfferingAskRows({ callSkill, circleNameOf: names.circleNameOf });
    expect(rows.map((r) => [r.name, r.label])).toEqual([['Ann van 12', 'circle.contacts.questions.from'], [null, 'circle.contacts.questions.from_unnamed']]);
    expect(callSkill.mock.calls.filter((c) => c[1] === 'listGroupMembers')).toHaveLength(1);   // one roster read per circle
  });

  it('an answer is one call of the op; a refusal comes back with its reason', async () => {
    const callSkill = vi.fn(async (app, op, a) => (a.verdict === 'answer' && !a.text ? { error: 'no-text' } : { ask: { ...ask(), state: 'answered' } }));
    expect(await answerOfferingAsk({ callSkill, id: 'a', verdict: 'answer', text: 'Ja' })).toEqual({ ok: true });
    expect(callSkill).toHaveBeenCalledWith('pinboard', 'decideOfferingAsk', { id: 'a', verdict: 'answer', text: 'Ja' });
    expect(await answerOfferingAsk({ callSkill, id: 'a', verdict: 'answer', text: '' })).toEqual({ ok: false, reason: 'no-text' });
    expect(await answerOfferingAsk({ callSkill, id: 'a', verdict: 'decline', persona: 'p-werk' })).toEqual({ ok: true });
    expect(callSkill).toHaveBeenLastCalledWith('pinboard', 'decideOfferingAsk', { id: 'a', verdict: 'decline', persona: 'p-werk' });
  });

  it('an answer that is kept but could not be sent says so on its row, until a later one is sent', async () => {
    let told = false;
    const callSkill = vi.fn(async (app, op) => (op === 'listOfferingAsks' ? { asks: [ask({ id: 'left' })] } : op === 'decideOfferingAsk' ? { ask: ask({ id: 'left' }), told } : {}));
    const note = async () => (await loadOfferingAskRows({ callSkill, ...names }))[0].noteLabel ?? null;
    expect(await answerOfferingAsk({ callSkill, id: 'left', verdict: 'accept' })).toEqual({ ok: true, told: false });
    expect(await note()).toBe('circle.contacts.questions.not_told');
    told = true;
    expect(await answerOfferingAsk({ callSkill, id: 'left', verdict: 'answer', text: 'Ja' })).toEqual({ ok: true });
    expect(await note()).toBe(null);
  });
});
