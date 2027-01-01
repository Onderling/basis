// @vitest-environment happy-dom
// A circle's settings page carries the person's own part: "Tasks → My things", read from their override for the circle
// and saved at once through its row (never through the circle's save). Without the row the claim mirror and the
// circle's "On your list" could not be reached: the member-override screen's ⋯ row is hidden.
import { describe, it, expect } from 'vitest';
import { renderCircleSettings } from '../../web/v2/circleSettings.js';
import { DEFAULT_CIRCLE_POLICY } from '../../src/v2/circlePolicy.js';

const t = (k) => k;
const mount = () => { const el = document.createElement('div'); document.body.appendChild(el); return el; };

describe("a circle's settings: the person's own part", () => {
  it('shows "Tasks → My things" under the own heading, in view (not folded), from the override', () => {
    const el = mount();
    renderCircleSettings(el, { policy: DEFAULT_CIRCLE_POLICY, t, ownOverride: { flowThrough: { tasksToPersonal: true } }, onSetOwn: () => {} });
    const sec = el.querySelector('[data-section="own"]');
    expect(sec, 'the own section is painted').not.toBeNull();
    expect(sec.closest('details'), 'not folded under Advanced').toBeNull();
    expect(sec.querySelector('.circle-settings__section-title').textContent).toBe('circle.override.title');
    const box = sec.querySelector('input[data-own="tasksToPersonal"]');
    expect(box.checked).toBe(true);
    expect(sec.textContent).toContain('circle.override.tasksToPersonal');
    expect(sec.textContent).toContain('circle.settings.own_tasks_hint');
  });

  it("switching it saves the person's own choice at once, not the circle's", () => {
    const el = mount();
    const saved = [];
    const changed = [];
    renderCircleSettings(el, { policy: DEFAULT_CIRCLE_POLICY, t, ownOverride: null, onSetOwn: (k, on) => saved.push([k, on]), onChange: (p) => changed.push(p) });
    const box = el.querySelector('input[data-own="tasksToPersonal"]');
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(saved).toEqual([['tasksToPersonal', true]]);
    expect(changed).toEqual([]);
  });

  it('the capabilities are folded per app, closed, only for the apps the circle has on; a privacy floor stays in view', () => {
    const app = (name, atoms) => ({ manifest: { app: name, itemTypes: ['item'], nouns: { item: { atoms } }, operations: atoms.map((v) => ({ id: `${v}${name}`, verb: v, appliesTo: { type: 'item' } })) } });
    const sources = [app('tasks', ['add', 'complete']), app('lists', ['add']), app('calendar', ['remove'])];
    const policy = { ...DEFAULT_CIRCLE_POLICY, apps: [], features: { ...DEFAULT_CIRCLE_POLICY.features, lists: true }, capabilities: { 'tasks add item': { privacyFloor: true }, 'tasks complete item': { freedom: 'optional' }, 'lists add item': { freedom: 'optional' }, 'calendar remove item': { freedom: 'optional' } } };   // the default is required: no row
    const tv = (k, o) => (k === 'circle.override.fold' ? `${o.app} · ${o.on} of ${o.total}` : k);
    const open = new Set();
    const el = mount();
    renderCircleSettings(el, { policy, sources, t: tv, ownOverride: { capabilityOptOuts: ['tasks complete item'] }, onSetOwn: () => {}, ownOpenFolds: open });
    const sec = el.querySelector('[data-section="own"]');
    const folds = [...sec.querySelectorAll('details.cc-fold')];
    // the lines I want to see first, as one fold of their own; then the capabilities per app
    expect(folds.map((f) => [f.dataset.testid, f.open, f.querySelector('.cc-fold__label').textContent])).toEqual([
      ['own-fold-notices', false, 'circle.override.notices · 5 of 5'],
      ['own-fold-tasks', false, 'circle.settings.app.tasks · 0 of 1'],
      ['own-fold-lists', false, 'circle.settings.app.lists · 1 of 1'],
    ]);
    // the floor is a row of its own, outside the folds; calendar (off in this circle) has none
    const floor = sec.querySelector('input[data-own="cap:tasks add item"]');
    expect(floor && floor.closest('details')).toBeNull();
    expect(sec.querySelector('input[data-own^="cap:calendar"]')).toBeNull();
    // opened, the host keeps it open across the repaint a switch makes
    folds[2].open = true; folds[2].dispatchEvent(new Event('toggle'));
    expect([...open]).toEqual(['lists']);
    renderCircleSettings(el, { policy, sources, t: tv, ownOverride: null, onSetOwn: () => {}, ownOpenFolds: open });
    expect(el.querySelector('[data-testid="own-fold-lists"]').open).toBe(true);
    expect(el.querySelector('[data-testid="own-fold-tasks"]').open).toBe(false);
  });

  it('without a save for it the part is not painted', () => {
    const el = mount();
    renderCircleSettings(el, { policy: DEFAULT_CIRCLE_POLICY, t });
    expect(el.querySelector('[data-section="own"]')).toBeNull();
  });
});
