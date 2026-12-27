// @vitest-environment happy-dom
/**
 * Which personas the app shows, on the web: the shared window (title = the Me panel row's words, ✕), one row per self
 * with its tick and its own "Edit", "All" as the window's button. The last self on cannot be turned off, but its
 * "Edit" still opens it.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderPersonaSwitcher } from '../../web/v2/personaSwitcher.js';
import { switcherModel } from '../../src/v2/personaSet.js';

const held = [{ id: 'default', name: 'Jij' }, { id: 'p1', name: 'Werk' }];
describe('renderPersonaSwitcher', () => {
  it('paints the shared window: its title, a row per self, "All" in the foot, ✕', () => {
    const layer = document.createElement('div');
    renderPersonaSwitcher(layer, { model: switcherModel({ book: {}, held }), t: (k) => k });
    expect(layer.querySelector('.cc-window__sheet.cc-persona-switcher')).not.toBeNull();
    expect(layer.querySelector('.cc-window__title').textContent).toBe('circle.switcher.title');
    expect(layer.querySelectorAll('.cc-persona-switcher__row')).toHaveLength(2);
    expect(layer.querySelector('.cc-window__foot .cc-persona-switcher__all')).not.toBeNull();
    expect(layer.querySelector('.cc-window__close.cc-persona-switcher__close')).not.toBeNull();
  });

  it('a tick is the op; the last one on is not pressable, its Edit still is', () => {
    const onAct = vi.fn(); const onEdit = vi.fn();
    const layer = document.createElement('div');
    renderPersonaSwitcher(layer, { model: switcherModel({ book: { personaSet: ['p1'] }, held }), t: (k) => k, onAct, onEdit });
    const tick = (id) => layer.querySelector(`.cc-persona-switcher__row[data-self="${id}"] .cc-persona-switcher__tick`);
    expect(tick('p1').disabled).toBe(true);
    layer.querySelector('.cc-persona-switcher__row[data-self="p1"] .cc-persona-switcher__edit').click();
    expect(onEdit).toHaveBeenCalledWith('p1');
    tick('default').click();
    expect(onAct).toHaveBeenCalledWith(expect.objectContaining({ opId: 'screen-set-personas' }));
  });
});
