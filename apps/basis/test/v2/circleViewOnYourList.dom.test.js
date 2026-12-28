// @vitest-environment happy-dom
/**
 * The web's "On your list" block (the phone's, alike): what the person claimed in this circle, read back from their own
 * personal list through the read the view is handed. Painted once the read answers; nothing when it is empty or fails.
 */
import { describe, it, expect } from 'vitest';
import { renderCircleView } from '../../web/v2/circleView.js';

const t = (key) => key;
const circle = { id: 'c-buurt', name: 'Buurt' };
const mount = () => { const el = document.createElement('div'); document.body.appendChild(el); return el; };
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the web circle view's On your list block", () => {
  it('paints the entries the read answers, under its title', async () => {
    const el = mount();
    renderCircleView(el, { circle, rows: [], t, onYourList: async () => [{ id: 'e1', text: 'heg knippen' }] });
    await settle();
    const block = el.querySelector('[data-testid="circle-detail-on-your-list"]');
    expect(block?.hidden).toBe(false);
    expect(block.textContent).toContain('circle.on_your_list');
    expect(block.textContent).toContain('heg knippen');
  });

  it('shows nothing when the read is empty or fails, and has no block without a read', async () => {
    for (const read of [async () => [], async () => { throw new Error('no'); }]) {
      const el = mount();
      renderCircleView(el, { circle, rows: [], t, onYourList: read });
      await settle();
      expect(el.querySelector('[data-testid="circle-detail-on-your-list"]')?.hidden).toBe(true);
    }
    const el = mount();
    renderCircleView(el, { circle, rows: [], t });
    expect(el.querySelector('[data-testid="circle-detail-on-your-list"]')).toBeNull();
  });
});
