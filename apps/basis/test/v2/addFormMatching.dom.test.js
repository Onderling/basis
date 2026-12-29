// @vitest-environment happy-dom
/**
 * The web add forms ask "use for matching" with the kind's usual value pre-pressed (the shared `addFormMatchChoice`);
 * a tap is handed on with the save, untouched nothing is. The label chips stay off until tapped.
 */
import { describe, it, expect } from 'vitest';
import { renderMij } from '../../web/v2/circleMij.js';

const model = (drivers = []) => ({ ok: true, defaultId: 'default', general: { properties: [], drivers }, personas: [], circles: [] });

const openForm = (section, onSaveDriver, drivers) => {
  const c = document.createElement('div');
  renderMij(c, { model: model(drivers), t: (k) => k, onSaveDriver, onRemoveDriver: () => {} });
  c.querySelector(`.cc-mij__add--${section}`)?.click();
  return c.querySelector(`.cc-mij__form--${section}`);
};
const pressed = (form) => form.querySelector('.cc-mij__add-matching [aria-pressed="true"]')?.dataset.mode;

describe('the add form asks "use for matching"', () => {
  it('offering and goal: the three values, notify pre-pressed', () => {
    for (const section of ['offerings', 'goals']) {
      const form = openForm(section, () => {});
      expect([...form.querySelectorAll('.cc-mij__add-matching .cc-mij__matching-mode')].map((b) => b.dataset.mode)).toEqual(['off', 'quiet', 'notify']);
      expect(pressed(form)).toBe('notify');
      expect(form.querySelector('.cc-mij__add-matching .cc-mij__matching-title').textContent).toBe('circle.mij.add_matching_title');
    }
  });

  it('untouched: saved without a choice; the label chips still start off', () => {
    const saved = [];
    const form = openForm('offerings', (s, i) => saved.push(i));
    const [text] = form.querySelectorAll('input');
    text.value = 'Ik repareer fietsen'; text.dispatchEvent(new Event('input'));
    expect([...form.querySelectorAll('.cc-mij__label')].every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
    form.querySelector('.cc-btn--primary').click();
    expect(saved[0]).not.toHaveProperty('matchMode');
  });

  it('a tap is pressed and saved with the driver', () => {
    const saved = [];
    const form = openForm('goals', (s, i) => saved.push([s, i]));
    form.querySelector('.cc-mij__add-matching [data-mode="off"]').click();
    expect(pressed(form)).toBe('off');
    form.querySelector('input').value = 'Leren zeilen';
    form.querySelector('.cc-btn--primary').click();
    expect(saved).toEqual([['goals', expect.objectContaining({ text: 'Leren zeilen', matchMode: 'off' })]]);
  });

  it('a choice not written in some circle is said under the section that saved', () => {
    const c = document.createElement('div');
    renderMij(c, { model: model(), t: (k) => k, onSaveDriver: () => {}, onRemoveDriver: () => {}, matchUnwritten: { section: 'goals', text: 'not saved in Straat' } });
    const notes = [...c.querySelectorAll('.cc-mij__add-matching-unwritten')];
    expect(notes.map((n) => [n.closest('[data-section]')?.dataset.section ?? n.dataset.section, n.textContent])).toEqual([['goals', 'not saved in Straat']]);
  });

  it('interests: quiet pre-pressed while new; not asked once the interests driver holds a tag', () => {
    const saved = [];
    const fresh = openForm('interests', (s, i) => saved.push(i));
    expect(pressed(fresh)).toBe('quiet');
    fresh.querySelector('.cc-mij__add-matching [data-mode="notify"]').click();
    fresh.querySelector('input').value = 'tuin';
    fresh.querySelector('.cc-btn--primary').click();
    expect(saved).toEqual([{ tags: ['tuin'], matchMode: 'notify' }]);
    const held = openForm('interests', () => {}, [{ key: 'interests', kind: 'interest', text: '', tags: ['tuin'] }]);
    expect(held.querySelector('.cc-mij__add-matching')).toBeNull();
  });
});
