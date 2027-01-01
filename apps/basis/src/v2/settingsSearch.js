/**
 * "Find a setting" (Frits 2026-12-24 13:09): ONE search over what the manifest DECLARES as settings, which both shells
 * paint. On the settings home it searches the rows the home shows (`settingsHomeBands`: groups, the circles' door, the
 * other doors, Advanced with the developer switch) and each group's declared sections; inside a circle's settings it
 * searches the `settings` op's declared controls. It matches a row's name, the heading it stands under (its group, its
 * band) and its declared keywords (`keywordsKey`) or description (`hintKey`), in the current language, without regard
 * to case or accents. Each result says where it is, so choosing it opens that page with the row in view and marked.
 * Pure: no shell lists a setting by hand, and nothing here does either.
 */
import { settingsHomeFor, settingsHomeBands } from './settingsHome.js';
import { settingsControlsFromManifest } from './circleSettingsControls.js';
import { settingsSectionGroup } from './circleSettingsLayout.js';
import { translatorOr } from '../locales/translatorOr.js';

/** How long the found row stays marked after its page opens, in ms (both shells). */
export const SETTINGS_FOUND_MARK_MS = 1600;

/** Lower case, accents taken off: "Één Café" → "een cafe". */
export function foldForSearch(s) {
  return String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const wordsOf = (q) => foldForSearch(q).split(' ').filter(Boolean);

/**
 * How well an entry answers the query, or -1 when it does not: every word must occur in the entry's texts; a name that
 * starts with the query ranks first, then a word of the name that does, then a name holding all words, then the
 * keywords or the description, then the headings alone.
 */
function rankOf(entry, q, words, t) {
  const say = (key) => (key ? foldForSearch(t(key)) : '');
  const label = say(entry.labelKey);
  const extra = [say(entry.keywordsKey), say(entry.hintKey)].join(' ');
  const heads = entry.headKeys.map(say).join(' ');
  const all = `${label} ${extra} ${heads}`;
  if (!words.every((w) => all.includes(w))) return -1;
  if (label.startsWith(q)) return 0;
  if (` ${label}`.includes(` ${q}`)) return 1;
  if (words.every((w) => label.includes(w))) return 2;
  if (words.every((w) => `${label} ${extra}`.includes(w))) return 3;
  return 4;
}

function ranked(entries, query, t) {
  const words = wordsOf(query);
  if (!words.length) return null;
  const q = words.join(' ');
  return entries
    .map((e, i) => ({ e, i, r: rankOf(e, q, words, t) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e);
}

/**
 * The settings home's search.
 * @param {object} manifest
 * @param {string} query   what the person typed; empty (or only spaces) = no search
 * @param {{t: (key: string) => string, acts?: object}} opts
 *   t: the current language's translator; acts: the row acts the host gives, as for `settingsHomeBands`
 * @returns {null|Array<{id: string, opens: 'group'|'per-circle'|'advanced'|'door', labelKey: string, whereKey: string,
 *   row: {id: string, labelKey: string, opens: string, target?: object}, groupId: string|null, sectionId: string|null}>}
 *   null for an empty query (the home shows as it is); else the matches, best first. A result opens what its home row
 *   opens; a section's result opens its group's screen at `sectionId`. `whereKey` names the place it stands in.
 */
export function settingsSearch(manifest, query, { t, acts = {} } = {}) {
  if (!wordsOf(query).length) return null;
  const tr = translatorOr(t, 'settingsSearch.js');
  const groups = new Map(settingsHomeFor(manifest, { developer: !!acts.advanced }).groups.map((g) => [g.id, g]));
  const declared = new Map((Array.isArray(manifest?.settingsGroups) ? manifest.settingsGroups : []).map((g) => [g?.id, g]));
  const entries = [];
  for (const band of settingsHomeBands(manifest, acts)) {
    for (const row of band.rows) {
      const groupId = row.opens === 'group' ? row.id : null;
      entries.push({ id: row.id, opens: row.opens, labelKey: row.labelKey, whereKey: band.labelKey, row, groupId, sectionId: null,
        keywordsKey: declared.get(row.id)?.keywordsKey, hintKey: null, headKeys: [band.labelKey] });
      if (!groupId) continue;
      for (const s of declared.get(groupId)?.sections ?? []) {
        if (!s?.labelKey || !groups.get(groupId)?.sections.some((x) => x.id === s.id)) continue;
        entries.push({ id: `${groupId}/${s.id}`, opens: 'group', labelKey: s.labelKey, whereKey: row.labelKey, row, groupId, sectionId: s.id,
          keywordsKey: s.keywordsKey, hintKey: s.hintKey, headKeys: [row.labelKey, band.labelKey] });
      }
    }
  }
  // one result per place: a section named as its group (Notifications in Notifications) is the group's row
  const seen = new Set();
  return (ranked(entries, query, tr) ?? [])
    .filter((e) => { const k = `${e.groupId ?? e.id}|${foldForSearch(tr(e.labelKey))}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map(({ keywordsKey, hintKey, headKeys, ...r }) => r);   // eslint-disable-line no-unused-vars
}

/**
 * The search inside a circle's settings: the `settings` op's declared controls, by name and description.
 * @param {object} manifest
 * @param {string} query
 * @param {{t: (key: string) => string}} opts
 * @returns {null|Array<{id: string, labelKey: string, folded: boolean, whereKey: string}>}
 *   null for an empty query; `folded`: the control sits under the closed "Advanced" (the screen opens it first)
 */
export function circleSettingsSearch(manifest, query, { t } = {}) {
  if (!wordsOf(query).length) return null;
  const tr = translatorOr(t, 'settingsSearch.js');
  const entries = settingsControlsFromManifest(manifest).filter((c) => c?.labelKey).map((c) => {
    // where the row stands is the page's one layout (circleSettingsLayout.js): its group names the place
    const group = settingsSectionGroup(`control:${c.id}`);
    const folded = group?.folded === true;
    const whereKey = group?.labelKey ?? 'circle.settings.advanced';
    return { id: c.id, labelKey: c.labelKey, folded, whereKey, keywordsKey: c.keywordsKey, hintKey: c.hintKey, headKeys: [whereKey] };
  });
  return ranked(entries, query, tr).map(({ keywordsKey, hintKey, headKeys, ...r }) => r);   // eslint-disable-line no-unused-vars
}
