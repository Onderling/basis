/**
 * QUESTIONS ABOUT WHAT YOU OFFER, in Contacten under the requests: shown only when there is one; each row says who
 * asked (their name in that circle), about which offering, the question, and has the acts its state allows. "Answer"
 * opens a field in the row. The rows come from the shared projection (`offeringAskRows`).
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderContactsRoster } from '../../web/v2/contactsRoster.js';
import { offeringAskRows } from '../../src/v2/offeringAskList.js';

const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);
const ask = (o = {}) => ({ id: 'q1', from: 'pk-ann', circleId: 'c1', offering: 'Fietsen maken', text: 'Kun je mijn band plakken?', state: 'open', ...o });
const rowsOf = (asks) => offeringAskRows(asks, { nameOf: () => 'Ann', circleNameOf: () => 'Straat' });
const paint = (asks, onQuestion = vi.fn()) => renderContactsRoster(document.createElement('div'), { contacts: [], t, questions: rowsOf(asks), onQuestion });

describe('the questions section', () => {
  it('is absent when there is no question', () => {
    expect(paint([]).querySelector('.cc-questions')).toBeNull();
  });

  it('a row says who asked and where, about what, and the question; an open one has four acts', () => {
    const el = paint([ask()]);
    expect(el.querySelector('.cc-questions .cc-requests__title').textContent).toBe('circle.contacts.questions.title');
    const row = el.querySelector('[data-question="q1"]');
    expect(row.querySelector('.cc-requests__name').textContent).toBe('circle.contacts.questions.from:{"name":"Ann","circle":"Straat"}');
    expect(row.querySelector('.cc-questions__about').textContent).toBe('circle.contacts.questions.about:{"offering":"Fietsen maken"}');
    expect(row.querySelector('.cc-requests__line').textContent).toBe('Kun je mijn band plakken?');
    expect([...row.querySelectorAll('button')].map((b) => b.dataset.act)).toEqual(['accept', 'answer', 'decline-told', 'decline']);
    expect([...row.querySelectorAll('button')].every((b) => b.classList.contains('cc-btn'))).toBe(true);
  });

  it('accept and decline call back at once; answer opens a field and calls back with the words', () => {
    const onQuestion = vi.fn();
    const row = paint([ask()], onQuestion).querySelector('[data-question="q1"]');
    row.querySelector('[data-act="accept"]').click();
    row.querySelector('[data-act="decline"]').click();
    expect(onQuestion.mock.calls).toEqual([['q1', 'accept', ''], ['q1', 'decline', '']]);
    row.querySelector('[data-act="answer"]').click();
    row.querySelector('[data-act="answer"]').click();   // a second press opens no second field
    expect(row.querySelectorAll('.cc-questions__input')).toHaveLength(1);
    row.querySelector('.cc-questions__done').click();   // no words: nothing is said
    expect(onQuestion).toHaveBeenCalledTimes(2);
    row.querySelector('.cc-questions__input').value = '  Ja, zaterdag.  ';
    row.querySelector('.cc-questions__done').click();
    expect(onQuestion).toHaveBeenLastCalledWith('q1', 'answer', 'Ja, zaterdag.');
  });

  it('an answered question shows its state and the answer, and has no acts; an accepted one can still be answered', () => {
    const el = paint([ask({ id: 'a', state: 'answered', answer: 'Ja' }), ask({ id: 'b', state: 'accepted' })]);
    const a = el.querySelector('[data-question="a"]');
    expect(a.querySelector('.cc-questions__state').textContent).toBe('circle.contacts.questions.state.answered');
    expect(a.querySelector('.cc-questions__answer').textContent).toBe('circle.contacts.questions.your_answer:{"answer":"Ja"}');
    expect(a.querySelectorAll('button')).toHaveLength(0);
    expect([...el.querySelectorAll('[data-question="b"] button')].map((x) => x.dataset.act)).toEqual(['answer']);
  });

  it('the text of a question is painted as text, never as markup', () => {
    const el = paint([ask({ text: '<img src=x onerror=1>' })]);
    expect(el.querySelector('[data-question="q1"] img')).toBeNull();
  });
});
