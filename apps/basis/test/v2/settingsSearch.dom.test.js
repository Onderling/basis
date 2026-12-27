// @vitest-environment happy-dom
/**
 * "Find a setting" on web: the field at the top of the settings home and of a circle's settings paints the shared
 * search's results in place of the rows; a section's result opens its group's screen at that row, marked; no match
 * is one quiet line; an empty field is the home as it was.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderSettingsHome } from '../../web/v2/circleSettingsHome.js';
import { renderCircleMyData } from '../../web/v2/circleMyData.js';
import { renderCircleSettings } from '../../web/v2/circleSettings.js';
import { settingsControlsFromManifest } from '../../src/v2/circleSettingsControls.js';
import { DEFAULT_CIRCLE_POLICY } from '../../src/v2/circlePolicy.js';
import { basisManifest } from '../../manifest.js';

const t = (k) => ({ 'circle.mydata.theme': 'Display', 'circle.settings_search.kw.theme': 'dark, light', 'circle.settings.relayEndpoint': 'Connection point' })[k] ?? k;
const mount = () => { const el = document.createElement('div'); document.body.appendChild(el); return el; };
const type = (field, q) => { field.value = q; field.dispatchEvent(new Event('input')); };

describe('Find a setting (web)', () => {
  it('the settings home has the field at the top; typing paints the results in place of the bands, clearing brings them back', () => {
    const onOpenGroup = vi.fn();
    const el = renderSettingsHome(mount(), { t, onOpenGroup, onOpenPerCircle: vi.fn(), onOpenDoor: vi.fn() });
    const field = el.querySelector('input.cc-settings-search');
    expect(field.placeholder).toBe('circle.settings_search.field');
    expect(el.querySelector('.cc-mydata__header').nextElementSibling).toBe(field);
    const list = el.querySelector('.cc-settings__list');
    const results = el.querySelector('.cc-settings-search__results');
    expect(results.hidden).toBe(true);
    type(field, 'DARK');
    expect(list.hidden).toBe(true);
    const first = results.querySelector('.cc-settings-search__result');
    expect(first.dataset.id).toBe('appearance/theme');
    expect(first.querySelector('.cc-row__label').textContent).toBe('Display');
    expect(first.querySelector('.cc-row__sub').textContent).toBe('circle.settings_home.appearance');
    first.click();
    expect(onOpenGroup).toHaveBeenCalledWith('appearance', { focus: 'theme' });
    type(field, 'zzqqx');
    expect(results.querySelector('.cc-settings-search__none').textContent).toBe('circle.settings_search.none');
    type(field, '');
    expect(list.hidden).toBe(false);
    expect(results.hidden).toBe(true);
  });

  it('a home row\'s result does what the row does', () => {
    const onOpenDoor = vi.fn();
    const el = renderSettingsHome(mount(), { t, onOpenGroup: vi.fn(), onOpenPerCircle: vi.fn(), onOpenDoor });
    type(el.querySelector('input.cc-settings-search'), 'circle.profile.logreport');
    el.querySelector('.cc-settings-search__result').click();
    expect(onOpenDoor).toHaveBeenCalledWith({ id: 'log-report', labelKey: 'circle.profile.logReport', target: { kind: 'nav', to: 'logReport' } });
  });

  it('a group\'s screen opened at a row marks that section', () => {
    const el = renderCircleMyData(mount(), { t, onSetTheme: vi.fn(), themePref: 'system', onSetAppLang: vi.fn(), appLang: 'nl', only: ['theme', 'language'], focus: 'language' });
    expect(el.querySelector('[data-section="language"]').classList.contains('is-settings-found')).toBe(true);
    expect(el.querySelector('[data-section="theme"]').classList.contains('is-settings-found')).toBe(false);
  });

  it('inside a circle\'s settings: a result marks its control, opening Advanced first when it is folded there', () => {
    const el = mount();
    renderCircleSettings(el, { policy: DEFAULT_CIRCLE_POLICY, t, controls: settingsControlsFromManifest(basisManifest) });
    const field = el.querySelector('input.cc-settings-search');
    expect(field).not.toBeNull();
    type(field, 'connection point');
    el.querySelector('.cc-settings-search__result[data-id="relay-endpoint"]').click();
    expect(el.querySelector('[data-control="relay-endpoint"]').classList.contains('is-settings-found')).toBe(true);
    expect(field.value).toBe('');
    type(field, 'circle.settings.wakenudges');
    el.querySelector('.cc-settings-search__result[data-id="wake-nudges"]').click();
    expect(el.querySelector('details.circle-settings__advanced').open).toBe(true);
    expect(el.querySelector('[data-control="wake-nudges"]').classList.contains('is-settings-found')).toBe(true);
  });

  it('a circle\'s settings without declared controls has no field', () => {
    const el = mount();
    renderCircleSettings(el, { policy: DEFAULT_CIRCLE_POLICY, t });
    expect(el.querySelector('input.cc-settings-search')).toBeNull();
  });
});
