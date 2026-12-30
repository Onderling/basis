// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE SETTINGS WIZARD SAVES "YOUR NAME" AS ONE FIELD, as the person's own editor and Today's name card do (the shared
 * `saveYourName`): what is typed is both the name on the card and the name in circles. It saved them as two fields, each
 * with its own Save, so one could change without the other. A name a current bot of one of the person's circles goes by
 * is not saved at all, with the reason said: the roster refuses it, so saving it showed a name members never see. And a
 * save that went half (the name in circles, not the card's) says "partly saved", never the plain failure.
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSettingsWizard } from '../src/web/wizards/settingsWizard.js';
import { saveYourName } from '../src/v2/yourName.js';
import { t } from '../src/localisation.js';

// a file beside this test (node paths: under happy-dom `new URL(…, import.meta.url)` is the DOM's URL)
const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(HERE, rel), 'utf8');

const BOT = { webid: 'did:bot', handle: 'Huisbot', provenKind: 'function' };

function host({ members = [{ webid: 'did:me', handle: 'Anna' }], fail = {} } = {}) {
  const writes = [];
  const callSkill = async (app, op, args) => {
    if (op === 'getPinboardProfile') return { handle: 'Anna', displayName: 'Anna' };
    if (op === 'getHolidayMode') return { holidayMode: false };
    if (op === 'listMyCircles') return { circles: ['c1'] };
    if (op === 'listGroupMembers') return { members };
    // as pinboard's setMyHandle: a name a current bot of one of the circles goes by is refused, nothing written
    if (op === 'setMyHandle' && members.some((m) => m.provenKind === 'function' && m.handle.toLowerCase() === String(args?.handle ?? '').toLowerCase())) {
      return { error: 'handle-taken', reason: 'handle-taken', bot: true };
    }
    if (op === 'setMyHandle' || op === 'setMyDisplayName') {
      writes.push([op, args]);
      return fail[op] ? { error: 'down' } : { ok: true };
    }
    return {};
  };
  return { callSkill, writes };
}

const settle = () => new Promise((go) => { setTimeout(go, 0); });

async function openWizard(h) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  renderSettingsWizard({ container, doc: document, callSkill: h.callSkill, onClose: () => {}, getLang: () => 'en', setLang: async () => {} });
  for (let i = 0; i < 5; i += 1) await settle();
  return container;
}

async function saveName(container, value) {
  const fields = container.querySelectorAll('.cc-settings-name');
  expect(fields.length, 'the wizard does not show ONE name field').toBe(1);
  expect(container.querySelectorAll('input[type="text"]').length, 'a second name field is still there').toBe(1);
  fields[0].value = value;
  container.querySelector('.cc-settings-name-save').click();
  for (let i = 0; i < 10; i += 1) await settle();
}

describe('the web settings wizard: "Your name", one field', () => {
  it('one field, one Save: what is typed becomes both the name in circles and the name on the card', async () => {
    const h = host();
    const c = await openWizard(h);
    expect(c.querySelector('.cc-settings-name')?.value).toBe('Anna');
    await saveName(c, '  Mira ');
    expect(h.writes).toEqual([['setMyHandle', { handle: 'Mira' }], ['setMyDisplayName', { displayName: 'Mira' }]]);
    expect(c.querySelector('.cc-settings-name-status')?.textContent).toBe(t('circle.vandaag.onboarding_handle_saved', { name: 'Mira' }));
  });

  it('a name a bot in one of the person\'s circles goes by is not saved, and the wizard says why', async () => {
    const h = host({ members: [{ webid: 'did:me', handle: 'Anna' }, BOT] });
    const c = await openWizard(h);
    await saveName(c, 'huisbot');
    expect(h.writes).toEqual([]);
    expect(c.querySelector('.cc-settings-name-status')?.textContent).toBe(t('circle.vandaag.onboarding_handle_bot'));
  });
});

describe('saveYourName: no half-save shown as a failure', () => {
  it('the name in circles first: when it cannot be written, nothing is written', async () => {
    const h = host({ fail: { setMyHandle: true } });
    expect(await saveYourName('Mira', { callSkill: h.callSkill })).toEqual({ ok: false, error: 'circle.vandaag.onboarding_handle_failed' });
    expect(h.writes).toEqual([['setMyHandle', { handle: 'Mira' }]]);
  });

  it('the name in circles saved, the card\'s name not: said as partly saved', async () => {
    const h = host({ fail: { setMyDisplayName: true } });
    expect(await saveYourName('Mira', { callSkill: h.callSkill })).toEqual({ ok: false, error: 'circle.vandaag.onboarding_handle_partly' });
  });

  it('a bot\'s name, case-blind, in any of the person\'s circles: refused before anything is written', async () => {
    const h = host({ members: [BOT] });
    expect(await saveYourName('HUISBOT', { callSkill: h.callSkill })).toEqual({ ok: false, error: 'circle.vandaag.onboarding_handle_bot' });
    expect(h.writes).toEqual([]);
  });

  it('a person sharing a name is no bot: two people may share a name', async () => {
    const h = host({ members: [{ webid: 'did:other', handle: 'Mira' }] });
    expect((await saveYourName('Mira', { callSkill: h.callSkill })).ok).toBe(true);
  });

  it('the words exist in both languages', () => {
    for (const lang of ['en', 'nl']) {
      const d = JSON.parse(read(`../src/locales/circle.${lang}.json`));
      const v = (d.circle ?? d).vandaag;
      for (const k of ['onboarding_handle_bot', 'onboarding_handle_partly']) expect(v?.[k]?.text, `${lang}: ${k}`).toBeTruthy();
    }
  });
});

describe('a window\'s sizes are theme tokens, changed in one place (src/v2/theme.js)', () => {
  const css = read('../web/v2/circle.css');
  const rule = (sel) => css.match(new RegExp(`^\\${sel} \\{[^}]*\\}`, 'm'))?.[0] ?? '';
  it('the small window, its title and the screen panel name tokens, not pixel sizes', () => {
    expect(rule('.cc-window__sheet')).toMatch(/width: min\(var\(--width-window\), 100%\)/);
    expect(rule('.cc-window__title')).toMatch(/font-size: var\(--type-lead\)/);
    expect(rule('.cc-screen-panel__card')).toMatch(/width: min\(var\(--width-panel\), 100%\)/);
    for (const sel of ['.cc-window__sheet', '.cc-window__title', '.cc-screen-panel__card']) expect(rule(sel), sel).not.toMatch(/(?:^|[ ;{])(?:width|font-size): (?:min\()?\d+px/);
  });
  it('the generated theme carries the widths from theme.js', () => {
    const theme = read('../web/v2/theme.css');
    expect(theme).toMatch(/--width-window: 440px;/);
    expect(theme).toMatch(/--width-panel: 560px;/);
  });
});
