// @vitest-environment happy-dom
/**
 * The person's settings behind the gear on Mij (web): the gear opens the home, the home lists the declared groups and
 * then "Per kring", the chooser lists the circles (each opening that circle's own settings), and a group's screen
 * paints exactly its declared sections, in the manifest's order. A section lives in one place: none of a group's
 * sections is painted on the old My data page.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderCircleProfile } from '../../web/v2/circleProfile.js';
import { renderSettingsHome, renderCircleSettingsChooser } from '../../web/v2/circleSettingsHome.js';
import { renderCircleMyData } from '../../web/v2/circleMyData.js';
import { settingsHomeFor, settingsSectionIds } from '../../src/v2/settingsHome.js';
import { basisManifest } from '../../manifest.js';

const t = (k) => k;
const div = () => document.createElement('div');

// every section of every declared group switched on: the props each painter needs
const allSettingsProps = () => ({
  t,
  onSetTheme: vi.fn(), themePref: 'system',
  onSetAppLang: vi.fn(), appLang: 'nl',
  startScreen: { value: 'vandaag', choices: [{ value: 'vandaag', labelKey: 'x' }] }, onSetStartScreen: vi.fn(),
  plusMiddle: { value: 'chat', choices: [{ value: 'chat', labelKey: 'x' }] }, onSetPlusMiddle: vi.fn(),
  onSetSurfacePref: vi.fn(), surfacePref: 'inline',
  weekOverview: { on: true, onToggle: vi.fn() },
  notifications: { supported: true, subscribed: false }, onToggleNotifications: vi.fn(),
  onSaveUserLlm: vi.fn(), userLlm: {}, validateUserLlm: () => null,
  doors: { points: vi.fn() },
  delivery: { sendReceipts: true, allowFallback: false }, onSetDelivery: vi.fn(),
  shareNknAddress: true, onSetShareAddress: vi.fn(),
  dataLocation: { relayUrl: 'wss://relay.example' }, onSaveRelay: vi.fn(), relayUrl: 'wss://relay.example',
  syncSelection: { silos: { chat: true, tasks: true, contacts: true }, fileBytes: 'full', kringenOff: new Set(), kringen: [] }, onSetSync: vi.fn(),
  historyMirror: { enabled: false, status: null }, onToggleHistoryMirror: vi.fn(), onExportHistory: vi.fn(),
  onPurgeMessages: vi.fn(async () => 0),
  privacy: [{ title: 'P', body: 'b' }],
  metrics: { opens: 3 },
  frequent: [], onClearFrequent: vi.fn(),
  ownActions: { on: true, count: 3, onToggle: vi.fn(), onExport: vi.fn(), onWipe: vi.fn(async () => 3) },
  podStatus: { signedIn: false }, onExportRecovery: vi.fn(), onImportRecovery: vi.fn(),
  onEnroll: vi.fn(), onReplaceDevice: vi.fn(), onMakePrimary: vi.fn(), onClaimCompanion: vi.fn(), onLinkBot: vi.fn(),
  onViewMnemonic: vi.fn(), onRestore: vi.fn(), onReceivePersonas: vi.fn(),
  appLock: { on: false, set: vi.fn(async () => ({ ok: true })), clear: vi.fn(async () => ({ ok: true })), lockNow: vi.fn() },
  devices: [{ deviceId: 'dev-1', label: 'telefoon', revoked: false }], onRevokeDevice: vi.fn(),
  companions: [{ node: 'N'.repeat(43), short: 'NNNNNNNN…' }], onOpenCompanionGrant: vi.fn(), onGrantCompanion: vi.fn(),
  connections: [{ viewPubKey: 'v1', short: 'v1…', label: 'scherm', sees: null, opCount: 1 }], onUnpairConnection: vi.fn(),
  connectionChoices: { ops: [], sections: [] }, screenPairing: { offer: async () => ({ ok: false, reason: 'unreadable' }), pick: async () => ({ ok: false }), grant: async () => ({ ok: false }), cancel: () => {}, picked: false }, onPaired: vi.fn(),
});

describe('settings behind the settings button (web)', () => {
  it('the persona panel\'s short view carries no gear: the settings button sits beside the persona button', () => {
    expect(renderCircleProfile(div(), { t, onSettings: vi.fn() }).querySelector('.cc-profile__gear')).toBeNull();
  });

  it('the home paints the declared bands, each under its label, every row a door ending in the shared "›"', () => {
    const onOpenGroup = vi.fn(); const onOpenPerCircle = vi.fn(); const onOpenDoor = vi.fn();
    const el = renderSettingsHome(div(), { t, onOpenGroup, onOpenPerCircle, onOpenDoor });
    const list = el.querySelector('.cc-settings__list');
    // the page in reading order: a band's label, then its rows
    const read = [...list.children].map((n) => (n.classList.contains('cc-settings__band') ? `label:${n.textContent}` : n.dataset.id));
    const { bands } = settingsHomeFor(basisManifest);
    expect(read).toEqual(bands.flatMap((b) => [`label:${b.labelKey}`, ...b.rows.map((r) => r.id)]));
    expect(bands.map((b) => b.id)).toEqual(['app', 'device', 'help']);
    expect(list.querySelector('.cc-settings__band').classList.contains('cc-label')).toBe(true);
    const rows = [...el.querySelectorAll('.cc-settings__row')];
    expect(rows.every((r) => r.querySelector('.cc-row__mark')?.textContent === '›')).toBe(true);
    el.querySelector('.cc-settings__group--appearance').click();
    expect(onOpenGroup).toHaveBeenCalledWith('appearance');
    el.querySelector('.cc-settings__per-circle').click();
    expect(onOpenPerCircle).toHaveBeenCalled();
    el.querySelector('.cc-settings__door-row--log-report').click();
    expect(onOpenDoor).toHaveBeenCalledWith({ id: 'log-report', labelKey: 'circle.profile.logReport', target: { kind: 'nav', to: 'logReport' } });
    // no Developer band without the switch
    expect(el.querySelector('[data-band="developer"]')).toBeNull();
  });

  it('"Report a problem" carries no arrow of its own: the row draws the mark', async () => {
    const { default: en } = await import('../../src/locales/circle.en.json', { with: { type: 'json' } });
    const { default: nl } = await import('../../src/locales/circle.nl.json', { with: { type: 'json' } });
    const textOf = (json) => { const v = (json.circle ?? json).profile.logReport; return typeof v === 'string' ? v : v.text; };
    expect(textOf(en)).toBe('Report a problem');
    expect(textOf(nl)).toBe('Meld een probleem');
    const lab = (json, k) => { const v = (json.circle ?? json).settings_home[k]; return typeof v === 'string' ? v : v.text; };
    expect(['band_app', 'band_device', 'band_help', 'band_developer'].map((k) => lab(en, k))).toEqual(['This app', 'This device and your account', 'Help and feedback', 'Developer']);
    // the band is "Help and feedback"; its first row stays "Help" (Frits 2026-12-27)
    expect(lab(nl, 'band_help')).toBe('Hulp en feedback');
    expect(lab(en, 'help')).toBe('Help');
  });

  it('the chooser lists the circles, each opening that circle\'s own settings; none says so', () => {
    const onOpenCircle = vi.fn();
    const el = renderCircleSettingsChooser(div(), { t, circles: [{ id: 'c1', name: 'Huis' }, { id: 'c2', name: '' }], onOpenCircle });
    const rows = [...el.querySelectorAll('.cc-settings__circle')];
    expect(rows.map((r) => r.querySelector('.cc-row__label').textContent)).toEqual(['Huis', 'c2']);
    rows[0].click();
    expect(onOpenCircle).toHaveBeenCalledWith('c1');
    expect(renderCircleSettingsChooser(div(), { t, circles: [] }).querySelector('.cc-settings__fact').textContent).toBe('circle.settings_home.no_circles');
  });

  for (const group of settingsHomeFor(basisManifest).groups) {
    it(`${group.id}: its screen paints exactly its declared sections, in order`, () => {
      const ids = group.sections.map((s) => s.id);
      const el = renderCircleMyData(div(), { ...allSettingsProps(), only: ids, groupTitle: 'G' });
      const painted = [...new Set([...el.querySelectorAll('[data-section]')].map((n) => n.dataset.section))];
      expect(painted).toEqual(ids);
      expect(el.querySelector('.cc-mydata__title').textContent).toBe('G');
    });
  }

  it('a section lives in one place: the old My data page paints none of the declared ones', () => {
    const titlesOf = (el) => [...el.querySelectorAll('.cc-mydata__section-title')].map((h) => h.textContent);
    const declared = [...settingsSectionIds(basisManifest)];
    const onGroups = titlesOf(renderCircleMyData(div(), { ...allSettingsProps(), only: declared }));
    const onOld = titlesOf(renderCircleMyData(div(), allSettingsProps()));
    expect(onGroups.length).toBeGreaterThan(0);
    expect(onOld.filter((x) => onGroups.includes(x))).toEqual([]);
  });
});

describe('the settings home behind the settings button (no Mij)', () => {
  it('its back names the tab it returns to; Advanced sits in the Developer band only behind the developer switch', async () => {
    const { renderSettingsHome: home } = await import('../../web/v2/circleSettingsHome.js');
    const onBack = vi.fn(); const onAdvanced = vi.fn();
    const tt = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);
    const el = home(document.createElement('div'), { t: tt, onBack, backLabel: tt('circle.back_to', { place: 'Contacten' }), onOpenGroup: vi.fn(), onAdvanced });
    const back = el.querySelector('.cc-mydata__back');
    expect(back.textContent).toBe('circle.back_to:{"place":"Contacten"}');
    back.click();
    expect(onBack).toHaveBeenCalled();
    const adv = el.querySelector('.cc-settings__advanced');
    // in a band of its own, the last one, labelled Developer
    expect(el.querySelector('[data-band="developer"]').textContent).toBe('circle.settings_home.band_developer');
    expect([...el.querySelector('.cc-settings__list').children].at(-1)).toBe(adv);
    adv.click();
    expect(onAdvanced).toHaveBeenCalled();
    expect(home(document.createElement('div'), { t: tt, onBack }).querySelector('.cc-settings__advanced')).toBeNull();
  });
});
