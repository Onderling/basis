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

/**
 * A menu is the window with rows in it (a circle's "⋯", the composer's "+", a circle's long-press menu). A menu row:
 * its words and an optional grey line, then
 *   - "›" when a tap opens a place (`opens`), nothing for an act done in place;
 *   - the danger colour for an act that destroys (`danger`: Leave);
 *   - grey and not pressable while it cannot be used yet (`disabled`), its grey line saying why (`reason`);
 *   - an optional text button of its own after the words (`pin`: the composer's "Pin to +"), dropped without words or
 *     an act, and on a row that cannot be used.
 * `tone` names the words' colour: 'ink', 'danger' (the theme's danger) or 'off' (inkSoft).
 * @param {{ label?: string, sub?: string|null, opens?: boolean, danger?: boolean, disabled?: boolean, reason?: string|null,
 *   pin?: { label?: string, onPin?: Function }|null }} [r]
 */
export function menuRowParts({ label = '', sub = null, opens = false, danger = false, disabled = false, reason = null, pin = null } = {}) {
  const off = disabled === true;
  const p = !off && pin && String(pin.label ?? '').trim() && typeof pin.onPin === 'function' ? { label: String(pin.label).trim(), onPin: pin.onPin } : null;
  return {
    label: String(label ?? ''),
    sub: (off && reason) ? reason : (sub || null),
    mark: opens && !off ? ROW_OPENS_MARK : null,
    tone: off ? 'off' : (danger ? 'danger' : 'ink'),
    live: !off,
    pin: p,
  };
}
/** The theme colour of a menu row's words, by its `tone`. */
export const MENU_ROW_TONE = Object.freeze({ ink: 'ink', danger: 'danger', off: 'inkSoft' });

/** A section label: small grey capitals. */
export const SECTION_LABEL_LOOK = Object.freeze({ fg: 'inkSoft', size: 11, weight: '700', upper: true, spacing: 0.6 });
/** An empty place says so in grey upright letters: no italics, no dash. */
export const EMPTY_LINE_LOOK = Object.freeze({ fg: 'inkSoft', size: 14, italic: false });

/**
 * The fifth part: a short choice among a few ("System · Light · Dark", "Nederlands · English"): two to SHORT_CHOICE_MAX
 * choices of one or two words, side by side in ONE row of equal parts inside one outline, in the app's own letter (never
 * the typewriter one), the chosen part filled in the primary's colours. A longer choice, or one that needs a sentence, is
 * a list with a round mark per row (a row opening its list: OpenRow / openRow). Every value names a theme token: web
 * reads the `--pick-*` properties scripts/theme-css.mjs writes from this object, the phone partStyles.js `pick`.
 */
export const SHORT_CHOICE_MAX = 4;
export const SHORT_CHOICE_LOOK = Object.freeze({
  shape: 'segments',
  // the outline around the row, and the room under it
  box: Object.freeze({ radius: 'pill', border: 'line', gap: 'sm' }),
  // one part: its letter and its room
  one: Object.freeze({ size: 'small', weight: 'medium', padY: 'sm', padX: 'md' }),
  on: Object.freeze({ bg: 'accent', fg: 'accentContrast' }),
  off: Object.freeze({ fg: 'ink' }),
});

/**
 * The page header every settings sub-page wears (and a circle's: "‹ Circles"): the way back on its own line ABOVE the
 * title, always "‹" and the name of the page it returns to, small and grey; the title under it in every screen's title
 * size. Token names only, as the other looks: web `--page-header-*` (theme-css.mjs), the phone partStyles.js `header`.
 */
export const PAGE_HEADER_LOOK = Object.freeze({
  box: Object.freeze({ padY: 'sm', gap: 'xs', between: 'md' }),
  back: Object.freeze({ size: 'small', weight: 'regular', fg: 'inkSoft', padY: 'xs' }),
  title: Object.freeze({ size: 'title', weight: 'bold', fg: 'ink', gap: 'md' }),
});
/**
 * A fold: a group of rows behind one line that opens it, closed until the person opens it ("Lists · 3 of 3"). The line
 * says what is inside and a short count, in the settings' row letter; the mark says whether it is open. Token names
 * only: web reads `--fold-*` (theme-css.mjs), the phone partStyles.js `fold`.
 */
export const FOLD_MARK = Object.freeze({ closed: '▸', open: '▾' });
export const FOLD_LOOK = Object.freeze({
  head: Object.freeze({ size: 'body', weight: 'medium', fg: 'ink', padY: 'sm', gap: 'sm' }),
  mark: Object.freeze({ fg: 'inkSoft' }),
  body: Object.freeze({ padX: 'md', gap: 'xs' }),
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

/** A back link's words: the mark, then the name of the place it returns to ("‹ Circles", "‹ Club Zuid"). */
export function backText(place) {
  return `${BACK_MARK} ${String(place ?? '').trim()}`;
}

/**
 * The header's parts, from what a screen hands it: an optional back link (named for the place it returns to), the
 * title on one line, and at most one button. A back link without a label, or a button without words or an act, is
 * dropped rather than painted empty. A button whose words are a mark ("⋯") carries `a11yLabel`, the words a screen
 * reader says for it.
 * @param {{ back?: { label?: string, onBack?: Function }|null, title?: string, button?: { label?: string, onPress?: Function, variant?: string, a11yLabel?: string }|null }} [p]
 */
export function headerParts({ back = null, title = '', button = null } = {}) {
  const b = back && String(back.label ?? '').trim() && typeof back.onBack === 'function' ? { label: String(back.label).trim(), onBack: back.onBack } : null;
  const btn = button && String(button.label ?? '').trim() && typeof button.onPress === 'function'
    ? { label: String(button.label).trim(), onPress: button.onPress, variant: button.variant ?? 'primary',
      a11yLabel: String(button.a11yLabel ?? '').trim() || String(button.label).trim() } : null;
  return { back: b, title: String(title ?? ''), button: btn };
}

/**
 * THE TAB HEAD: the top line of every tab (Today, Circles, Contacts, Nearby). The persona button and the settings gear
 * beside it stand fixed top-right on every tab (`TAB_HEAD_PLACE`, in pixels from the safe top and the right edge); the
 * tab's title and its one button ("+ Add") stand on THAT line, so nothing moves when the person changes tab (Frits
 * 2026-12-30: the three sat in slightly different places per tab). Every tab paints this one part (web `paintTabHead`,
 * the phone `TabHead`); a tab that paints its own title line is what fitness/tabHeadShared.test.js refuses.
 * `reserve` is the room the line keeps free on its right for the two fixed buttons. Web reads `--tab-head-*`
 * (theme-css.mjs), the phone partStyles.js `tabHead`.
 */
export const TAB_HEAD_PLACE = Object.freeze({ top: 8, right: 12, button: 34, gap: 6 });
const TAB_HEAD_ROOM = 8;   // between the tab's own button and the gear
export const TAB_HEAD_LOOK = Object.freeze({
  box: Object.freeze({
    top: TAB_HEAD_PLACE.top,
    right: TAB_HEAD_PLACE.right,
    height: TAB_HEAD_PLACE.button,
    buttonGap: TAB_HEAD_PLACE.gap,
    reserve: TAB_HEAD_PLACE.right + 2 * TAB_HEAD_PLACE.button + TAB_HEAD_PLACE.gap + TAB_HEAD_ROOM,
    // the web page's own top room (.circle-page), which the tab head steps back over to stand on the buttons' line
    pageTop: 18,
    gap: 'md',
    between: 'md',
  }),
  title: Object.freeze({ size: 'title', weight: 'bold', fg: 'ink' }),
});

/**
 * The tab head's parts: the title on one line and at most one button, always quiet (the header's rule, `headerParts`,
 * without a back link: a tab is a place of its own, it returns nowhere).
 * @param {{ title?: string, button?: { label?: string, onPress?: Function, a11yLabel?: string }|null }} [p]
 */
export function tabHeadParts({ title = '', button = null } = {}) {
  const p = headerParts({ title, button: button ? { ...button, variant: 'quiet' } : null });
  return { title: p.title, button: p.button };
}

/**
 * The tab bar's words at a large OS text size: they grow with it only this far (a cap on that part's scaling), stay
 * on one line and shrink to fit rather than break mid-word. The rest of the app follows the OS size fully.
 */
export const TAB_LABEL_LOOK = Object.freeze({ maxScale: 1.3, lines: 1, minScale: 0.75 });

/**
 * A circle's tabs, the row under its title (Chat, Noticeboard, Lists, Tasks, Members): ordinary letters, never capitals;
 * each word on one line and never shrunk. While the tabs fit they share the row; when they do not (five tabs at a large
 * OS text size) the row scrolls sideways, so a word is never cut, wrapped or made smaller.
 */
export const CIRCLE_TABS_LOOK = Object.freeze({ upper: false, lines: 1, shrink: false, overflow: 'scroll-sideways' });

/**
 * A line in a circle's chat (the filled chat): the bubble holds only what was said; who can read it, how far it got
 * and when stand in ONE small grey line under it (`foot`, never pills); the small avatar (`face`) stands beside what
 * someone else said; a file is its name and its kind in words (`file`). Every value names a theme token (theme.js:
 * radius, space, type, weight, leading, avatar, color), so the chat's look is changed HERE, once, for both shells:
 * web reads it as the `--chat-*` custom properties scripts/theme-css.mjs writes from this object, the phone through
 * partStyles.js. What goes on the line is the projection in chatLine.js; this is only how it looks.
 */
export const CHAT_LINE_LOOK = Object.freeze({
  // the list of lines: the room between one line and the next
  list: Object.freeze({ between: 'md' }),
  // the frame around what was said: mine a grey without an edge, someone else's a card with an edge
  bubble: Object.freeze({ radius: 'lg', padY: 'sm', padX: 'md', size: 'body', leading: 'body', fg: 'ink',
    mineBg: 'meBg', otherBg: 'botBg', otherBorder: 'botLine', maxWidthPct: 80 }),
  // who said it, at the top of someone else's bubble
  sender: Object.freeze({ size: 'meta', fg: 'inkSoft', weight: 'medium', gap: 'xs' }),
  // the one grey line under the bubble; its parts are joined by `join`
  foot: Object.freeze({ size: 'meta', fg: 'inkSoft', gap: 'xs', join: '·' }),
  // the avatar: an initial on the person's own colour (looks.js), a hairline ring for a light ground; as big as the
  // composer's send and attach buttons (the one `box.control` token)
  face: Object.freeze({ box: 'control', radius: 'pill', fg: 'onTint', textSize: 'body', weight: 'bold', ring: 'line', gap: 'sm' }),
  // a file in a bubble: a picture's thumbnail, then its name, then what it is in words
  file: Object.freeze({ nameWeight: 'bold', kindSize: 'small', kindFg: 'inkSoft', radius: 'md', gap: 'xs' }),
  // the "⋯" on someone else's line that opens its menu (web; the phone opens the same menu by a long press or an
  // accessibility action)
  more: Object.freeze({ size: 'lead', fg: 'inkSoft', padX: 'xs', radius: 'sm' }),
  // the day between lines ("Today"): small grey upright letters, ordinary case
  day: Object.freeze({ size: 'meta', fg: 'inkSoft', padY: 'sm' }),
});

/**
 * "Find a setting" (the search over the declared settings, src/v2/settingsSearch.js): the field at the top of the
 * settings home and of a circle's settings, the quiet line when nothing is found, and the brief mark on the row a
 * result opens. Every value names a theme token, as CHAT_LINE_LOOK does: web reads the `--settings-search-*`
 * properties scripts/theme-css.mjs writes from this object, the phone `settingsSearchStyles` (partStyles.js).
 */
export const SETTINGS_SEARCH_LOOK = Object.freeze({
  field: Object.freeze({ size: 'body', fg: 'ink', bg: 'card', border: 'line', radius: 'md', padY: 'sm', padX: 'md', gap: 'md' }),
  none: Object.freeze({ size: 'small', fg: 'inkSoft', padY: 'md' }),
  found: Object.freeze({ bg: 'paper2', radius: 'sm' }),
});

/**
 * The person's own editor ("Name and personas": the general facts, the personas, what each circle sees), as ordinary
 * cards: each part under a section label (SECTION_LABEL_LOOK), in a card of rows. The old bulletin look (a heavy ink
 * frame, mono capitals, a rust tag) went on 2026-12-24 (the design's choice of 2026-12-23). Every value names a theme
 * token, so this look is changed HERE once for both shells: web reads it as the `--persona-*` custom properties
 * scripts/theme-css.mjs writes, the phone through partStyles.js (`personaCardStyles`).
 */
export const PERSONA_CARD_LOOK = Object.freeze({
  // the room between one part (label + card) and the next
  list: Object.freeze({ between: 'xl', gap: 'sm' }),
  // the card: the theme's card colour, a hairline edge, round corners
  card: Object.freeze({ bg: 'card', border: 'line', radius: 'lg', padY: 'sm', padX: 'md', gap: 'sm' }),
  // a row in a card: what it is (grey), then its value
  row: Object.freeze({ padY: 'sm', gap: 'md', border: 'line' }),
  key: Object.freeze({ size: 'small', fg: 'inkSoft', weight: 'regular' }),
  value: Object.freeze({ size: 'body', fg: 'ink', weight: 'medium', unsetFg: 'inkSoft' }),
  // a persona's name on its card
  name: Object.freeze({ size: 'body', fg: 'ink', weight: 'bold' }),
  // a grey line under a row (the coarseness in words, a hint)
  hint: Object.freeze({ size: 'meta', fg: 'inkSoft' }),
  // a tag a person added or a label on an offering, taken off by its own ✕
  chip: Object.freeze({ radius: 'pill', padY: 'xs', padX: 'sm', size: 'small', fg: 'ink', border: 'line', gap: 'xs' }),
  // a choice among a few inside a row (who may write first, how far the "+" goes, the matching modes)
  choice: Object.freeze({ radius: 'md', padY: 'sm', padX: 'md', size: 'small', fg: 'ink', border: 'line', onBorder: 'ink' }),
  // a field in a card
  field: Object.freeze({ radius: 'md', padY: 'sm', padX: 'md', size: 'small', fg: 'ink', bg: 'paper', border: 'line' }),
});
