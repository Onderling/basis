/**
 * The web circle view paints one Items tab, marked open while one of its kinds' views is open, with the row of kinds
 * under it when the circle has two or more; a kind's tap goes to the host's onTab, which opens the view through the
 * shared openTabView.
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { renderCircleView } from '../../web/v2/circleView.js';
import { buildCircleTabs } from '../../src/v2/circleTabs.js';

const t = (k) => k;
const both = { features: { chat: true, noticeboard: true, tasks: true, lists: true, memberDirectory: true } };
const tasksOnly = { features: { chat: true, noticeboard: true, tasks: true, lists: false, memberDirectory: true } };
const paint = (policy, activeTab, onTab = () => {}) => renderCircleView(document.createElement('div'), {
  circle: { id: 'c1', name: 'Huis' }, t, activeTab, tabs: buildCircleTabs(policy, t), onTab, tasks: [], members: [],
});

describe('the Items tab on web', () => {
  it('paints Chat · Noticeboard · Items · Members, Items open while the lists view is, and its kinds named on it', () => {
    const el = paint(both, 'lists');
    const tabs = [...el.querySelectorAll('.circle-view__tab')];
    expect(tabs.map((b) => b.dataset.tab)).toEqual(['conversation', 'noticeboard', 'items', 'members']);
    const items = tabs.find((b) => b.dataset.tab === 'items');
    expect(items.classList.contains('is-active')).toBe(true);
    expect(items.dataset.kinds).toBe('tasks lists');
    expect(el.querySelector('.circle-view__list').dataset.activeTab).toBe('lists');
  });

  it('shows the row of kinds with two kinds, the open one marked, and a kind\'s tap reaches onTab', () => {
    const taps = [];
    const el = paint(both, 'tasks', (id) => taps.push(id));
    const kinds = [...el.querySelectorAll('.circle-view__kind')];
    expect(kinds.map((b) => b.dataset.tab)).toEqual(['tasks', 'lists']);
    expect(kinds[0].classList.contains('is-active')).toBe(true);
    kinds[1].click();
    expect(taps).toEqual(['lists']);
  });

  it('paints no row of kinds with one kind, nor outside Items', () => {
    expect(paint(tasksOnly, 'tasks').querySelectorAll('.circle-view__kind')).toHaveLength(0);
    expect(paint(both, 'members').querySelectorAll('.circle-view__kind')).toHaveLength(0);
  });
});
