/**
 * THE ONBOARDING STRIP — a Vandaag block (`onboarding`), cards that go as each is done; never a modal, never in
 * the way (a person can use the app the moment it opens). One model both shells paint:
 *   0. "Bewaar je sleutel" — the recovery phrase is not saved on this device yet; the card never holds the words, its
 *      "Toon" opens them, "Later" puts it away for a while, "Opgeschreven" ends it (onboardingFlags.keyCardPending) —
 *      for everyone whose device still holds the words; a restored device holds none, so it shows no key card;
 *   1. "Zo heet je hier" — the handle: one field, saved through the profile op the identity line reads
 *      (`pinboard.setMyHandle`, which also tells the person's rosters); gone once a handle is set;
 *   2. "Nieuw bij Basis?" — three plain lines and "Lees meer" (the help circle's conversation); gone once seen on THIS
 *      device (a per-device mark), and never shown to a returning person (a handle and a circle: a restored device);
 *   (no connection point) — what waits and how to add one, while this device knows no relay;
 *   (a retire not done) — after a restore, from its first start, the other devices are not retired yet (none tried,
 *      or one stopped at circles whose history had not come back): the old device still counts as the person. The card
 *      says so and opens the retire (one screen for both doors), until a retire goes through; it survives a restart (the restore hold's own mark).
 * TODAY FOLDS THEM (Frits, 2026-11-17): the cards sit in ONE strip, closed, whose line counts what is left ("Nog 3
 * dingen om in te stellen"); a tap opens it. ONE CARD STANDS OUTSIDE (Frits, 2026-12-15): the retire, visible at once and
 * not counted, because until it is done the old device still counts as the person. There is no "Begin" card any more: joining is not something to set up,
 * and both doors (make a circle, join with an invitation) are on Circles. A person in no circle (the help circle does
 * not count) reads one line under the strip that points there.
 * The block is removable like any other; with every card done and a circle, it shows nothing at all.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { HELP_CIRCLE_ID } from './helpCircle.js';
import { isValidName } from '../core/wizards/joinGroupState.js';

/** How long "Later" puts the key card away. */
export const KEY_CARD_SNOOZE_DAYS = param({ key: 'onboarding.keyCardSnoozeDays', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });

/** The moment a "Later" on the key card runs out, from `now`. */
export function keySnoozeUntil(now = Date.now()) {
  return now + KEY_CARD_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * @param {{handle: string|null, inCircle: boolean, introSeen: boolean, keyPending?: boolean}} s
 * @returns {Array<{id: 'key'|'retire'|'reach'|'handle'|'intro'}>}  (each id has `onboarding_<id>_title` in every locale)
 */
export function onboardingCards({ handle, inCircle, introSeen, keyPending = false, noRelay = false, nobodyCanReach = false, retirePending = false } = {}) {
  const hasHandle = typeof handle === 'string' && handle.trim() !== '';
  const returning = hasHandle && inCircle;
  return [
    ...(keyPending ? [{ id: 'key' }] : []),
    // A RETIRE NOT DONE: the old device still counts as the person in some circles; first after the key, it is about
    // a device that may be in someone else's hands
    ...(retirePending ? [{ id: 'retire' }] : []),
    // NO CONNECTION POINT: this device knows no relay (there is no baked-in one). Messages wait until it has one; the
    // card says what still works meanwhile (Nearby, a code scanned face to face, a point that comes with an invite)
    // and opens the connection points. A walk (rows 16/9/11) sent messages into nothing with no word about it.
    // …and with NKN off as well, NOBODY can reach the person (decision 2026-12-03): the card says that in plain words
    ...(noRelay ? [nobodyCanReach ? { id: 'reach', nobody: true } : { id: 'reach' }] : []),
    ...(hasHandle ? [] : [{ id: 'handle' }]),
    ...(introSeen || returning ? [] : [{ id: 'intro' }]),
  ];
}

/** The cards that stand outside the fold, visible at once and not in its count. */
const OUTSIDE_THE_FOLD = Object.freeze(['retire']);

/** The folded strip's line: how many set-up cards are left ("Nog 1 ding" / "Nog 3 dingen om in te stellen"). */
export function onboardingStripLine(count, t) {
  return count === 1 ? t('circle.vandaag.onboarding_strip_single') : t('circle.vandaag.onboarding_strip_many', { count });
}

/**
 * The block's content: the cards left for this person on this device, `standing` outside the fold and `cards` in it.
 * @param {{id: string}} block
 * @param {{callSkill: Function, circles?: Array<{id: string}>, allCircles?: Array<{id: string}>, introSeen?: () => Promise<boolean>, keyPending?: () => Promise<boolean>, circlesKnown?: () => boolean}} hostOps
 */
export async function materializeOnboarding(block, { callSkill, circles = [], allCircles = null, introSeen = async () => false, keyPending = async () => false, relayKnown = null, circlesKnown = null, retirePending = null } = {}) {
  // A host that does not know the person's circles YET (the phone's first seconds, before its circle list is read) says
  // nothing here: an empty list then is not "in no circle", and the strip would tell a member they are in none (L1051).
  // A host that passes no `circlesKnown` (the web: it paints after its circles are read) is as before.
  if (typeof circlesKnown === 'function') {
    let known = false;
    try { known = !!(await circlesKnown()); } catch { known = false; }
    if (!known) return { blockId: block.id, type: 'onboarding', status: 'empty', content: { standing: [], cards: [], noCircle: false } };
  }
  let handle = null;
  let name = null;   // the display name already on the profile: the card shows it, so a person sees the name the avatar uses
  try {
    const entry = (await callSkill?.('pinboard', 'getMyProfile', {}))?.entry ?? null;
    handle = entry?.handle ?? null;
    name = typeof entry?.displayName === 'string' && entry.displayName.trim() ? entry.displayName.trim() : null;
  } catch { handle = null; }
  // every circle the person is in (not only the ones the switcher shows): the help circle does not count
  const inCircle = (allCircles ?? circles ?? []).some((c) => c?.id && c.id !== HELP_CIRCLE_ID);
  let seen = false;
  try { seen = !!(await introSeen()); } catch { seen = false; }
  let keyDue = false;
  try { keyDue = !!(await keyPending()); } catch { keyDue = false; }
  // a host that cannot say (no `relayKnown`) shows no reach card, rather than a false one
  let noRelay = false;
  if (typeof relayKnown === 'function') { try { noRelay = !(await relayKnown()); } catch { noRelay = false; } }
  // with no connection point: is NKN off too? Asked of the agent's one view (`household.getNknChoices`); not known = not said
  let nobodyCanReach = false;
  if (noRelay) { try { nobodyCanReach = (await callSkill?.('household', 'getNknChoices', {}))?.nobodyCanReach === true; } catch { nobodyCanReach = false; } }
  // a retire the restore's hold stopped (the agent's `restoreHoldStatus().retirePending`); a host that cannot say shows none
  let retireDue = false;
  if (typeof retirePending === 'function') { try { retireDue = !!(await retirePending()); } catch { retireDue = false; } }
  const all = onboardingCards({ handle, inCircle, introSeen: seen, keyPending: keyDue, noRelay, nobodyCanReach, retirePending: retireDue })
    .map((c) => (c.id === 'handle' && name ? { ...c, name } : c));
  const standing = all.filter((c) => OUTSIDE_THE_FOLD.includes(c.id));
  const cards = all.filter((c) => !OUTSIDE_THE_FOLD.includes(c.id));
  // in no circle: the block keeps one line pointing to Circles, even with every card done
  const noCircle = !inCircle;
  return { blockId: block.id, type: 'onboarding', status: all.length || noCircle ? 'ok' : 'empty', content: { standing, cards, noCircle } };
}

/**
 * THE NAME CARD'S SAVE. The card asks for a NAME ("Zo heet je hier"), and a person types one: "Tester B". That is
 * their display name AND the name they use in circles, both as typed; a name someone else holds gets a number
 * ("Tester B 2") rather than a refusal the person would have to understand. Before this the card saved the typed
 * text as a lowercase handle: "Tester B" was refused, both shells dropped the refusal, and the card came back empty
 * (walk, 2026-11-05).
 *
 * @param {string} value  what was typed
 * @param {{ callSkill: (app: string, op: string, args?: object) => Promise<any> }} host
 * @returns {Promise<{ ok: true, name: string, handle: string } | { ok: false, error: string }>}  `error` is a locale key
 */
export async function saveNameCard(value, { callSkill } = {}) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return { ok: false, error: 'circle.vandaag.onboarding_handle_empty' };
  const base = isValidName(name) ? name : null;
  if (!base) return { ok: false, error: 'circle.vandaag.onboarding_handle_unusable' };
  if (typeof callSkill !== 'function') return { ok: false, error: 'circle.vandaag.onboarding_handle_failed' };
  const shown = await Promise.resolve(callSkill('pinboard', 'setMyDisplayName', { displayName: name })).catch(() => null);
  if (!shown || shown.error) return { ok: false, error: 'circle.vandaag.onboarding_handle_failed' };
  // the name in circles: the name itself, else the same with a number, the first one nobody holds
  for (const candidate of [base, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${base} ${n}`)].filter(isValidName)) {
    const r = await Promise.resolve(callSkill('pinboard', 'setMyHandle', { handle: candidate })).catch(() => null);
    if (r && !r.error) return { ok: true, name, handle: candidate };
    if (r?.reason !== 'handle-taken') return { ok: false, error: 'circle.vandaag.onboarding_handle_failed' };
  }
  return { ok: false, error: 'circle.vandaag.onboarding_handle_failed' };
}

/** What the card says after its save — never silence: "Opgeslagen. Je heet hier Tester B", or why not. */
export function nameCardWords(result, t) {
  return result?.ok ? t('circle.vandaag.onboarding_handle_saved', { name: result.name }) : t(result?.error ?? 'circle.vandaag.onboarding_handle_failed');
}
