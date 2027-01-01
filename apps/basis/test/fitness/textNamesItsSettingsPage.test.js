/**
 * FITNESS FUNCTION — a text that sends a person to a settings page names the page its control is on.
 *
 * Settings moved from one My data page to groups (Connection, Recovery, Devices …), and the texts did not move with
 * them: a refused card share sent a person to My data for the address setting, which is under Connection, and four
 * texts sent them there for what is under Recovery. Nothing failed: each sentence was complete and wrong.
 *
 * So every shown text that names a settings page stands below with the SECTION it is about, and the page it must name
 * is the one the manifest has that section on, by that page's own label in that language. Move a section and the texts
 * that point at it fail here. A new text that names a page fails until it says which section it means.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basisManifest } from '../../manifest.js';
import { settingsHomeFor } from '../../src/v2/settingsHome.js';
import * as appCards from '../../src/v2/help/appCards.js';

/** text → the settings sections (or the door at the foot) it is about; `control`: the key of the control's own label, said too. */
const ABOUT = {
  'circle.nearbyScreen.join_no_own_route':      { sections: ['connection-points'] },
  'circle.invite.announce_nearby_needs_point':  { sections: ['connection-points'] },
  'circle.nearbyScreen.reach_not_shared_address': { sections: ['address-sharing'] },
  'circle.bot.feedback_no_contact':             { sections: ['feedback'] },
  'circle.mydata.mnemonic_no_lock':             { sections: ['app-lock'] },
  'circle.mydata.devices_needs_phrase':         { sections: ['personas-receive'], control: 'circle.mydata.receive_personas' },
  'circle.mydata.history_needs_phrase':         { sections: ['personas-receive'], control: 'circle.mydata.receive_personas' },
  'circle.mydata.make_primary_no_point':        { sections: ['personas-receive'] },
  'circle.enroll.body':                         { sections: ['recovery-file'], control: 'circle.mydata.recovery_import' },
  'circle.enroll.offer_no_seal':                { sections: ['personas-receive'] },
  'circle.restore_finish.err_pod_failed':       { sections: ['storage'] },
  'circle.restore_finish.no_point_line':        { sections: ['connection-points'] },
  'circle.wizard.recovery.err_needs_phrase':    { sections: ['personas-receive'], control: 'circle.mydata.receive_personas' },
  'circle.firstRun.restore_hint':               { sections: ['restore'], control: 'circle.mydata.restore' },
};
/** The page's own name where it is a label, not a way to somewhere. */
const LABELS = new Set(['circle.settings_home.my_data', 'circle.mydata.title', 'circle.back_mydata']);
/** Another program's settings: the calendar service the person pastes their link into. */
const ELSEWHERE = new Set(['circle.bot.agenda_link']);

const { groups, doors } = settingsHomeFor(basisManifest);

function read(lang) {
  const out = new Map();
  const walk = (node, at) => {
    if (typeof node === 'string') { out.set(at.replace(/\.text$/, ''), node); return; }
    for (const [k, v] of Object.entries(node ?? {})) if (k !== 'doc') walk(v, at ? `${at}.${k}` : k);
  };
  const json = JSON.parse(readFileSync(fileURLToPath(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url)), 'utf8'));
  walk(json.circle ? json : { circle: json }, '');
  return out;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What a text says of the settings: the pages it names (`Settings → X`, `Settings, X`), and anything it names wrongly. */
function named(text, words) {
  const pages = []; const wrong = [];
  let rest = text;
  const way = new RegExp(`${esc(words.settings)}(?: → |, )([^.;:()→]+)`, 'g');
  for (const m of text.matchAll(way)) {
    const hit = words.pages.filter((p) => m[1].trim().startsWith(p.label)).sort((a, b) => b.label.length - a.label.length)[0];
    if (hit) pages.push(hit.id);
    else if (text.includes(`${words.settings} → `)) wrong.push(`"${m[0].trim()}" is no settings page`);
    rest = rest.replace(m[0], '');
  }
  if (rest.includes(words.myData)) wrong.push(`"${words.myData}" without the way there ("${words.settings} → ${words.myData}")`);
  return { pages, wrong };
}

function check(lang, texts = read(lang), about = ABOUT) {
  const all = read(lang);
  const words = {
    settings: all.get('circle.settings_home.title'), myData: all.get('circle.settings_home.my_data'),
    pages: [...groups, ...doors].map((g) => ({ id: g.id, label: all.get(g.labelKey) })).filter((p) => p.label),
  };
  words.pages.push({ id: 'feedback', label: 'Feedback' });   // the door's short name, as the bot says it
  const pageOf = (section) => groups.find((g) => g.sections.some((s) => s.id === section))?.id ?? doors.find((d) => d.id === section)?.id ?? null;
  const out = [];
  for (const [key, text] of texts) {
    if (LABELS.has(key) || ELSEWHERE.has(key)) continue;
    const { pages, wrong } = named(text, words);
    for (const w of wrong) out.push(`${lang} ${key}: ${w}`);
    const row = about[key];
    if (!row) { if (pages.length) out.push(`${lang} ${key}: names ${pages.join(', ')} but does not stand in ABOUT with its section`); continue; }
    for (const s of row.sections) {
      const page = pageOf(s);
      if (!page) out.push(`${lang} ${key}: no section "${s}" in the manifest's settingsGroups`);
      else if (!pages.includes(page)) out.push(`${lang} ${key}: "${s}" is on ${page}, the text names ${pages.join(', ') || 'no page'}`);
    }
    if (row.control && !text.includes(all.get(row.control))) out.push(`${lang} ${key}: does not say the control's own label "${all.get(row.control)}"`);
  }
  for (const key of Object.keys(about)) if (!texts.has(key)) out.push(`${lang} ${key}: in ABOUT, but no such text`);
  return out;
}

/** The help cards: each names the pages by the same labels; which section is meant, per card. */
const CARDS_ABOUT = {
  'principe.geenaccount': ['recovery-file'],
};
function cardTexts(lang) {
  const out = new Map();
  const walk = (node, at) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node[lang] === 'string') { out.set(at, node[lang]); return; }
    for (const [k, v] of Object.entries(node)) walk(v, k);
  };
  for (const v of Object.values(appCards)) walk(v, '');
  return out;
}

describe('a text that names a settings page names the page of its control', () => {
  for (const lang of ['en', 'nl']) {
    it(`the app's texts (${lang})`, () => { expect(check(lang)).toEqual([]); });
    it(`the help cards (${lang})`, () => {
      const texts = cardTexts(lang);
      expect(texts.size, 'the cards are read').toBeGreaterThan(5);
      const cards = new Map([...texts].filter(([k]) => CARDS_ABOUT[k]));
      expect(check(lang, cards, Object.fromEntries(Object.entries(CARDS_ABOUT).map(([k, sections]) => [k, { sections }])))).toEqual([]);
      // the other cards: every page they name exists, and none says My data without the way there
      const rest = new Map([...texts].filter(([k]) => !CARDS_ABOUT[k]));
      expect(check(lang, rest, {}).filter((l) => !l.includes('does not stand in ABOUT'))).toEqual([]);
    });
  }
  it('it fails on the texts as they were, and on a page that does not exist', () => {
    const was = new Map([
      ['circle.nearbyScreen.reach_not_shared_address', 'You can change that under My data.'],
      ['circle.enroll.body', 'Load it afterwards (Settings → Devices → Load a recovery file).'],
      ['circle.new.text', 'See Settings → Privacy.'],
      ['circle.other', 'Look in Settings → Recovery.'],
    ]);
    const about = { 'circle.nearbyScreen.reach_not_shared_address': ABOUT['circle.nearbyScreen.reach_not_shared_address'], 'circle.enroll.body': ABOUT['circle.enroll.body'] };
    const said = check('en', was, about).join('\n');
    expect(said).toContain('"address-sharing" is on connection, the text names no page');
    expect(said).toContain('"recovery-file" is on recovery, the text names devices');
    expect(said).toContain('"Settings → Privacy" is no settings page');
    expect(said).toContain('circle.other: names recovery but does not stand in ABOUT');
  });
});
