/**
 * A repaint of the circles list lands only where the list IS: a screen opened from the circles tab (share my contact)
 * paints into the same root, and a name that lands while it is open must leave it there (the share walk, 2026-11-29).
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { renderCircleLauncher, launcherIsShowing } from '../../web/v2/circleLauncher.js';

const t = (k) => k;

describe('the circles list repaints only where it is showing', () => {
  it('the list in the root, circles tab, no circle open: showing', () => {
    const root = document.createElement('div');
    renderCircleLauncher(root, { circles: [{ id: 'c1', name: 'Huis' }], t });
    expect(launcherIsShowing(root, { activeCircle: null, activeTab: 'circles' })).toBe(true);
  });

  it('a screen opened from the circles tab is in the root: NOT showing, so a landed name leaves it there', () => {
    const root = document.createElement('div');
    renderCircleLauncher(root, { circles: [{ id: 'c1', name: 'Huis' }], t });
    root.innerHTML = '<div class="cc-share"><h2 class="cc-share__title">Share my contact</h2></div>';   // share my contact
    expect(launcherIsShowing(root, { activeCircle: null, activeTab: 'circles' })).toBe(false);
  });

  it('another tab or an open circle: not showing', () => {
    const root = document.createElement('div');
    renderCircleLauncher(root, { circles: [], t });
    expect(launcherIsShowing(root, { activeCircle: 'c1', activeTab: 'circles' })).toBe(false);
    expect(launcherIsShowing(root, { activeCircle: null, activeTab: 'contacten' })).toBe(false);
  });
});
