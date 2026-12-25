/**
 * THE SHARED PARTS a screen is painted from: the primary button, the header, the window, the section label, the row
 * that opens something and the empty line. What each part IS, and how a window closes, is said here once. Web paints
 * the parts in web/v2/uiParts.js with the `.cc-*` rules of web/v2/circle.css; the phone paints them in its screens/v2
 * parts (ScreenHeader, PartWindow, SectionLabel, OpenRow, EmptyLine) with partStyles.js. Both read the colours from
 * the shared theme only (theme.js); a look names a theme colour, never a colour of its own.
 *
 * A screen that paints its own header, window or "›" row is what `lint-ui-parts` counts (baseline today, only down).
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/**
 * The buttons' looks, by kind (`BUTTON_VARIANTS`, buttonVariants.js), as theme colour names. Every kind has one shape,
 * round. The primary is the theme's `accent` (cream in the dark theme, ink in the light one) with `accentContrast` on
 * it, as theme.js says ("primary buttons, active state"); `accentInk` (terracotta) is for text and the "+" only.
 */
export const BUTTON_LOOK = Object.freeze({
  shape: 'pill',
  primary: Object.freeze({ bg: 'accent', fg: 'accentContrast', border: null }),
  quiet: Object.freeze({ bg: null, fg: 'ink', border: 'ink' }),
  danger: Object.freeze({ bg: 'danger', fg: 'accentContrast', border: null }),
  ghost: Object.freeze({ bg: null, fg: 'inkSoft', border: null }),
});

/** The mark a row ends in when a tap opens something, and the one the header's back link starts with. */
export const ROW_OPENS_MARK = '›';
export const BACK_MARK = '‹';
/** The window's close mark (its words for a screen reader come from the caller's locale). */
export const CLOSE_MARK = '✕';

/** A section label: small grey capitals. */
export const SECTION_LABEL_LOOK = Object.freeze({ fg: 'inkSoft', size: 11, weight: '700', upper: true, spacing: 0.6 });
/** An empty place says so in grey upright letters: no italics, no dash. */
export const EMPTY_LINE_LOOK = Object.freeze({ fg: 'inkSoft', size: 14, italic: false });

/**
 * The fifth part: a short choice among a few ("Today · 3 days · This week"), a row of small round shapes with the
 * chosen one filled, inside a row of a window. Only for a choice of two to SHORT_CHOICE_MAX options; a longer choice is
 * a row that opens its list (OpenRow / openRow). The chosen shape wears the primary's colours, the others a line.
 */
export const SHORT_CHOICE_MAX = 5;
export const SHORT_CHOICE_LOOK = Object.freeze({
  shape: 'pill',
  on: Object.freeze({ bg: 'accent', fg: 'accentContrast', border: 'accent' }),
  off: Object.freeze({ bg: null, fg: 'ink', border: 'line' }),
});
/** Whether these options are a short choice (two to SHORT_CHOICE_MAX of them). */
export function isShortChoice(options) {
  return Array.isArray(options) && options.length >= 2 && options.length <= SHORT_CHOICE_MAX;
}

/** The four ways a window closes, on both shells: its ✕, a touch outside it, the back key (Escape on web), a swipe down. */
export const WINDOW_CLOSES_BY = Object.freeze(['close-mark', 'outside', 'back', 'swipe-down']);

/** How far a downward swipe on a window travels before it closes the window, in pixels. */
export const WINDOW_SWIPE_CLOSE_PX = param({ key: 'ui.window.swipeClosePx', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 80 });
/** A quick flick closes it sooner: at least this speed downward (pixels per millisecond), over a short way. */
export const WINDOW_FLICK_CLOSE_SPEED = param({ key: 'ui.window.flickCloseSpeed', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 0.8 });
const FLICK_MIN_PX = 20;

/**
 * Whether a swipe on a window closes it: down far enough, or a quick flick down. `dy` is how far it moved down
 * (pixels), `vy` its speed down at release (pixels per millisecond); a swipe up never closes.
 */
export function swipeCloses({ dy = 0, vy = 0 } = {}) {
  const down = Number(dy) || 0;
  const speed = Number(vy) || 0;
  if (down >= WINDOW_SWIPE_CLOSE_PX) return true;
  return down >= FLICK_MIN_PX && speed >= WINDOW_FLICK_CLOSE_SPEED;
}

/**
 * The header's parts, from what a screen hands it: an optional back link (named for the place it returns to), the
 * title on one line, and at most one button. A back link without a label, or a button without words or an act, is
 * dropped rather than painted empty.
 * @param {{ back?: { label?: string, onBack?: Function }|null, title?: string, button?: { label?: string, onPress?: Function, variant?: string }|null }} [p]
 */
export function headerParts({ back = null, title = '', button = null } = {}) {
  const b = back && String(back.label ?? '').trim() && typeof back.onBack === 'function' ? { label: String(back.label).trim(), onBack: back.onBack } : null;
  const btn = button && String(button.label ?? '').trim() && typeof button.onPress === 'function'
    ? { label: String(button.label).trim(), onPress: button.onPress, variant: button.variant ?? 'primary' } : null;
  return { back: b, title: String(title ?? ''), button: btn };
}

/**
 * The tab bar's words at a large OS text size: they grow with it only this far (a cap on that part's scaling), stay
 * on one line and shrink to fit rather than break mid-word. The rest of the app follows the OS size fully.
 */
export const TAB_LABEL_LOOK = Object.freeze({ maxScale: 1.3, lines: 1, minScale: 0.75 });
