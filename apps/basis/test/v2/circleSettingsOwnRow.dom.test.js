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

  it('without a save for it the part is not painted', () => {
    const el = mount();
    renderCircleSettings(el, { policy: DEFAULT_CIRCLE_POLICY, t });
    expect(el.querySelector('[data-section="own"]')).toBeNull();
  });
});
