/**
 * NKN on the connection points screen (decision 2026-12-03): this profile always on, my own devices for a period or
 * always, and nobody-can-reach said in plain words; nothing when NKN cannot be switched here.
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { renderConnectionPoints } from '../../web/v2/circleConnectionPoints.js';

const t = (k) => k;

describe('the NKN section of the connection points', () => {
  it('flips this profile and my own devices; says when nobody can reach the person', () => {
    const sets = [];
    const el = renderConnectionPoints(document.createElement('div'), {
      t, points: [], nkn: { personaAlways: false, ownDevices: 'off', ownDevicesEnded: false, nobodyCanReach: true },
      onSetNkn: (scope, choice) => sets.push([scope, choice]),
    });
    expect(el.textContent).toContain('circle.vandaag.onboarding_reach_nobody');
    const always = el.querySelector('.circle-points__nkn-always');
    always.checked = true;
    always.dispatchEvent(new Event('change'));
    const own = el.querySelector('.circle-points__nkn-own');
    own.value = 'week';
    own.dispatchEvent(new Event('change'));
    expect(sets).toEqual([['persona', 'always'], ['ownDevices', 'week']]);
  });

  it('no section where NKN cannot be switched (the box, a view not known)', () => {
    const el = renderConnectionPoints(document.createElement('div'), { t, points: [], nkn: null, onSetNkn: () => {} });
    expect(el.querySelector('.circle-points__nkn')).toBeNull();
  });
});
