/**
 * A circle's settings page is ordered ONCE (circleSettingsLayout.js): every section either shell paints stands in
 * exactly one group, in the order of the design (what this circle has, the person's own part, then "Advanced" with
 * how the circle decides, where its data lives, its apps, this device). Before, each shell ordered by hand.
 */
import { describe, it, expect } from 'vitest';
import {
  CIRCLE_SETTINGS_LAYOUT, settingsSectionOrder, settingsSectionGroup, isFoldedSection, circleSettingsPage, settingsGroups,
} from '../../src/v2/circleSettingsLayout.js';
import { SETTINGS_ENUM_AXES } from '../../src/v2/circlePolicy.js';
import { settingsControlsFromManifest } from '../../src/v2/circleSettingsControls.js';
import { basisManifest } from '../../manifest.js';
import { ADVANCED_SETTINGS, isAdvancedSetting } from '../../src/v2/alphaSurface.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

/** Every section id a shell paints on the page today. */
const PAINTED = [
  'features', 'own', 'apps', 'consensus', 'recipeApply', 'appSettings', 'capabilities', 'pairedDevices', 'storageNote',
  ...SETTINGS_ENUM_AXES.map((a) => `axis:${a}`),
  ...settingsControlsFromManifest(basisManifest).map((c) => `control:${c.id}`),
];

const lookup = (dict, key) => key.replace(/^circle\./, '').split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), dict);

describe('the circle settings layout', () => {
  it('places every painted section exactly once, and nothing it does not paint', () => {
    const order = settingsSectionOrder();
    for (const id of PAINTED) expect(order.filter((x) => x === id), id).toHaveLength(1);
    expect([...order].sort()).toEqual([...PAINTED].sort());
  });

  it('in view: what this circle has (with private chat between members), then the own part; the rest behind Advanced, in four groups', () => {
    expect(CIRCLE_SETTINGS_LAYOUT.map((g) => g.id)).toEqual(['has', 'mine', 'advanced']);
    expect(settingsGroups().filter((g) => g.folded).map((g) => g.id)).toEqual(['decides', 'data', 'apps', 'device']);
    expect(settingsSectionGroup('control:private-dm').id).toBe('has');
    expect(settingsSectionGroup('axis:pod').id).toBe('data');
    expect(settingsSectionGroup('storageNote').id).toBe('data');
    expect(settingsSectionGroup('control:relay-endpoint').id).toBe('device');
    expect(settingsSectionGroup('consensus').id).toBe('decides');
    expect(settingsSectionOrder()[0]).toBe('features');
    for (const id of ['features', 'own', 'control:private-dm']) expect(isFoldedSection(id), id).toBe(false);
    for (const id of ['axis:pod', 'control:transport-mode', 'control:wake-nudges', 'capabilities']) expect(isFoldedSection(id), id).toBe(true);
  });

  it('"Advanced" is read from the layout: alphaSurface asks it, never a list of its own', () => {
    for (const id of PAINTED) expect(isAdvancedSetting(id), id).toBe(isFoldedSection(id));
    expect([...ADVANCED_SETTINGS].sort()).toEqual(PAINTED.filter((id) => isFoldedSection(id)).sort());
  });

  it('a group with nothing to paint is left out, and Advanced with it when all its groups are', () => {
    const page = circleSettingsPage((id) => id === 'features' || id === 'own');
    expect(page.map((g) => g.id)).toEqual(['has', 'mine']);
    expect(page[0].sections).toEqual(['features']);
    const withDevice = circleSettingsPage((id) => id === 'control:wake-nudges');
    expect(withDevice.map((g) => g.id)).toEqual(['advanced']);
    expect(withDevice[0].groups.map((g) => g.id)).toEqual(['device']);
  });

  it('every label a group shows has words in both languages', () => {
    const keys = settingsGroups().flatMap((g) => [g.labelKey, g.lineKey]).filter(Boolean);
    for (const k of keys) for (const dict of [en, nl]) expect(typeof lookup(dict, k)?.text, k).toBe('string');
  });
});
