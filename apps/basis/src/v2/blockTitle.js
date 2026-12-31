/**
 * A screen block's title and its empty line, the same on both shells.
 *
 * The title is what the person calls the block: its own (`titleKey`, e.g. Mij's "Mijn agenda"), a projected list's
 * noun ("Notes", "Appointments"), else the block kind's declared name ("Agenda", "Tasks"). It is never the block's
 * TYPE — an empty generic list used to say "items: nothing to show here yet".
 *
 * An empty block is its title as the label, and ONE quiet line under it in the block's own words: the agenda has
 * "Nothing planned", a task list "Nothing open", anything else "Nothing yet" (`blockEmptyParts`). The line does not
 * repeat the title, so a filled block and an empty one look alike: label, then what is there.
 */
import { nounHeading } from './nounNames.js';

/** The block kinds with a declared name (`circle.recipe.block.<type>`). */
const NAMED = new Set(['quickActions', 'announcement', 'noticeboard', 'calendar', 'tasks', 'lists', 'rules', 'photo', 'text',
  'circlesUnread', 'identityLine', 'agents', 'notes', 'onboarding', 'awaiting']);

/** What the empty line says, by kind (the others: "nothing yet"). */
const EMPTY_KEY = { calendar: 'circle.screen.block_empty_planned', tasks: 'circle.screen.block_empty_open', circlesUnread: 'circle.screen.block_empty_news', awaiting: 'circle.screen.block_empty_awaiting' };
/** …and a projected list says what its noun's kind would (the agenda's appointments, a task list's tasks). */
const EMPTY_KEY_BY_NOUN = { 'calendar-event': EMPTY_KEY.calendar, task: EMPTY_KEY.tasks };

/**
 * @param {{type: string, titleKey?: string, content?: {noun?: string}}} block   a materialised block
 * @param {(key: string, vars?: object) => string} t
 * @returns {string}
 */
export function blockTitle(block, t) {
  if (block?.titleKey) return t(block.titleKey);
  const noun = block?.content?.noun;
  if (block?.type === 'items' && typeof noun === 'string' && noun) return nounHeading(t, noun);
  if (NAMED.has(block?.type)) return t(`circle.recipe.block.${block.type}`);
  return t('circle.screen.block_untitled');
}

/**
 * Whether a block on the person's pages offers "meer" (open it whole): a block with rows does; the onboarding strip
 * does not — its cards are the whole of it, and a "more" under them reads as a second "Lees meer".
 */
const NOT_WHOLE = new Set(['onboarding', 'forYou', 'awaiting']);
export function blockOpensWhole(block) {
  // "Nieuw voor jou" is whole already; Vandaag's declared top ("Wacht op jou") is no block of
  // the stored page, so there is nothing to open whole (its "meer" opened the whole page again)
  return block?.status === 'ok' && !NOT_WHOLE.has(block?.type);
}

/**
 * What an empty block paints, on both shells: the block's label (the title a filled block has) and its one grey line.
 * @returns {{ label: string, line: string }}
 */
export function blockEmptyParts(block, t) {
  return { label: blockTitle(block, t), line: blockEmptyLine(block, t) };
}

/** The one quiet line an empty block shows (under its label: `blockEmptyParts`). */
/**
 * A block that paints nothing at all, not even its empty line: the onboarding strip with nothing left, and the circles
 * with news when the person sees no circle (it looked at none; Today's onboarding line already says "you are in no
 * circle yet", once). Both shells ask this before painting a block.
 */
export function blockHidden(block) {
  if (block?.status !== 'empty') return false;
  if (block.type === 'onboarding') return true;
  if (block.type === 'circlesUnread') return !(Array.isArray(block.content?.quiet) && block.content.quiet.length > 0);
  return false;
}

export function blockEmptyLine(block, t) {
  // a lists block whose feature the circle switched off: one quiet line, not nothing
  if (block?.type === 'lists' && block?.content?.off === true) return t('circle.screen.lists_off');
  // the circles with news never goes empty silently: it says which circles it looked at (Today shows the union of the
  // ticked selves' circles, so this is also what tells the person which selves they are looking as)
  if (block?.type === 'circlesUnread') {
    const quiet = Array.isArray(block?.content?.quiet) ? block.content.quiet : [];
    if (quiet.length === 1) return t('circle.screen.block_empty_news_in', { name: quiet[0] });
    if (quiet.length > 1) return t('circle.screen.block_empty_news_count', { count: quiet.length });
  }
  const key = EMPTY_KEY[block?.type] ?? (block?.type === 'items' ? EMPTY_KEY_BY_NOUN[block?.content?.noun] : null) ?? 'circle.screen.block_empty';
  return t(key, { title: blockTitle(block, t) });
}
