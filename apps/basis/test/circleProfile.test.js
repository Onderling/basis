/**
 * Mij — the Me panel (the shared window: the name, the rows, Share my card), the person's
 * own basics (handle, name, location — in their own editor), and the doors that moved under the gear. @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderPersonaPanel } from '../web/v2/personaPanel.js';
import { mePanelView, personaPanelModel } from '../src/v2/personaPanel.js';
import { meActionsFor } from '../src/v2/meActionProjection.js';
import { renderProfileBasics } from '../web/v2/profileBasics.js';
import { renderCircleMyData } from '../web/v2/circleMyData.js';
import { renderSettingsHome } from '../web/v2/circleSettingsHome.js';
import { settingsGroupFor } from '../src/v2/settingsHome.js';
import { basisManifest as settingsManifest } from '../manifest.js';
const WEERGAVE = settingsGroupFor(settingsManifest, 'notifications').sections.map((x) => x.id);   // the week switch's group (Meldingen since 2026-11-20)
const MY_DATA = settingsGroupFor(settingsManifest, 'my-data').sections.map((x) => x.id);

const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);

const identityBlock = (content) => ({ blockId: 'mij-identityLine-0', type: 'identityLine', status: 'ok', content });
const agentsBlock = (items) => ({ blockId: 'mij-agents-1', type: 'agents', status: 'ok', titleKey: 'circle.recipe.block.agents', content: { items } });

describe('the Me panel on web — the shared window, painted from mePanelView', () => {
  const model = personaPanelModel({ held: [{ id: 'default' }] });
  const view = (blocks) => mePanelView({ model, blocks, actions: meActionsFor(settingsManifest), t });
  const paint = (hooks = {}) => {
    const layer = document.createElement('div');
    document.body.appendChild(layer);
    return { layer, w: renderPersonaPanel(layer, { view: view([identityBlock({ name: 'Frits' }), agentsBlock([{ kind: 'device', here: true }, { kind: 'bot', label: 'Huishoudbot' }])]), t, ...hooks }) };
  };

  it('the name is the window\'s title beside its ✕; the rows end in "›", the availability row has "Change"', () => {
    const { layer } = paint();
    expect(layer.querySelector('.cc-window__title').textContent).toBe('Frits');
    expect(layer.querySelector('.cc-window__close').textContent).toBe('✕');
    expect([...layer.querySelectorAll('[data-row]')].map((r) => r.dataset.row)).toEqual(['availability', 'name', 'devices']);
    expect(layer.querySelector('.cc-persona-panel__name .cc-row__mark').textContent).toBe('›');
    expect(layer.querySelector('[data-row="availability"] .cc-menu__pin').textContent).toBe('circle.persona_panel.change');
    expect(layer.querySelector('.cc-persona-panel__devices .cc-row__sub').textContent).toBe('circle.persona_panel.devices_count:{"count":1}, circle.persona_panel.helpers_count:{"count":1}');
    layer.remove();
  });

  it('a row\'s tap and the primary button hand their id back; ✕ closes', () => {
    const onRow = vi.fn(); const onAction = vi.fn(); const onClose = vi.fn();
    const { layer } = paint({ onRow, onAction, onClose });
    layer.querySelector('.cc-persona-panel__name').click();
    expect(onRow).toHaveBeenCalledWith('name');
    layer.querySelector('.cc-persona-panel__devices').click();
    expect(onRow).toHaveBeenCalledWith('devices');
    const share = layer.querySelector('.cc-window__foot .cc-btn--primary.cc-profile__share-contact');
    expect(share.textContent).toBe('circle.profile.share_contact');
    share.click();
    expect(onAction).toHaveBeenCalledWith('share-contact');
    layer.querySelector('.cc-window__close').click();
    expect(onClose).toHaveBeenCalledTimes(1);
    layer.remove();
  });

  it('a newer view repaints the same window: the title and the count follow the blocks', () => {
    const layer = document.createElement('div');
    const w = renderPersonaPanel(layer, { view: view(null), t });
    expect(layer.querySelector('.cc-window__title').textContent).toBe('circle.profile.title');
    expect(layer.querySelector('.cc-persona-panel__devices .cc-row__sub')).toBeNull();
    w.repaint(view([identityBlock({ name: 'Noa' }), agentsBlock([])]));
    expect(layer.querySelector('.cc-window__title').textContent).toBe('Noa');
    expect(layer.querySelectorAll('[data-row]')).toHaveLength(3);
  });

  it('no devices box, no settings door, no Advanced, no Scan: only the rows and Share my card', () => {
    const { layer } = paint();
    for (const gone of ['.circle-screen__agents-row', '.cc-profile__gear', '.cc-profile__mydata', '.cc-profile__advanced', '.cc-profile__scan', '.cc-persona-panel__foot']) {
      expect(layer.querySelector(gone), gone).toBeNull();
    }
    layer.remove();
  });
});

describe('renderProfileBasics — your name (the person\'s own editor)', () => {
  it('one field "Your name": the card\'s name shown, no handle field, and Save hands on what was typed', () => {
    const onSaveName = vi.fn();
    const el = renderProfileBasics(document.createElement('div'), {
      profile: { handle: 'jan', displayName: 'Jan de Buur' }, t, onSaveName,
    });
    expect(el.querySelectorAll('input[type="text"]:not(.cc-profile__geo-input)')).toHaveLength(1);
    expect(el.querySelector('.cc-profile__handle')).toBeNull();
    expect(el.querySelector('.cc-profile__section-title').textContent).toBe('circle.profile.your_name');
    expect(el.querySelector('.cc-profile__name').value).toBe('Jan de Buur');
    el.querySelector('.cc-profile__name').value = 'Jan B';
    el.querySelector('.cc-profile__save').click();
    expect(onSaveName).toHaveBeenCalledWith('Jan B');
  });
});

describe('renderProfileBasics — location', () => {
  it('shows no-location + geocodes a query', () => {
    const onGeocode = vi.fn();
    const el = renderProfileBasics(document.createElement('div'), { profile: {}, t, onGeocode });
    expect(el.querySelector('.cc-profile__loc-current').textContent).toBe('circle.profile.loc_none');
    el.querySelector('.cc-profile__geo-input').value = 'Groningen';
    el.querySelector('.cc-profile__geo-search').click();
    expect(onGeocode).toHaveBeenCalledWith('Groningen');
  });

  it('who sees the location is said where it is set: in the same editor, below', () => {
    const el = renderProfileBasics(document.createElement('div'), { profile: {}, t });
    expect(el.querySelector('.cc-profile__loc-disclosure-hint').textContent).toBe('circle.profile.loc_disclosure_hint');
  });

  it('renders a geocode result + saves it; shows current + clear when set', () => {
    const onSaveLocation = vi.fn(); const onClearLocation = vi.fn();
    const el = renderProfileBasics(document.createElement('div'), {
      profile: { location: { label: 'Selwerd' } }, geocodeResult: { cell: 'g', label: 'Groningen' },
      t, onSaveLocation, onClearLocation,
    });
    expect(el.querySelector('.cc-profile__loc-current').textContent).toContain('Selwerd');
    el.querySelector('.cc-profile__geo-use').click();
    expect(onSaveLocation).toHaveBeenCalled();
    el.querySelector('.cc-profile__loc-clear').click();
    expect(onClearLocation).toHaveBeenCalled();
  });
});

describe('My data — the doors Mij gave up', () => {
  it('the log report is a door in the settings home\'s Help band, right after Give feedback; it fires its own view', () => {
    const onOpenDoor = vi.fn();
    const el = renderSettingsHome(document.createElement('div'), { t, onOpenDoor });
    const ids = [...el.querySelectorAll('.cc-settings__door-row')].map((b) => b.dataset.id);
    expect(ids.slice(ids.indexOf('feedback'), ids.indexOf('feedback') + 2)).toEqual(['feedback', 'log-report']);
    const door = el.querySelector('.cc-settings__door-row--log-report');
    // its words are the locale's, and the "›" is the row's own mark (the shared row part), never part of the text
    expect(door.querySelector('.cc-row__label').textContent).toBe('circle.profile.logReport');
    door.click();
    expect(onOpenDoor).toHaveBeenCalledWith(expect.objectContaining({ id: 'log-report', target: { kind: 'nav', to: 'logReport' } }));
    expect(renderCircleMyData(document.createElement('div'), { t, only: MY_DATA, doors: { logReport: vi.fn() } }).querySelector('.cc-settings__door--log-report')).toBeNull();
  });

  it('the week-overview switch is on the Meldingen screen, as a real switch, and on no other screen', () => {
    const onToggle = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), { t, only: WEERGAVE, weekOverview: { on: false, onToggle } });
    const btn = el.querySelector('.cc-profile__week-toggle');
    expect(btn.textContent).toBe('circle.profile.week_off');
    expect(btn.getAttribute('role')).toBe('switch');
    expect(btn.getAttribute('aria-checked')).toBe('false');
    expect(renderCircleMyData(document.createElement('div'), { t, weekOverview: { on: false, onToggle } }).querySelector('.cc-profile__week-toggle')).toBeNull();
    btn.click();
    expect(onToggle).toHaveBeenCalled();
  });
});

describe('the version line (2026-09-19), at the foot of Instellingen', () => {
  it('says which build this tab runs, last; a build without a tag says so', () => {
    const el = renderSettingsHome(document.createElement('div'), { t, version: 'v0.1.13-alpha' });
    const line = el.querySelector('.cc-settings__version');
    expect(line.textContent).toBe('circle.profile.version:{"tag":"v0.1.13-alpha"}');
    expect(el.lastElementChild).toBe(line);
    expect(renderSettingsHome(document.createElement('div'), { t, version: '' }).querySelector('.cc-settings__version').textContent).toBe('circle.profile.version:{"tag":"circle.profile.version_dev"}');
    expect(renderSettingsHome(document.createElement('div'), { t }).querySelector('.cc-settings__version')).toBeNull();
  });
});
