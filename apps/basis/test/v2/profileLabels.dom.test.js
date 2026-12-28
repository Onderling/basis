// @vitest-environment happy-dom
/**
 * The label chips in the web's offering form: they appear as the person types, each OFF until tapped, and what is
 * switched on is what the form saves, with the category. The deciding is `labelChips` (shared with the phone); this checks the
 * form paints it and hands it on.
 */
import { describe, it, expect } from 'vitest';
import { renderMij } from '../../web/v2/circleMij.js';

const model = { ok: true, defaultId: 'default', general: { properties: [], drivers: [] }, personas: [], circles: [] };

const openOfferingForm = (onSaveDriver) => {
  const c = document.createElement('div');
  renderMij(c, { model, t: (k) => k, onSaveDriver, onRemoveDriver: () => {} });
  c.querySelector('.cc-mij__add--offerings').click();
  const form = c.querySelector('.cc-mij__form--offerings');
  const [text] = form.querySelectorAll('input');
  const type = (value) => { text.value = value; text.dispatchEvent(new Event('input')); };
  return { form, type, save: () => form.querySelector('.cc-btn--primary').click() };
};

describe('the offering form proposes labels as chips', () => {
  it('shows no chips before anything is typed, then one per proposed label', () => {
    const { form, type } = openOfferingForm(() => {});
    expect(form.querySelectorAll('.cc-mij__label')).toHaveLength(0);
    type('Ik repareer fietsen');
    expect([...form.querySelectorAll('.cc-mij__label')].map((b) => b.textContent)).toEqual(['repareer', 'bicycle']);
    expect(form.querySelector('.cc-mij__labels-title').textContent).toBe('circle.labels.title');
  });

  it('saves only the labels tapped on, and the category; an untouched chip is left out', () => {
    const saved = [];
    const { form, type, save } = openOfferingForm((section, input) => saved.push([section, input]));
    type('Ik repareer fietsen');
    expect(form.querySelector('.cc-mij__label').getAttribute('aria-pressed')).toBe('false');
    form.querySelectorAll('.cc-mij__label')[1].click();   // "bicycle" on
    expect(form.querySelectorAll('.cc-mij__label')[1].getAttribute('aria-pressed')).toBe('true');
    save();
    expect(saved).toEqual([['offerings', { text: 'Ik repareer fietsen', tags: '', labels: ['bicycle'], categoryId: 'vervoer' }]]);
  });

  it('says what it costs while no label is on', () => {
    const { form, type } = openOfferingForm(() => {});
    type('ik help graag');
    expect(form.querySelector('.cc-mij__labels-cost').textContent).toBe('circle.labels.none_cost');
  });
});
