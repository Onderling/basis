/**
 * Where a household bot's things live: its lists, chores and appointments are typed items in the household circle's
 * ONE store, each with its noun's verbs over that store (`listsOps`, `tasksOps`, `circleCalendarOps`). One
 * declaration, spread by the box (`bin/device-runner.mjs`) and by every test that composes the bot — so a test can
 * never boot a bot whose chores live somewhere the box's do not.
 *
 * The household's circle id is minted like every circle's (core foundingId.js), from the facts of its founding by the
 * bot: at the bot's first boot, because the id keys the store before anything else runs, and kept in the bot's own
 * vault BEFORE anything is created under it. The circle itself is founded later, at the first invite
 * (`householdInApp.js`), with that id and the kept nonce: a crash anywhere in between founds nothing twice, since the id
 * exists before any create. Two bots, two foundings, two ids: households never merge on a phone that is in both.
 */

/** Before the minted id: what a household circle's id starts with (`house-<hex>`). */
export const HOUSEHOLD_CIRCLE_PREFIX = 'house-';
/** Where the bot keeps its household's founding facts (its chat vault, sealed). */
export const HOUSEHOLD_CIRCLE_VAULT_KEY = 'household-circle';

/**
 * The household circle's id for this bot: the one its vault kept (its nonce held again, so the founding says it), or,
 * on a first boot, a new one, minted and KEPT before it is returned.
 * @param {object} a
 * @param {{get: Function, set: Function}} a.vault
 * @param {{mint: Function, holdKept: Function}} a.foundings   the agent's founding facts (`foundingFacts.js`)
 * @param {string} a.founder · @param {string} a.authority · @param {{version: number, pubKey: string}} a.personKey
 * @param {{warn: Function}} [a.logger]   kept facts that do not hold again are said, with the id left behind
 * @returns {Promise<{ok: true, circleId: string, minted: boolean}|{ok: false, reason: string}>}
 */
export async function householdCircleOf({ vault, foundings, founder, authority, personKey, logger = console }) {
  let kept = null;
  try { kept = JSON.parse((await vault.get(HOUSEHOLD_CIRCLE_VAULT_KEY)) ?? 'null'); } catch { kept = null; }
  if (kept) {
    if (kept.founder === founder && foundings.holdKept({ ...kept, authority })) return { ok: true, circleId: kept.circleId, minted: false };
    // never minted over in silence: the household under the kept id is left behind from here, and the box says so
    const why = kept.founder !== founder ? 'they were kept for another founder' : 'its kept facts do not give its id';
    logger?.warn?.(`[household] the household circle ${kept.circleId ?? '(no id)'} is left behind: ${why}; a new one is minted`);
  }
  const m = foundings.mint({ founder, authority, personKey, prefix: HOUSEHOLD_CIRCLE_PREFIX });
  if (!m?.ok) return { ok: false, reason: m?.reason ?? 'not-minted' };
  const nonce = foundings.nonceOf(m.circleId, founder);
  // kept BEFORE the id is used: a store or a circle under an id the next boot would not find again is a second household
  await vault.set(HOUSEHOLD_CIRCLE_VAULT_KEY, JSON.stringify({ circleId: m.circleId, founder, nonce, personKey }));
  return { ok: true, circleId: m.circleId, minted: true };
}

/**
 * The household at a bot's boot: its circle id (`householdCircleOf`), and its rows from before (under the bare
 * `household` id) moved there ONCE, beneath the store: item ids unchanged, nothing fanned. A second boot finds the circle
 * holding rows and moves nothing; rows still under `household` then (an older version wrote there again) are never
 * merged over the circle's own, only counted, so the box says so.
 * @param {object} a   `householdCircleOf`'s, and `stores` (the household service's: `rename`, `count`)
 * @param {{warn: Function}} [a.logger]
 * @returns {Promise<{circleId: string|null, move: object|null}>}
 */
export async function householdAtBoot({ stores, logger = console, ...facts }) {
  const id = await householdCircleOf({ ...facts, logger });
  if (!id.ok) { logger?.warn?.(`[household] the household circle has no id: ${id.reason}`); return { circleId: null, move: null }; }
  const rows = await stores.rename('household', id.circleId);
  const leftover = rows ? 0 : await stores.count('household');
  return { circleId: id.circleId, move: rows || leftover ? { from: 'household', to: id.circleId, rows, ...(leftover ? { leftover } : {}) } : null };
}

export const HOUSEHOLD_BOT_STORE_OPTS = Object.freeze({
  // the household's circle id is minted at the bot's first boot and kept (`householdCircleOf`)
  householdBot: true,
  calendarInCircle: true,
  tasksInCircle: true,
});
