// @vitest-environment happy-dom
/**
 * The "use for matching" line per driver per circle on the web: three buttons (off · quiet · notify), the value in
 * force pressed, a tap handed to the host with the circle, the driver, the value and the persona. The rows come from
 * the shared view model (`matching`); this checks the paint and the hand-over.
 */
import { describe, it, expect } from 'vitest';
import { renderMij } from '../../web/v2/circleMij.js';

const model = {
  ok: true, defaultId: 'default', general: { properties: [], drivers: [] }, personas: [],
  circles: [{
    circleId: 'c1', name: 'Straat', rows: [], addable: [], canWithdraw: false, charter: null,
    matching: [
      { personaId: 'default', key: 'fiets', kind: 'offering', text: 'Fietsen maken', mode: 'notify', chosen: false },
      { personaId: 'default', key: 'schaken', kind: 'hobby', text: 'Schaken', mode: 'off', chosen: true },
    ],
  }],
};

const mount = (props = {}) => { const c = document.createElement('div'); renderMij(c, { model, t: (k) => k, ...props }); return c; };

describe('the matching line per driver per circle', () => {
  it('one row per driver, the value in force pressed, a default marked as not chosen', () => {
    const c = mount({ onSetMatchMode: () => {} });
    const rows = [...c.querySelectorAll('.cc-mij__matching-row')];
    expect(rows.map((r) => r.dataset.key)).toEqual(['fiets', 'schaken']);
    expect(rows.map((r) => r.querySelector('[aria-pressed="true"]').dataset.mode)).toEqual(['notify', 'off']);
    expect(rows.map((r) => Boolean(r.querySelector('.cc-mij__matching-usual')))).toEqual([true, false]);
    expect(rows[0].querySelectorAll('.cc-mij__matching-mode')).toHaveLength(3);
  });

  it('a tap hands the choice to the host', () => {
    const calls = [];
    const c = mount({ onSetMatchMode: (...a) => calls.push(a) });
    c.querySelector('.cc-mij__matching-row [data-mode="quiet"]').click();
    expect(calls).toEqual([['c1', 'fiets', 'quiet', 'default']]);
  });

  it('without a host that can set it the buttons are shown and cannot be pressed', () => {
    const c = mount();
    expect([...c.querySelectorAll('.cc-mij__matching-mode')].every((b) => b.disabled)).toBe(true);
  });

  it('a circle with no drivers gets no matching block', () => {
    const c = document.createElement('div');
    renderMij(c, { model: { ...model, circles: [{ ...model.circles[0], matching: [] }] }, t: (k) => k });
    expect(c.querySelector('.cc-mij__matching')).toBeNull();
  });

  it('the labels stopped with "not for me" are listed with the way back', () => {
    const calls = [];
    const c = mount({ stoppedLabels: ['bicycle'], onResumeLabel: (l) => calls.push(l) });
    c.querySelector('.cc-mij__stopped [data-label="bicycle"]').click();
    expect(calls).toEqual(['bicycle']);
    expect(mount().querySelector('.cc-mij__stopped')).toBeNull();
  });
});
