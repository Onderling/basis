/**
 * HOW THE APP LOOKS, CHANGED THROUGH ONE OP. `setAppearance` (./paramsManifest.js) sets the look (Cool, Neutral, Warm),
 * light or dark, and the evening step; the controls in Settings, the introduction's look card, the slash command and
 * the person's own assistant all call it, so there is one way in and one check.
 *
 * It keeps nothing itself: the three values live in the parameter register (`display.look`, `display.theme`,
 * `display.lookEvening`). The register does not compare a value with its choices, so this does, BEFORE anything is
 * written: a value it does not know changes nothing. The answer carries what stood there (`was`), so undoing is the same
 * op with those values.
 *
 * A look is picked whole (./looks.js), so there is no free colour: a line that asks for green is answered with what
 * there is.
 */
import { LOOK_IDS, LOOK_PARAM_KEY, LOOK_EVENING_PARAM_KEY, normalizeLook } from './looks.js';
import { THEME_PREFS, normalizeThemePref } from './themePref.js';

export const APPEARANCE_OP = 'setAppearance';
export const THEME_PARAM_KEY = 'display.theme';
export const EVENING_VALUES = Object.freeze(['on', 'off']);

/** The op's fields: the parameter each writes, the values it takes, and how the register holds them. */
const FIELDS = Object.freeze({
  look:    { key: LOOK_PARAM_KEY,         of: LOOK_IDS,       toParam: (v) => v,          fromParam: normalizeLook },
  mode:    { key: THEME_PARAM_KEY,        of: THEME_PREFS,    toParam: (v) => v,          fromParam: normalizeThemePref },
  evening: { key: LOOK_EVENING_PARAM_KEY, of: EVENING_VALUES, toParam: (v) => v === 'on', fromParam: (v) => (v === false ? 'off' : 'on') },
});

/** The parameters that decide how the app looks: a shell paints again when one of them is set. */
export const APPEARANCE_PARAM_KEYS = Object.freeze(Object.values(FIELDS).map((f) => f.key));

/** What a person may type after the command, in either language (read, never shown). */
const TYPED = Object.freeze({
  koel: { look: 'cool' }, cool: { look: 'cool' },
  neutraal: { look: 'neutral' }, neutral: { look: 'neutral' },
  warm: { look: 'warm' },
  licht: { mode: 'light' }, light: { mode: 'light' },
  donker: { mode: 'dark' }, dark: { mode: 'dark' },
  systeem: { mode: 'system' }, system: { mode: 'system' }, apparaat: { mode: 'system' }, device: { mode: 'system' },
});
const EVENING_WORDS = new Set(['avond', 'evening']);
const ON_OFF = Object.freeze({ aan: 'on', on: 'on', uit: 'off', off: 'off' });

/**
 * The typed words as the op's fields: "warm donker", "avond uit". A word it does not know comes back as `unknown`.
 * @param {string} line
 */
export function readAppearanceWords(line) {
  const out = {};
  const words = String(line ?? '').toLowerCase().split(/[\s,]+/u).filter(Boolean);
  for (let i = 0; i < words.length; i += 1) {
    if (EVENING_WORDS.has(words[i]) && ON_OFF[words[i + 1]]) { out.evening = ON_OFF[words[i + 1]]; i += 1; continue; }
    const hit = Object.hasOwn(TYPED, words[i]) ? TYPED[words[i]] : null;
    if (!hit) return { unknown: words[i] };
    Object.assign(out, hit);
  }
  return out;
}

/** How the app looks now, in the op's own fields. */
export function appearanceNow(getParamValue) {
  return Object.fromEntries(Object.entries(FIELDS).map(([name, f]) => [name, f.fromParam(getParamValue(f.key))]));
}

/**
 * The op. With no field given it changes nothing and answers how it stands.
 * @param {{look?: string, mode?: string, evening?: string, _match?: string}} args  `_match`: the slash command's words
 * @param {{get: (key: string) => *, set: (key: string, value: *) => Promise<{ok?: boolean, error?: *}>}} io
 * @returns {Promise<{ok: boolean, appearance?: object, was?: object|null, error?: string, value?: string}>}
 *   `was`: only the fields that changed, as they stood; null when nothing changed
 */
export async function setAppearance(args = {}, { get, set }) {
  const typed = typeof args._match === 'string' ? readAppearanceWords(args._match) : {};
  if (typed.unknown) return { ok: false, error: 'appearance-unknown', value: typed.unknown };
  const asked = { ...typed };
  for (const name of Object.keys(FIELDS)) if (args[name] != null && args[name] !== '') asked[name] = args[name];
  for (const [name, value] of Object.entries(asked)) {
    if (!FIELDS[name].of.includes(value)) return { ok: false, error: 'appearance-unknown', value: String(value) };
  }
  const before = appearanceNow(get);
  const changes = Object.entries(asked).filter(([name, value]) => before[name] !== value);
  const put = (name, value) => set(FIELDS[name].key, FIELDS[name].toParam(value));
  const done = [];
  for (const [name, value] of changes) {
    done.push(name);
    const r = await Promise.resolve(put(name, value)).catch((err) => ({ ok: false, error: err?.message ?? String(err) }));
    if (r?.ok === false) {
      // half a change is not what was asked: what was set goes back
      for (const back of done) await Promise.resolve(put(back, before[back])).catch(() => {});
      return { ok: false, error: typeof r.error === 'string' ? r.error : 'appearance-not-saved' };
    }
  }
  return {
    ok: true,
    appearance: appearanceNow(get),
    was: changes.length ? Object.fromEntries(changes.map(([name]) => [name, before[name]])) : null,
  };
}

/**
 * What a person reads after the op: how it looks now, or, for a word it does not know, what there is to choose. Null for
 * anything that is not this op's answer.
 * @param {object} result  @param {{t: Function}} o
 */
export function appearanceWords(result, { t }) {
  const label = (id) => t(`circle.looks.${id}`);
  if (result?.error === 'appearance-unknown') {
    return t('circle.looks.said_unknown', {
      value: result.value ?? '', looks: LOOK_IDS.map(label).join(', '), modes: THEME_PREFS.map((id) => label(`mode_${id}`)).join(', '),
    });
  }
  const a = result?.appearance;
  if (!a) return null;
  return t(result.was ? 'circle.looks.said_changed' : 'circle.looks.said_now', {
    look: label(a.look), mode: label(`mode_${a.mode}`), evening: t(`circle.looks.said_evening_${a.evening}`),
  });
}
