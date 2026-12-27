// @vitest-environment happy-dom
/**
 * The Me panel on the web, in the shared window, painted from the shared projection (`mePanelView`): one tab per
 * persona when there are several (the general self first, the shared tabs part), the row for which personas the app
 * shows, ✕ to close.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderPersonaPanel } from '../../web/v2/personaPanel.js';
import { personaPanelModel, mePanelView } from '../../src/v2/personaPanel.js';

const t = (k) => k;
const paint = (model, hooks = {}) => {
  const card = document.createElement('div');
  renderPersonaPanel(card, { view: mePanelView({ model, t }), t, ...hooks });
  return card;
};
describe('renderPersonaPanel', () => {
  it('one persona: no tabs, no row for which personas the app shows', () => {
    const card = paint(personaPanelModel({ held: [{ id: 'default' }] }));
    expect(card.querySelector('.cc-persona-panel__tabs')).toBeNull();
    expect(card.querySelector('.cc-persona-panel__show-as')).toBeNull();
    expect(card.querySelector('.cc-window__sheet.cc-persona-panel')).not.toBeNull();
  });
  it('several: a tab per persona (general first, the picked one marked); a tab, the row and ✕ each report', () => {
    const onTab = vi.fn(); const onRow = vi.fn(); const onClose = vi.fn();
    const card = paint(personaPanelModel({ held: [{ id: 'werk', name: 'Werk' }, { id: 'default' }], selected: 'werk' }), { onTab, onRow, onClose });
    const tabs = [...card.querySelectorAll('.cc-persona-panel__tab')];
    expect(tabs.map((b) => b.textContent)).toEqual(['circle.switcher.you', 'Werk']);
    expect(tabs.map((b) => b.dataset.tab)).toEqual(['default', 'werk']);
    expect(tabs[1].getAttribute('aria-current')).toBe('page');
    tabs[0].click();
    expect(onTab).toHaveBeenCalledWith('default');
    card.querySelector('.cc-persona-panel__show-as').click();
    expect(onRow).toHaveBeenCalledWith('show-as');
    card.querySelector('.cc-window__close').click();
    expect(onClose).toHaveBeenCalled();
  });
});
