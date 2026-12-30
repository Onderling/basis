/**
 * NKN FOR THIS PERSON, in the web thread (decision 2026-12-03, "NKN per persona"): the question on opening a contact whose
 * card names NKN only while NKN is off for them, the switch in the ⋯ menu, and a period that ran out said as ended.
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { renderContactThread } from '../../web/v2/contactThread.js';

const t = (k) => k;
const base = { t, name: 'Anna', messages: [], hidden: false, onToggleHidden: () => {} };

describe('NKN for this person, in the thread', () => {
  it('asks with an hour, a day or a week, links always to the connection points, and can be put off', () => {
    const picks = []; let points = 0; let closed = 0;
    const el = renderContactThread(document.createElement('div'), {
      ...base, nkn: { choice: 'off', on: false, ended: false, nknOnly: true, ask: true },
      onSetNkn: (c) => picks.push(c), onOpenPoints: () => { points += 1; }, onCloseNknAsk: () => { closed += 1; },
    });
    const ask = el.querySelector('.cc-cthread__nkn-ask');
    expect(ask?.textContent).toContain('circle.nkn.ask');
    expect([...ask.querySelectorAll('[data-nkn]')].map((b) => b.dataset.nkn)).toEqual(['hour', 'day', 'week']);
    ask.querySelector('[data-nkn="day"]').click();
    expect(picks).toEqual(['day']);
    [...ask.querySelectorAll('button')].find((b) => b.textContent === 'circle.nkn.ask_always').click();
    [...ask.querySelectorAll('button')].find((b) => b.textContent === 'circle.nkn.ask_not_now').click();
    expect({ points, closed }).toEqual({ points: 1, closed: 1 });
  });

  it('the switch in the menu shows the period and sets another', () => {
    const picks = [];
    const el = renderContactThread(document.createElement('div'), { ...base, nkn: { choice: 'week', on: true, ended: false, nknOnly: false, ask: false }, onSetNkn: (c) => picks.push(c) });
    const pick = el.querySelector('.cc-cthread__nkn-pick');
    expect(pick.value).toBe('week');
    expect(el.querySelector('.cc-cthread__nkn-ask')).toBeNull();
    pick.value = 'off';
    pick.dispatchEvent(new Event('change'));
    expect(picks).toEqual(['off']);
  });

  it('a period that ran out is said; closed, the question waits for the next open; nothing to switch, nothing shown', () => {
    const ended = renderContactThread(document.createElement('div'), { ...base, nkn: { choice: 'off', on: false, ended: true, nknOnly: false, ask: false }, onSetNkn: () => {} });
    expect(ended.textContent).toContain('circle.nkn.contact_ended');
    const closed = renderContactThread(document.createElement('div'), { ...base, nkn: { choice: 'off', ask: true, nknOnly: true }, nknAskClosed: true, onSetNkn: () => {} });
    expect(closed.querySelector('.cc-cthread__nkn-ask')).toBeNull();
    const none = renderContactThread(document.createElement('div'), { ...base, nkn: null, onSetNkn: () => {} });
    expect(none.querySelector('.cc-cthread__nkn-pick')).toBeNull();
  });
});
