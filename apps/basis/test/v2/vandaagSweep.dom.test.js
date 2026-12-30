// @vitest-environment happy-dom
/**
 * Vandaag and its customise sheet, as the interface sweep left them (mobile twin: apps/basis-mobile/test/vandaagParity.test.js):
 * the time ranges speak one label set, every control has a heading, the sheet's Done sits at the top, "Remove" is not
 * alarm-red, the onboarding card has one button ("Lees meer") and a text link ("Begrepen") and no "meer" under it, an
 * empty block is a line of text, and the persona button is named "Persona".
 */
import { describe, it, expect } from 'vitest';
import { HORIZON_PRESETS, WITHIN_PRESETS, CONTROL_TITLES, customiseModel } from '../../src/v2/vandaag.js';
import { blockOpensWhole } from '../../src/v2/blockTitle.js';
import { renderVandaagCustomise } from '../../web/v2/vandaagCustomise.js';
import { renderCircleScreen } from '../../web/v2/circleScreen.js';
import { renderPersonaButton } from '../../web/v2/personaButton.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const t = (k) => k;
const book = {
  activeId: 'p',
  screens: [{ id: 'p', name: 'Vandaag', blocks: [
    { id: 'c', type: 'calendar', config: { horizonDays: 7, limit: 5 } },
    { id: 't', type: 'tasks', config: { scope: 'all', limit: 5, withinDays: 0 } },
  ] }],
};

describe('the time ranges: one label set', () => {
  it('the calendar\'s horizon and the tasks\' "within" use the same words; "within" adds Altijd', () => {
    const words = (ps) => ps.map((p) => nl.vandaag[p.labelKey.replace('circle.vandaag.', '')]?.text);
    expect(words(HORIZON_PRESETS)).toEqual(['Vandaag', '3 dagen', 'Deze week', 'Deze maand']);
    expect(words(WITHIN_PRESETS)).toEqual(['Altijd', 'Vandaag', '3 dagen', 'Deze week', 'Deze maand']);
  });
});

describe('the customise sheet', () => {
  it('every control carries a heading, and every heading is a real key in both languages', () => {
    const m = customiseModel(book);
    const controls = m.blocks.flatMap((b) => b.controls);
    expect(controls.length).toBeGreaterThan(0);
    for (const c of controls) expect(c.titleKey, c.kind).toBe(CONTROL_TITLES[c.kind]);
    for (const key of Object.values(CONTROL_TITLES)) {
      const leaf = key.replace('circle.vandaag.', '');
      expect(en.vandaag[leaf]?.text, key).toBeTruthy();
      expect(nl.vandaag[leaf]?.text, key).toBeTruthy();
    }
  });
  it('an open block names each choice; its Remove is the danger shape, never a text button', () => {
    const m = customiseModel(book);
    const tasks = m.blocks.find((b) => b.type === 'tasks');
    const el = renderVandaagCustomise(document.createElement('div'), { model: m, t, onAct: () => {}, ui: { open: tasks.blockId, list: null, renaming: false } });
    // a short choice (two to four) has a heading over it; the five "within" presets are a row that opens their list
    expect([...el.querySelectorAll('.vandaag-customise__control-title')].map((h) => h.textContent)).toContain('circle.vandaag.control_scope');
    expect(el.querySelector('[data-control="withinDays"]').textContent).toContain('circle.vandaag.control_within');
    const removes = [...el.querySelectorAll('[data-act="remove"]')];
    expect(removes).toHaveLength(1);
    expect(removes[0].className).toMatch(/\bcc-btn--danger\b/);
    expect(removes[0].className).not.toMatch(/cc-btn--ghost/);
  });
  it('the Vandaag trigger says what it customises: "Pas deze pagina aan"', () => {
    expect(nl.vandaag.customise.text).toBe('Pas deze pagina aan');
  });
});

describe('Vandaag', () => {
  const onboarding = { blockId: 'o', type: 'onboarding', status: 'ok', content: { cards: [{ id: 'intro' }] } };
  it('the retire card is visible at once, above the closed line, which does not count it; its button opens the retire', () => {
    const block = { ...onboarding, content: { standing: [{ id: 'retire' }], cards: [{ id: 'key' }, { id: 'intro' }] } };
    const acts = [];
    const tr = (k, o) => (o?.count ? `${k}:${o.count}` : k);
    const el = renderCircleScreen(document.createElement('div'), { blocks: [block], t: tr, onAction: (a) => acts.push(a.kind) });
    const strip = el.querySelector('.circle-screen__onb-strip');
    const retire = el.querySelector('[data-card="retire"]');
    expect(retire.closest('[hidden]'), 'the retire card is folded away').toBeNull();
    expect(retire.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING, 'the retire card is not above the line').toBeTruthy();
    expect(el.querySelector('[data-card="key"]').closest('[hidden]'), 'the key card left the fold').not.toBeNull();
    expect(strip.textContent).toBe('circle.vandaag.onboarding_strip_many:2');
    retire.querySelector('button').click();
    expect(acts).toEqual(['open-retire']);
    // alone: no line that counts nothing
    const only = renderCircleScreen(document.createElement('div'), { blocks: [{ ...onboarding, content: { standing: [{ id: 'retire' }], cards: [] } }], t: tr, onAction: () => {} });
    expect([!!only.querySelector('[data-card="retire"]'), only.querySelector('.circle-screen__onb-strip')]).toEqual([true, null]);
  });
  it('the onboarding card: "Lees meer" the one button, "Begrepen" a text link, no "meer" under the strip', () => {
    const el = renderCircleScreen(document.createElement('div'), { blocks: [onboarding], t, onAction: () => {}, onMore: () => {} });
    const btns = [...el.querySelectorAll('.circle-screen__onb-card button')];
    expect(btns.filter((b) => b.className.includes('cc-btn--primary')).map((b) => b.textContent)).toEqual(['circle.vandaag.onboarding_intro_more']);
    expect(btns.find((b) => b.textContent === 'circle.vandaag.onboarding_intro_dismiss')?.className).toMatch(/cc-btn--ghost/);
    expect(el.querySelector('.circle-screen__more')).toBeNull();
    expect(blockOpensWhole(onboarding)).toBe(false);
    expect(blockOpensWhole({ type: 'tasks', status: 'ok' })).toBe(true);
  });
  it('Vandaag\'s declared top ("Wacht op jou") has no "meer": it is no block of the page to open whole', () => {
    expect(blockOpensWhole({ type: 'awaiting', status: 'ok' })).toBe(false);
  });
  it('the persona button is named "Persona", not "Aanpassen"', () => {
    const host = document.createElement('div');
    renderPersonaButton(host, { avatar: { initials: '?' }, t: (k, v) => (nl.persona_button[k.replace('circle.persona_button.', '')]?.text ?? k).replace('{{state}}', v?.state ?? ''), onOpen: () => {} });
    // with the availability its ring shows, so the colour is never the only signal
    expect(host.querySelector('.cc-persona-button__button')?.getAttribute('aria-label')).toMatch(/^Persona, /);
  });
});
