/**
 * THE LOOKS — three sets of colour values on one scale, Cool, Neutral and Warm (Neutral the standard), each in a light
 * and a dark form with the same names as the theme tokens (./theme.js). A look is picked whole, never mixed, so every
 * part stays readable in every look; light or dark stays its own, per-device choice (./themePref.js).
 *
 * The app brings no colour of its own: the one accent on a screen (accentInk: text buttons, links, the "+") is the
 * colour of the avatar in the header, one of eight, each in two forms: the first on a dark ground (and always on the
 * avatar itself), the second, darker one on a light ground. Red stays for what destroys.
 *
 * "Warmer in the evening" (a switch, on from the start): in the evening the look goes one step up the scale, Cool to
 * Neutral, Neutral to Warm, Warm stays; by the device's own clock, applied when the app opens or comes to the front.
 *
 * Pure and shared: the web's theme.css is generated from LOOKS (scripts/theme-css.mjs), the phone's theme context
 * resolves with `palette`; the introduction's look card paints `lookChoiceModel` on both shells.
 */
import { THEME, THEME_DARK } from './theme.js';
import { THEME_PREFS, normalizeThemePref } from './themePref.js';

export const LOOK_IDS = Object.freeze(['cool', 'neutral', 'warm']);
export const DEFAULT_LOOK = 'neutral';
/** The param keys: the look and the evening switch follow the person; the evening's hours are this device's. */
export const LOOK_PARAM_KEY = 'display.look';
export const LOOK_EVENING_PARAM_KEY = 'display.lookEvening';
export const EVENING_FROM_PARAM_KEY = 'display.eveningFrom';
export const EVENING_UNTIL_PARAM_KEY = 'display.eveningUntil';
export const DEFAULT_LOOK_EVENING = true;
export const EVENING_FROM = 19;   // the hour the evening starts, by the device's clock
export const EVENING_UNTIL = 6;   // the hour it ends, the next morning

export function normalizeLook(value) {
  return LOOK_IDS.includes(value) ? value : DEFAULT_LOOK;
}

/**
 * A look with no colour of its own (Cool, Neutral): its greys, and green, blue and amber as the text colour on paper2.
 * The accent falls back to the text colour until the person's own colour is known.
 */
function plainLook(v, shared) {
  const ink = v.ink;
  return {
    ink, inkSoft: v.inkSoft, paper: v.paper, paper2: v.paper2, line: v.line,
    accent: ink, accentContrast: v.accentContrast, accentInk: ink,
    card: v.card, meBg: v.paper2, botBg: v.card, botLine: v.line, consentBg: v.paper2,
    green: ink, greenBg: v.paper2, blue: ink, blueBg: v.paper2, amber: ink, amberBg: v.paper2,
    danger: shared.danger, dangerBg: shared.dangerBg, trackOff: v.trackOff, white: v.card,
    onTint: shared.onTint, scrim: shared.scrim, shadow: shared.shadow,
  };
}

const SHARED_LIGHT = { danger: '#b3261e', dangerBg: '#f6e4e2', onTint: '#101113', scrim: THEME.color.scrim, shadow: THEME.color.shadow };
const SHARED_DARK = { danger: '#f0897e', dangerBg: '#33201e', onTint: '#101113', scrim: THEME_DARK.color.scrim, shadow: THEME_DARK.color.shadow };

export const LOOKS = Object.freeze({
  cool: Object.freeze({
    light: Object.freeze(plainLook({ ink: '#10141a', inkSoft: '#56606d', paper: '#eff3f8', paper2: '#dfe6ee', line: '#cfd7e1', card: '#ffffff', accentContrast: '#ffffff', trackOff: '#bcc5d0' }, SHARED_LIGHT)),
    dark: Object.freeze(plainLook({ ink: '#eff2f6', inkSoft: '#959eac', paper: '#0d1117', paper2: '#222a35', line: '#2a313c', card: '#161b23', accentContrast: '#0d1117', trackOff: '#363f4c' }, SHARED_DARK)),
  }),
  neutral: Object.freeze({
    light: Object.freeze(plainLook({ ink: '#131313', inkSoft: '#5f5f5f', paper: '#f5f5f5', paper2: '#e7e7e7', line: '#d7d7d7', card: '#ffffff', accentContrast: '#ffffff', trackOff: '#c6c6c6' }, SHARED_LIGHT)),
    dark: Object.freeze(plainLook({ ink: '#f3f3f3', inkSoft: '#9c9c9c', paper: '#111111', paper2: '#272727', line: '#2e2e2e', card: '#1a1a1a', accentContrast: '#111111', trackOff: '#3c3c3c' }, SHARED_DARK)),
  }),
  // Warm is today's theme: its grounds, cream and greys, its green, blue and amber; only the terracotta has gone
  warm: Object.freeze({
    light: Object.freeze({ ...THEME.color, accentInk: THEME.color.ink }),
    dark: Object.freeze({ ...THEME_DARK.color, accentInk: THEME_DARK.color.ink }),
  }),
});

/** The seven colours a person (or persona) has (no grey since 2026-12-27: a grey face read as no colour): `avatar` on the avatar and as the accent on a dark ground, `onLight`
 *  as the accent on a light one. Each was measured against every ground of the three looks: 4.6 or more. */
export const PERSON_COLOURS = Object.freeze([
  { id: 'teal', avatar: '#7fb7a3', onLight: '#2a6b58' },
  { id: 'amber', avatar: '#e0b354', onLight: '#7e5b0c' },
  { id: 'coral', avatar: '#e58f7b', onLight: '#a8412a' },
  { id: 'blue', avatar: '#8fa8e0', onLight: '#3d5aa8' },
  { id: 'violet', avatar: '#c39ad6', onLight: '#7d4a9a' },
  { id: 'green', avatar: '#a3c66b', onLight: '#486a14' },
  { id: 'pink', avatar: '#e79ab8', onLight: '#b03a6b' },
].map((c) => Object.freeze(c)));

/**
 * The colour of a person or persona, by a stable hash of the id the avatar stands for (the persona's own address, so
 * a person's personas each get their own and nothing ties them together). Null without a seed.
 */
export function personColour(seed) {
  const s = String(seed ?? '');
  if (!s) return null;
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return PERSON_COLOURS[h % PERSON_COLOURS.length];
}

/** Whether `hour` (0-23, the device's clock) is in the evening, which runs from `from` past midnight to `until`. */
export function isEvening(hour, { from = EVENING_FROM, until = EVENING_UNTIL } = {}) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return false;
  return from > until ? (h >= from || h < until) : (h >= from && h < until);
}

/** The look that applies now: the chosen one, one step warmer in the evening when the switch is on. */
export function lookAt(look, { evening = DEFAULT_LOOK_EVENING, hour = new Date().getHours(), from, until } = {}) {
  const l = normalizeLook(look);
  if (!evening || !isEvening(hour, { from, until })) return l;
  const i = LOOK_IDS.indexOf(l);
  return LOOK_IDS[Math.min(i + 1, LOOK_IDS.length - 1)];
}

/** The colour values to paint with: the look's light or dark form, with the accent in the person's colour. */
export function palette({ look = DEFAULT_LOOK, dark = false, colour = null } = {}) {
  const base = LOOKS[normalizeLook(look)][dark ? 'dark' : 'light'];
  if (!colour) return base;
  return { ...base, accentInk: dark ? colour.avatar : colour.onLight };
}

/**
 * What the look choice shows (the introduction's card; later the Appearance page): the three looks with the chosen
 * one lit, the evening switch, and light or dark.
 */
export function lookChoiceModel({ look, evening, themePref } = {}) {
  const l = normalizeLook(look);
  const p = normalizeThemePref(themePref);
  return {
    looks: LOOK_IDS.map((id) => ({ id, labelKey: `circle.looks.${id}`, lit: id === l })),
    evening: { on: evening !== false, labelKey: 'circle.looks.evening', subKey: 'circle.looks.evening_sub' },
    modeKey: 'circle.looks.mode',
    modes: THEME_PREFS.map((id) => ({ id, labelKey: `circle.looks.mode_${id}`, lit: id === p })),
  };
}

/** The look settings as the register holds them (a missing or odd value gives the standard). */
export function lookSettingsFrom(getParamValue) {
  const get = (k) => { try { return getParamValue?.(k); } catch { return undefined; } };
  const hour = (v, d) => (Number.isInteger(v) && v >= 0 && v <= 23 ? v : d);
  return {
    look: normalizeLook(get(LOOK_PARAM_KEY)),
    evening: get(LOOK_EVENING_PARAM_KEY) !== false,
    from: hour(get(EVENING_FROM_PARAM_KEY), EVENING_FROM),
    until: hour(get(EVENING_UNTIL_PARAM_KEY), EVENING_UNTIL),
  };
}

/**
 * The seed of the header avatar's colour: the address of the self the header shows (each persona has its own; the
 * default persona's is the person's). Null while it is not known.
 * @param {Array<{id: string, webid?: string|null}>} held  this device's selves (`personasHere`)
 * @param {string} selfId  the self the header shows
 */
export function headerColourSeed(held, selfId = 'default') {
  const rows = Array.isArray(held) ? held : [];
  const row = rows.find((p) => p?.id === selfId) ?? rows.find((p) => p?.id === 'default');
  return row?.webid ?? null;
}

/**
 * The one decision both shells call when the app opens, comes to the front, or a setting changes: which look applies
 * now, light or dark, the person's colour, and the values to paint with.
 * @param {{ settings?: object, dark?: boolean, seed?: string|null, colourId?: string|null, hour?: number }} a
 */
export function lookNow({ settings = {}, dark = false, seed = null, colourId = null, hour = new Date().getHours() } = {}) {
  const look = lookAt(settings.look, { evening: settings.evening !== false, hour, from: settings.from, until: settings.until });
  // before the header's self is known, the colour painted last (the pre-boot cache) stands
  const colour = personColour(seed) ?? PERSON_COLOURS.find((c) => c.id === colourId) ?? null;
  return { look, dark: dark === true, colour, color: palette({ look, dark: dark === true, colour }) };
}
