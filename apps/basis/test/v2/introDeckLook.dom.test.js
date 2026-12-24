// @vitest-environment happy-dom
/**
 * The introduction's look card on web: the three looks with the chosen one lit, the evening switch, light or dark;
 * each pick goes to the host and the card repaints with it lit. The other cards hold no choice.
 */
import { describe, it, expect } from 'vitest';
import { renderIntroDeck } from '../../web/v2/introDeck.js';
import { lookChoiceModel } from '../../src/v2/looks.js';

const t = (k) => k;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('the look card (web)', () => {
  it('second card; a pick of look, evening and light or dark reaches the host and is shown lit', async () => {
    const state = { look: 'neutral', evening: true, themePref: 'system' };
    const picks = [];
    const look = {
      model: () => lookChoiceModel(state),
      onLook: (id) => { picks.push(['look', id]); state.look = id; },
      onEvening: (on) => { picks.push(['evening', on]); state.evening = on; },
      onMode: (id) => { picks.push(['mode', id]); state.themePref = id; },
    };
    const el = renderIntroDeck({ container: document.createElement('div'), t, look });
    expect(el.dataset.card).toBe('welcome');
    expect(el.querySelector('.circle-intro__choice')).toBeNull();
    el.querySelector('.circle-intro__next').click();
    expect(el.dataset.card).toBe('look');
    const lit = () => [...el.querySelectorAll('.circle-intro__looks [aria-pressed="true"]')].map((b) => b.dataset.choice);
    expect(lit()).toEqual(['neutral']);
    el.querySelector('.circle-intro__looks [data-choice="warm"]').click();
    await flush();
    expect(lit()).toEqual(['warm']);
    const box = el.querySelector('.circle-intro__evening input');
    expect(box.checked).toBe(true);
    box.checked = false; box.dispatchEvent(new Event('change'));
    await flush();
    expect(el.querySelector('.circle-intro__evening input').checked).toBe(false);
    el.querySelector('.circle-intro__modes [data-choice="dark"]').click();
    await flush();
    expect(el.querySelector('.circle-intro__modes [aria-pressed="true"]').dataset.choice).toBe('dark');
    expect(picks).toEqual([['look', 'warm'], ['evening', false], ['mode', 'dark']]);
    el.querySelector('.circle-intro__next').click();
    expect(el.dataset.card).toBe('circles');
  });

  it('without a host for the choice the card still reads and turns', () => {
    const el = renderIntroDeck({ container: document.createElement('div'), t });
    el.querySelector('.circle-intro__next').click();
    expect(el.dataset.card).toBe('look');
    expect(el.querySelector('.circle-intro__choice')).toBeNull();
  });
});
