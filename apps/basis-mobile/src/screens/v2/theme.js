/**
 * basis-mobile v2 — Onderling theme (RN).
 *
 * Derives from the canonical token object (apps/basis/src/v2/theme.js,
 * re-exported as THEME/THEME_DARK) so web + mobile share one source of truth.
 * The mobile theme IMPORTS the shared colour tokens (it does NOT duplicate the
 * hex values), so bot-bubble / consent tokens added to the shared source
 * (botBg / botLine / consentBg, light + dark) are available here for free.
 *
 * Reactive theme (2026-07-18): the display theme is now driven by a stored
 * preference (systeem / licht / donker) through the theme context
 * (./themeContext.js). This module keeps a LIVE `theme` singleton that
 * `applyTheme(pref, osScheme)` reassigns, plus `subscribeTheme` — mirroring the
 * subscribeLang idiom. `resolveTheme` is the pure pref→theme map (the decision
 * itself is the shared, off-platform-testable `resolveThemeName`).
 *
 * Every v2 screen reads the theme through `useTheme()` at render and builds its
 * styles with `makeStyles(theme)`, so a systeem/licht/donker flip repaints at once.
 * What stays light are NATIVE pieces the theme does not reach (`Alert`, the date
 * picker, a `Modal` without a themed backdrop) and the three pre-v2 onboarding
 * screens (docs/conventions/web-mobile-exceptions.md).
 *
 * Bulletin design: headings are bold SYSTEM sans (undefined fontFamily =
 * RN system default); Source Serif is gone with the linen theme.
 */
import { Appearance } from 'react-native';
import { THEME, resolveThemeName, lookNow } from '@onderling-app/basis';

const FONT = {
  serif:     undefined, // system sans — bulletin headings are bold sans
  serifBody: undefined,
  mono:      'monospace',
};

// the type scale, line heights, weights and avatar sizes are the shared ones (src/v2/theme.js): one edit, both shells
const wrap = (tokens) => ({
  color:   tokens.color,
  radius:  tokens.radius,
  space:   tokens.space,
  type:    THEME.type,
  leading: THEME.leading,
  weight:  THEME.weight,
  avatar:  THEME.avatar,
  font:    FONT,
});

/**
 * Pure: preference ('system'|'light'|'dark') + OS scheme + the look (settings from the register, the header avatar's
 * seed, the hour) → the wrapped theme. The look decision is the shared `lookNow` (apps/basis/src/v2/looks.js), the
 * same one web stamps from; without a look the standard look stands, accent in the text colour.
 */
export function resolveTheme(pref, osScheme, look = {}) {
  const dark = resolveThemeName(pref, osScheme) === 'dark';
  const now = lookNow({ settings: look.settings ?? {}, dark, seed: look.seed ?? null, colourId: look.colourId ?? null, hour: look.hour ?? new Date().getHours() });
  return { ...wrap({ color: now.color, radius: THEME.radius, space: THEME.space }), look: now.look, personColour: now.colour };
}

// Live singleton — reassigned by `applyTheme` so render-time readers and the
// theme context share one source. Boot value follows the OS scheme (Appearance
// is synchronous) until the stored preference hydrates.
const bootScheme = typeof Appearance?.getColorScheme === 'function' ? Appearance.getColorScheme() : 'light';
export let theme = resolveTheme('system', bootScheme);

const _themeListeners = new Set();
/** Subscribe to live theme changes. Returns an unsubscribe fn (mirrors subscribeLang). */
export function subscribeTheme(cb) { _themeListeners.add(cb); return () => _themeListeners.delete(cb); }

/** Reassign the live `theme` singleton from a preference + OS scheme; notify subscribers. */
export function applyTheme(pref, osScheme, look = {}) {
  theme = resolveTheme(pref, osScheme, look);
  for (const cb of _themeListeners) { try { cb(theme); } catch { /* ignore */ } }
  return theme;
}

export default theme;
