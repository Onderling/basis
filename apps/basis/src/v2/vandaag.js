/**
 * VANDAAG — the home: the person's own pages (the screen book), opened on one page of a few capped blocks of what
 * matters today. Both shells seed the same first page from here, once, when the book is still empty: the coming week's
 * appointments across every circle, the person's own open tasks, and the circles with news.
 *
 * The seed is the first-run default, not an edit: it is written straight into the book (not through the screen ops),
 * so it is not in the history and an undo never takes it away; every change after it goes through the ops.
 */
import { addScreen, updateScreen, setActiveScreen, getActiveScreen } from './userScreens.js';
import { addBlock, BLOCK_DESCRIPTORS, blockTypesFor } from './circleRecipe.js';
import { carriesLabels, parseLabels } from './itemLabels.js';
import { PLANNED_HORIZON_DAYS } from './plannedForMe.js';
import { isShortChoice } from './uiParts.js';

/** The first page's blocks, in order: what is on today, what is mine to do, where something is new. */
export const VANDAAG_DEFAULT_BLOCKS = Object.freeze([
  // the first steps (handle · what Basis is · begin): the cards go as each is done, then the block shows nothing
  Object.freeze({ type: 'onboarding', config: Object.freeze({}) }),
  // the week ahead across every circle and my own: Gepland's twin when opened whole ("meer"), by the same window
  Object.freeze({ type: 'calendar', config: Object.freeze({ horizonDays: PLANNED_HORIZON_DAYS, limit: 5 }) }),
  Object.freeze({ type: 'tasks', config: Object.freeze({ scope: 'assigned-to-me', limit: 5 }) }),
  Object.freeze({ type: 'circlesUnread', config: Object.freeze({ limit: 5 }) }),
]);

/**
 * The book, seeded with the first Vandaag page when it has none.
 * @param {object} a
 * @param {{get: Function, update: Function}} a.store   the shell's screen book store
 * @param {(key: string) => string} a.t
 * @returns {Promise<object>} the book
 */
export async function ensureVandaagBook({ store, t }) {
  const book = await store.get();
  if (book.screens.length > 0) return book;
  await store.update((cur) => {
    let next = addScreen(cur, t('circle.screens.vandaag_page'));
    const id = next.screens[next.screens.length - 1].id;
    for (const b of VANDAAG_DEFAULT_BLOCKS) next = updateScreen(next, id, (s) => addBlock(s, b.type, { ...b.config }));
    return setActiveScreen(next, id);
  });
  // the book as STORED, never the one meant to be: a seed whose save did not land would be painted while the waist's own
  // store (the screen ops) holds no page, and every page op answers no-such-page (the phone, first start after a
  // restore). Not stored: nothing painted, and the next look seeds again.
  return store.get();
}

/** How many rows a block opened whole shows ("meer"). */
export const EXPANDED_LIMIT = 100;

/**
 * One block of a page, opened whole: the page with only that block, its cap lifted. Both shells paint "meer" with it.
 * @param {object} screen   a page of the book
 * @param {string} blockId
 * @returns {object|null}   a page to materialize, or null when the block is not on it
 */
export function expandedPage(screen, blockId) {
  const block = (screen?.blocks ?? []).find((b) => b.id === blockId);
  if (!block) return null;
  // whole: the cap lifted, and no date window (a notes block's "recent" is the page's; opened, it is every note)
  return { ...screen, blocks: [{ ...block, config: { ...(block.config ?? {}), limit: EXPANDED_LIMIT, ...(block.type === 'notes' ? { withinDays: 0 } : {}) } }] };
}

/**
 * The horizon presets a calendar block offers ("pas aan"): today · 3 days · this week · this month. The time ranges
 * speak ONE label set (`range_*`): the "within" presets below are these same words, plus "any time".
 */
export const HORIZON_PRESETS = Object.freeze([
  Object.freeze({ value: 1, labelKey: 'circle.vandaag.range_today' }),
  Object.freeze({ value: 3, labelKey: 'circle.vandaag.range_3days' }),
  Object.freeze({ value: 7, labelKey: 'circle.vandaag.range_week' }),
  Object.freeze({ value: 30, labelKey: 'circle.vandaag.range_month' }),
]);
/** The caps a block offers. */
export const LIMIT_PRESETS = Object.freeze([3, 5, 10]);
/** The relative-date presets ("within"): any time, then the horizon's own ranges. */
export const WITHIN_PRESETS = Object.freeze([
  Object.freeze({ value: 0, labelKey: 'circle.vandaag.range_any' }),
  ...HORIZON_PRESETS,
]);
/** The heading over each control in the customise sheet, so a row of chips says what it sets. */
export const CONTROL_TITLES = Object.freeze({
  horizonDays: 'circle.vandaag.control_horizon',
  scope:       'circle.vandaag.control_scope',
  limit:       'circle.vandaag.control_limit',
  circleIds:   'circle.vandaag.circles_title',
  labels:      'circle.vandaag.labels_title',
  withinDays:  'circle.vandaag.control_within',
  circleId:    'circle.vandaag.control_circle',
});
/** The blocks that show circles' contents, so may narrow to some of the page's circles. */
const CIRCLE_AWARE = new Set(['noticeboard', 'calendar', 'tasks', 'notes', 'circlesUnread']);
const SCOPE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'assigned-to-me', labelKey: 'circle.vandaag.scope_mine' }),
  Object.freeze({ value: 'all', labelKey: 'circle.vandaag.scope_all' }),
]);

/**
 * "PAS AAN" — what the customise sheet shows for the active page, the same on both shells (they only paint it): its
 * blocks in order with the controls each block's config takes, the blocks that can be added (the block table's own,
 * for the person's pages, with their sentence), and the page acts. Every control is a screen op (`controlOp`).
 * @param {object} book
 * @returns {object|null}
 */
export function customiseModel(book, { circles = [] } = {}) {
  const page = getActiveScreen(book);
  if (!page) return null;
  const blocks = page.blocks ?? [];
  // the circles a block may narrow to: the page's own (all the person's, unless the page picked some)
  const pageCircles = (Array.isArray(page.circleFilter) && page.circleFilter.length
    ? circles.filter((c) => page.circleFilter.includes(c.id)) : circles)
    .filter((c) => c?.id).map((c) => ({ value: c.id, label: c.name ?? c.id }));
  const screens = book.screens ?? [];
  // the page's own circles (screen-set-circles): a row on every page but the first, the person's Today, which shows all
  const allCircles = circles.filter((c) => c?.id).map((c) => ({ value: c.id, label: c.name ?? c.id }));
  const pageCircleIds = Array.isArray(page.circleFilter) ? page.circleFilter : [];
  return {
    pageId: page.id,
    pageName: page.name ?? '',
    canRemovePage: screens.length > 1,
    // the pages as the window's tabs, the same as on Today itself; "+ New page" is the last one
    pages: screens.map((s) => ({ id: s.id, name: s.name ?? '', active: s.id === page.id })),
    pageCircles: screens[0]?.id !== page.id && allCircles.length > 1 ? { value: pageCircleIds, options: allCircles } : null,
    blocks: blocks.map((b, i) => {
      const cfg = b.config ?? {};
      const controls = [];
      if (b.type === 'calendar') controls.push({ kind: 'horizonDays', value: cfg.horizonDays ?? 14, options: HORIZON_PRESETS });
      if (b.type === 'tasks') controls.push({ kind: 'scope', value: cfg.scope ?? 'assigned-to-me', options: SCOPE_OPTIONS });
      // the lists block shows ONE circle's lists: which circle
      if (b.type === 'lists') controls.push({ kind: 'circleId', value: cfg.circleId ?? null, options: pageCircles, pickKey: 'circle.vandaag.circle_pick' });
      if ('limit' in cfg) controls.push({ kind: 'limit', value: cfg.limit, options: LIMIT_PRESETS.map((n) => ({ value: n, labelKey: 'circle.vandaag.limit_n', params: { n } })) });
      // the filters (Frits: "filters like labels and (relative) dates"): the block's own circles, its labels on a type
      // that carries them, a relative date on the types listed by their moment
      if (CIRCLE_AWARE.has(b.type) && pageCircles.length > 1) controls.push({ kind: 'circleIds', multi: true, value: Array.isArray(cfg.circleIds) ? cfg.circleIds : [], options: pageCircles });
      const noun = BLOCK_DESCRIPTORS[b.type]?.noun;
      if (noun && carriesLabels(noun)) controls.push({ kind: 'labels', text: true, value: (Array.isArray(cfg.labels) ? cfg.labels : []).join(', ') });
      if (b.type === 'tasks' || b.type === 'notes') controls.push({ kind: 'withinDays', value: Number(cfg.withinDays) || 0, options: WITHIN_PRESETS });
      return {
        blockId: b.id, type: b.type, labelKey: BLOCK_DESCRIPTORS[b.type]?.labelKey ?? b.type,
        canUp: i > 0, canDown: i < blocks.length - 1, index: i,
        controls: controls.map((c) => ({ ...c, titleKey: CONTROL_TITLES[c.kind], form: controlForm(c) })),
      };
    }),
    addable: blockTypesFor('mij').map((type) => ({ type, labelKey: BLOCK_DESCRIPTORS[type].labelKey, descriptionKey: BLOCK_DESCRIPTORS[type].descriptionKey })),
  };
}

/**
 * How a window paints a control: 'pick' (a short choice, the kit's fifth part), 'circles' (a row "Circles: all" that
 * opens the list to tick), 'list' (a row naming the one chosen, opening the list to pick from), 'text' (a field).
 */
function controlForm(c) {
  if (c.text) return 'text';
  if (c.multi) return 'circles';
  if (c.kind === 'circleId') return 'list';
  return isShortChoice(c.options) ? 'pick' : 'list';
}

/**
 * The words under a circles row: "All circles" when none is picked (none picked = all), else the picked names.
 * @param {string[]} value  the picked circle ids
 * @param {{ value: string, label: string }[]} options
 * @param {(key: string) => string} t
 */
export function circlesWords(value, options, t) {
  const picked = (options ?? []).filter((o) => (value ?? []).includes(o.value)).map((o) => o.label);
  return picked.length ? picked.join(', ') : t('circle.vandaag.circles_all');
}

/**
 * The op a customise control is: `{ opId, args }` for `callSkill('basis', opId, args)` — the one door every edit of the
 * person's pages goes through.
 * @param {string} act   'up' | 'down' | 'remove' | 'config' | 'add' | 'rename-page' | 'add-page' | 'remove-page' | 'undo' |
 *                       'switch-page' | 'page-circles'
 * @param {object} a
 * @returns {{opId: string, args: object}}
 */
export function customiseOp(act, { pageId, blockId, index, kind, value, type, name } = {}) {
  switch (act) {
    case 'up': return { opId: 'screen-move-block', args: { pageId, blockId, index: index - 1 } };
    case 'down': return { opId: 'screen-move-block', args: { pageId, blockId, index: index + 1 } };
    case 'remove': return { opId: 'screen-remove-block', args: { pageId, blockId } };
    case 'config': return { opId: 'screen-set-block-config', args: { pageId, blockId, config: { [kind]: kind === 'labels' ? parseLabels(value) : value } } };
    case 'add': return { opId: 'screen-add-block', args: { pageId, type } };
    case 'rename-page': return { opId: 'screen-rename-page', args: { pageId, name } };
    case 'add-page': return { opId: 'screen-add-page', args: { name } };
    case 'remove-page': return { opId: 'screen-remove-page', args: { pageId } };
    case 'undo': return { opId: 'screen-undo', args: {} };
    case 'switch-page': return { opId: 'screen-set-active', args: { pageId } };
    case 'page-circles': return { opId: 'screen-set-circles', args: { pageId, circleIds: Array.isArray(value) ? value : [] } };
    default: throw new Error(`customiseOp: unknown act "${act}"`);
  }
}

/** A value's JSON with its object keys sorted, so two equal values in different objects give one string. */
function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/**
 * What a Vandaag landing materializes FROM, as one string: the active page (its blocks), the block opened whole, the
 * circles shown (by id, order-free) and the selves switched on. A screen materializes when this changes — never because
 * an input became a new object with the same content (a refreshed page book, a re-read circle list), which on a phone
 * re-ran the whole materialize three times per landing. What the blocks show of each circle (news, unread) is read
 * fresh by the run itself; it is not part of the key.
 * @param {{book?: object|null, circles?: Array<{id?: string, groupId?: string}>, expandedBlockId?: string|null, selves?: string[]}} a
 * @returns {string}
 */
export function vandaagLandingKey({ book = null, circles = [], expandedBlockId = null, selves = [], circlesKnown } = {}) {
  const page = getActiveScreen(book);
  const ids = (Array.isArray(circles) ? circles : []).map((c) => (typeof c === 'string' ? c : (c?.id ?? c?.groupId))).filter(Boolean).sort();
  // a host that learns its circles after its first frame (the phone) says so: the key moves when the list was read, so
  // a person in no circle gets the strip then (the list stays [] and would not move the key). The web passes nothing.
  const known = circlesKnown === undefined ? {} : { circlesKnown: !!circlesKnown };
  return stableJson({ page: page ? { id: page.id, blocks: page.blocks ?? [] } : null, expandedBlockId: expandedBlockId ?? null, circles: ids, selves: [...(selves ?? [])].sort(), ...known });
}
