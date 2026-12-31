// circleCatalogueScope.js — per-circle CATALOGUE scoping (PLAN-manifest-gate-surfaces Part D).
// (Distinct from circleScope.js, which scopes ITEMS by circle id — itemCircleId/isInCircle/scopeItems.)
//
// The circle bot's LLM should choose its tool from the circle's APPS, not from every app's ops. The
// device run mis-picked basis's `/me` out of 125 flat ops; scoping the tool list to the circle
// apps removes that whole class (and aligns the LLM's options with what the circle actually dispatches
// — `makeResolvingCallSkill` already resolves to `DEFAULT_CIRCLE_ORIGINS`). Because every surface is a
// projection of this catalogue, the same scope narrows the LLM tools today and the gate/slash later.
//
// Default scope = `DEFAULT_CIRCLE_ORIGINS` (the 5 circle apps — drops basis's account/transport
// infra ops). A per-circle `policy.apps` array narrows further (e.g. a household circle → ['household',
// 'tasks']). Pure: returns a new catalogue object reusing the original's helpers; opsById/commandMenu
// filtered by `appOrigin`.

import { DEFAULT_CIRCLE_ORIGINS } from './circleSources.js';
import { inScope } from '@onderling/app-manifest';

/**
 * A circle's apps as the admin set them (`policy.apps`), or null when the admin set none. UNSET is the default set (every
 * circle app); an EXPLICIT empty list is none: the admin switched every app off, and nothing widens it back to all. The
 * web read an empty list as all, the phone as none; no decision said which, so the two are kept apart. The one
 * reading every shell uses. (The circle bot's tool list, `circleBotPolicy`, is a different reading and stays its own.)
 * @param {{apps?: string[]|null}|null} policy
 * @returns {string[]|null}
 */
export function circleAppsNarrowing(policy) {
  const apps = policy?.apps;
  return Array.isArray(apps) ? apps : null;
}

/** The circle apps that are on: the admin's list (empty = none), or every circle app when the admin set none. */
export function circleAppsOn(policy) {
  return circleAppsNarrowing(policy) ?? DEFAULT_CIRCLE_ORIGINS;
}

/**
 * @param {{opsById?:Map<string,{op:object,appOrigin:string}>, commandMenu?:Array}} catalogue
 * @param {string[]} [apps]  allowed app origins; unset → DEFAULT_CIRCLE_ORIGINS, an empty list → none (`circleAppsOn`)
 * @param {{place?: 'own'|'circle'|'contact'}} [o]  the PLACE asked for: only the ops declared to be offered there (the
 *   op's `scopes`, read through `@onderling/app-manifest`'s `inScope`); absent → every op, as before. The person's own
 *   "+" asks for `own`.
 * @returns {object} a scoped catalogue (or the original if it has no opsById)
 */
export function scopeCatalogueToApps(catalogue, apps, { place } = {}) {
  if (!catalogue || !catalogue.opsById || typeof catalogue.opsById.forEach !== 'function') return catalogue;
  const allow = new Set(circleAppsOn({ apps }));
  const opsById = new Map();
  for (const [k, entry] of catalogue.opsById) if (allow.has(entry && entry.appOrigin) && inScope(entry?.op, place)) opsById.set(k, entry);
  const kept = new Set([...opsById.values()].map((e) => `${e?.appOrigin}:${e?.op?.id}`));
  const commandMenu = Array.isArray(catalogue.commandMenu)
    ? catalogue.commandMenu.filter((e) => allow.has(e && e.appOrigin) && (!place || kept.has(`${e?.appOrigin}:${e?.opId}`)))
    : catalogue.commandMenu;
  return { ...catalogue, opsById, commandMenu };
}

