// @vitest-environment happy-dom
//
// "Name and personas" shows five cards in one order on both shells (the all-tabs sketch, section 10): About you in
// general · Interests · What you offer and look for · Your personas · What each circle sees. Declared once; web paints
// the declaration (the phone's pin is in basis-mobile's meAndPersonasLook test).
import { describe, it, expect } from 'vitest';
import { PERSONA_EDITOR_CARDS, driverSectionsOfCard } from '../../src/v2/personaEditorCards.js';
import { buildMijViewModel } from '../../src/v2/personaView.js';
import { renderMij } from '../../web/v2/circleMij.js';

describe('the persona editor\'s five cards', () => {
  it('are declared once, in the sketch\'s order', () => {
    expect(PERSONA_EDITOR_CARDS.map((c) => c.id)).toEqual(['general', 'interests', 'offers', 'personas', 'circles']);
  });

  it('interests have a card of their own; offerings and goals share "What you offer and look for"', () => {
    const drivers = [
      { key: 'interests', kind: 'interest', tags: ['chess'] },
      { key: 'bike repair', kind: 'offering', text: 'bike repair', tags: [] },
      { key: 'goal:sail', kind: 'goal', text: 'learn to sail', tags: [] },
    ];
    expect(driverSectionsOfCard('interests', drivers).map((s) => s.id)).toEqual(['interests']);
    expect(driverSectionsOfCard('interests', drivers)[0].tags).toEqual(['chess']);
    expect(driverSectionsOfCard('offers', drivers).map((s) => s.id)).toEqual(['offerings', 'goals']);
    expect(driverSectionsOfCard('general', drivers)).toEqual([]);
    expect(driverSectionsOfCard('nope', drivers)).toEqual([]);
  });

  it('web paints the five labelled cards in that order, the drivers in their own cards', () => {
    const model = buildMijViewModel({ personas: [{ id: 'default', name: 'Noa', isDefault: true, properties: {} }], circles: [], releases: {} });
    const el = renderMij(document.createElement('div'), { model, t: (k) => k, onSetProperty: () => {}, onSaveDriver: () => {} });
    const labels = [...el.querySelectorAll('.cc-mij__section > .cc-label')].map((e) => e.textContent);
    expect(labels).toEqual(PERSONA_EDITOR_CARDS.map((c) => c.labelKey));
    expect([...el.querySelectorAll('.cc-mij__section')].map((s) => s.dataset.card)).toEqual(PERSONA_EDITOR_CARDS.map((c) => c.id));
    const general = el.querySelector('.cc-mij__section[data-card="general"]');
    expect(general.querySelector('.cc-mij__row--drivers')).toBeNull();
    expect(el.querySelector('.cc-mij__section[data-card="interests"] .cc-mij__row--interests')).toBeTruthy();
    expect([...el.querySelectorAll('.cc-mij__section[data-card="offers"] .cc-mij__row--drivers')].map((r) => r.dataset.section)).toEqual(['offerings', 'goals']);
  });
});
