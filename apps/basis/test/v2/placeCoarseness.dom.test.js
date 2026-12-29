// @vitest-environment happy-dom
//
// HOW COARSELY A CIRCLE MAY SEE THE PLACE IS SAID UNDER "YOUR PLACE". The place has no row of its own under "About you"
// (it is set in "Your place", on top of the editor), so the line that row carried, "A circle can see this as: …", was
// said nowhere. The shared view model's `general.place` carries the ladder; the web's basics paint it through the shared
// `coarsenessLine` (the phone's ProfileBasics the same; its pin is in basis-mobile/test/placeCoarsenessPainted.test.js).
//
// And: a persona's own entry for a driver key that only FOLLOWS the general persona (a declared inherit) or holds no
// driver (withheld: no value, or not a driver) adds no row key by itself; a driver row comes from a persona that
// HOLDS the driver (the general persona's covers every card).
import { describe, it, expect } from 'vitest';
import { renderProfileBasics } from '../../web/v2/profileBasics.js';
import { buildMijViewModel, coarsenessLine } from '../../src/v2/personaView.js';

const load = async (lang) => (await import(`../../src/locales/circle.${lang}.json`, { with: { type: 'json' } })).default;
const translator = (dict) => (key, vars = {}) => {
  const node = key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], dict);
  const text = typeof node === 'string' ? node : node?.text ?? key;
  return text.replace(/\{\{(\w+)\}\}/g, (_, v) => vars[v] ?? '');
};
const general = { id: 'default', name: 'default', properties: { location: { mode: 'own', value: 'Utrecht' } } };

describe('"Your place" says how coarsely a circle may see the place', () => {
  for (const lang of ['en', 'nl']) {
    it(`paints coarsenessLine over general.place's ladder (${lang}), every rung in words`, async () => {
      const t = translator(await load(lang));
      const place = buildMijViewModel({ personas: [general], circles: [] }).general.place;
      expect(place?.ladder?.length, 'the view model carries the place ladder').toBeGreaterThan(1);
      const el = document.createElement('div');
      renderProfileBasics(el, { profile: {}, place, t });
      const line = el.querySelector('.cc-profile__loc-coarseness');
      expect(line?.textContent).toBe(coarsenessLine(place.ladder, t));
      expect(line.textContent).not.toMatch(/circle\.|\{\{/);
    });
  }

  it('paints no line before the view model has loaded (no place handed in)', () => {
    const el = document.createElement('div');
    renderProfileBasics(el, { profile: {}, t: (k) => k });
    expect(el.querySelector('.cc-profile__loc-coarseness')).toBeNull();
  });
});

describe('a persona that only follows or withholds a driver adds no row key by itself', () => {
  const drv = { kind: 'hobby', text: 'leren zeilen', tags: ['zeilen'] };
  const keysOf = (personas) => buildMijViewModel({ personas, circles: [] }).personas.find((p) => p.id === 'werk').entries.map((e) => e.key);

  it('a follow (declared inherit), a withheld (no value) and a non-driver entry add nothing', () => {
    const keys = keysOf([
      { id: 'default', name: 'default', properties: {} },
      { id: 'werk', name: 'Werk', properties: { zeilen: { mode: 'inherit' }, koken: { mode: 'own', value: null }, klussen: { mode: 'own', value: { kind: 'hobby' } } } },
    ]);
    expect(keys).not.toContain('zeilen');
    expect(keys).not.toContain('koken');
    expect(keys).not.toContain('klussen');
  });

  it('the general persona that HOLDS the driver puts its key on every card, a follow included', () => {
    const keys = keysOf([
      { id: 'default', name: 'default', properties: { zeilen: { mode: 'own', value: drv } } },
      { id: 'werk', name: 'Werk', properties: { zeilen: { mode: 'inherit' } } },
    ]);
    expect(keys).toContain('zeilen');
  });
});
