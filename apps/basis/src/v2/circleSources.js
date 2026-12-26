/**
 * basis v2 — circle sources adapter (shared web + mobile).
 *
 * Maps the host's dispatch onto the `loadCircles` fetchers, reusing
 * EXISTING ops only — `getMyCircles` (tasks circles, shape
 * `{circles:[{circleId,name,kind,counts}]}`) and `getCurrentGroup` (the pinboard
 * circle record behind `/groups`) — plus an optional `@onderling/circles`
 * store. No new ops are invented; the host injects `callSkill` (web: its
 * dispatch; mobile: hostOps) so the same adapter drives both launchers.
 */

import { HELP_CIRCLE_ID } from './helpCircle.js';

export function circleSourcesFromAgent({ callSkill, circlesStore, helpCircleName, unnamedCircleName, policyStore = null } = {}) {
  const call = async (opId, args) => {
    if (typeof callSkill !== 'function') return null;
    return callSkill(opId, args ?? {});
  };
  // `helpCircleName` may be a string or a `() => string` getter (live-language). listMyCircles
  // returns bare ids, so without this the help circle's tile/header falls back to the raw id.
  const resolveHelpName = () =>
    (typeof helpCircleName === 'function' ? helpCircleName() : helpCircleName) || null;
  // A circle nobody's name for reached this device (joined through an invite that carried none) is called this, never
  // by its key; a host that wires no translator keeps the old last resort, the id.
  const nameless = (id) => (typeof unnamedCircleName === 'function' ? unnamedCircleName() : unnamedCircleName) || id;

  return {
    // the circles' policy store: loading the list reads each circle's conversation kinds for every reader (`loadCircles`)
    policyStore,
    fetchTasksCircles: async () => {
      const res = await call('getMyCircles');
      return Array.isArray(res?.circles) ? res.circles : [];
    },
    fetchGroups: async () => {
      // listMyCircles → { circles: [groupId, ...] } — ALL circles the actor is
      // in (incl. one just created via createGroupV2). getCurrentGroup only
      // returned the single active circle, so new circles never surfaced.
      const res = await call('listMyCircles');
      const circles = Array.isArray(res?.circles) ? res.circles : [];
      const names = (res && typeof res.names === 'object' && res.names) ? res.names : {};
      // how many members each circle has (its folded roster): the row's "N members"
      const counts = (res && typeof res.memberCounts === 'object' && res.memberCounts) ? res.memberCounts : {};
      const helpName = resolveHelpName();
      return circles.map((b) => {
        // `names` carries what a PERSON called the circle (the rules item's text). Falling back to the
        // id is now a genuine last resort rather than the normal case: it used to be invisible because
        // an id was a slug of the name, and the moment ids became derived every tile showed hex.
        // …and a circle called by the placeholder is MARKED so (`unnamed`): a reader that says what is new (the "+") waits
        // for its real name instead of announcing the word
        const id = typeof b === 'string' ? b : b?.id;
        const real = typeof b === 'string' ? names[b] : (b?.name ?? names[b?.id]);
        const raw = (typeof b === 'string') ? { id: b, name: real || nameless(b) } : { ...b, name: real ?? nameless(id) };
        if (!real) raw.unnamed = true;
        if (Number.isInteger(counts[id]) && raw.memberCount == null) raw.memberCount = counts[id];
        // The help circle is a system circle whose title is localised chrome, so its name comes from
        // the locale rather than from what anyone typed.
        if (helpName && raw.id === HELP_CIRCLE_ID) raw.name = helpName;
        return raw;
      });
    },
    // The circles an admin removed this person from: shown as tiles, MARKED and read-only, until they close them. A
    // list of its own, on purpose: the launcher's main list feeds sharing, invites, presence and every per-circle act,
    // and none of those may reach a circle the person is out of. Only the tile painter reads this.
    fetchRemoved: async () => {
      const res = await call('listMyCircles');
      return (Array.isArray(res?.removed) ? res.removed : []).filter((r) => r?.id).map((r) => ({ id: r.id, name: r.name || nameless(r.id), removed: true, ...(r.name ? {} : { unnamed: true }) }));
    },
    // NO `fetchCircles` here. It used to read an optional `@onderling/circles` store off the agent — and
    // nothing has EVER assigned `agent.circlesStore`, on any branch, in 4,422 commits. So the branch was
    // permanently `undefined`: the source silently never existed, with no error and no warning. Its test
    // passed a hand-made `{list}` fake, which proved the BRANCH worked while nothing proved the WIRING did
    // (removed 2026-08-03).
    //
    // Not re-wired on purpose. Standing up `createCirclesStore` here would create a SECOND circle registry
    // beside pinboard's `getMyCircles`/`listMyCircles`, which is the confusion the planned pinboard→circles
    // extraction exists to remove — see `DESIGN-ops-flows-nav` §8c. The list of circles has one home.
  };
}

/** App origins probed when resolving an op to its owning app (both surfaces). */
// 'agents' LAST (2026-07-09) — the read-only "your agents" surface. Personal
// (the user's own agent-registry, not per-circle data), but it must be in the
// composed-app scope for its ops to survive scopeCatalogueToApps and reach the
// slash-suggest / LLM tool list on web. Matches the merge order in
// circleApp.js baseSources + mobile composeManifests.js (manifest-pipeline.md).
// 'lists' (2026-09-01) — the composable lists. Circle CONTENT, so it belongs in the composed scope like
// any other app: without it the "+" cannot offer a list entry, the bot cannot put milk on the shopping
// list, and a slash command resolves to nothing. Its ops all declare `requires: ['lists']`, so a circle
// with the feature switched off still offers none of them — the feature gate does that work, not this list.
export const DEFAULT_CIRCLE_ORIGINS = ['pinboard', 'tasks', 'household', 'calendar', 'folio', 'agents', 'lists'];

// Perf #2 (2026-05-30) — does `catalogue` declare `opId` on `origin`?
// The merged catalogue stores ops under either the bare `opId` (then
// `entry.appOrigin` names the source) OR `'<origin>/<opId>'` for
// disambiguated declarations.  Treat either form as a hit.  Returns
// `true` when no catalogue is supplied so callers without one keep the
// legacy probe-everything behaviour.
function catalogueHasOp(catalogue, origin, opId) {
  if (!catalogue || typeof catalogue !== 'object' || !catalogue.opsById) return true;
  if (catalogue.opsById.get(`${origin}/${opId}`)) return true;
  const bare = catalogue.opsById.get(opId);
  return !!(bare && bare.appOrigin === origin);
}

// Positive-only: does the catalogue POSITIVELY declare `opId` on `origin`? Unlike
// catalogueHasOp it does NOT default-true on a missing catalogue — used to decide
// whether the catalogue "knows" an op anywhere (so the gate only filters ops the
// catalogue actually placed, never agent-skill ops absent from every manifest).
function catalogueDeclaresOp(catalogue, origin, opId) {
  if (!catalogue || typeof catalogue !== 'object' || !catalogue.opsById) return false;
  if (catalogue.opsById.get(`${origin}/${opId}`)) return true;
  const bare = catalogue.opsById.get(opId);
  return !!(bare && bare.appOrigin === origin);
}

/**
 * Wrap a host's 3-arg `callSkill(appOrigin, opId, args)` into the 2-arg
 * `callSkill(opId, args)` the circle helpers expect, by probing each app
 * origin and returning the first non-null result. Web's `agent.callSkill`
 * and mobile's `bundle.callSkill` share this signature, so both reuse it.
 *
 * `catalogue` is optional but recommended: when supplied, the resolver
 * skips origins whose manifests don't declare `opId`, which avoids
 * pointless transport round-trips for aspirational ops (Perf #2,
 * 2026-05-30).  Pass the merged catalogue returned by `mergeManifests`.
 */
export function makeResolvingCallSkill(rawCallSkill, origins = DEFAULT_CIRCLE_ORIGINS, catalogue = null) {
  // `catalogue` may be a live GETTER (so a later rescope — app toggle / policy.apps
  // — is honoured) or a static object. Resolved per call.
  const getCatalogue = typeof catalogue === 'function' ? catalogue : () => catalogue;
  return async (opId, args, third) => {
    // ⚠ THE ARITY TRAP, made loud. This resolver takes (opId, args); the app-TARGETED waist takes
    // (appOrigin, opId, args). They share a name in most scopes and differ only in arity, so a caller
    // that reaches for the wrong one shifts its arguments: `'tasks'` is read as the op id, `'addTask'`
    // as the args, no origin declares an op called `tasks`, and the call resolves to NOTHING — silently,
    // because "no origin has it" is a legitimate answer here. It has cost two separate afternoons: a "+"
    // menu entry that opened, submitted, closed and did nothing, and a fan-out that never fanned.
    //
    // A third argument can only mean the caller thought this was the targeted one. Say so, once, loudly,
    // instead of returning null and letting them look for the bug downstream.
    if (third !== undefined) {
      throw new TypeError(
        `resolving callSkill takes (opId, args) — it was called with three arguments, which is the `
        + `APP-TARGETED signature (appOrigin, opId, args). Called as ("${String(opId)}", "${String(args)}", …): `
        + 'use the raw/targeted callSkill for an app-targeted call, or drop the origin for a resolving one.',
      );
    }
    if (typeof rawCallSkill !== 'function') return null;
    // A broken catalogue getter (e.g. one closing over an out-of-scope var) must NOT take
    // down resolution — that silently turned every circle-source call into a throw the
    // caller's safe() swallowed → "No circles yet". Treat a throwing/absent getter as an
    // unknown catalogue (→ try all origins).
    let cat = null;
    try { cat = getCatalogue(); } catch { cat = null; }
    // The catalogue gate (Perf #2) skips an origin the catalogue says doesn't declare
    // the op — but ONLY when the catalogue positively knows the op on SOME origin
    // (an "aspirational op" like getFeed/listNotes declared elsewhere). Essential
    // circle-source ops that are AGENT skills, not manifest ops — `getMyCircles`
    // (tasks), `listMyCircles` (pinboard) — appear on NO origin in the catalogue, so the
    // per-origin gate used to skip them everywhere → loadCircles returned nothing →
    // "No circles yet" on every reload. When the op is unknown to the catalogue, try
    // all origins (the gate is a perf hint, not a hard filter).
    const knownSomewhere = origins.some((app) => catalogueDeclaresOp(cat, app, opId));
    for (const app of origins) {
      if (knownSomewhere && !catalogueHasOp(cat, app, opId)) continue;
      try {
        const r = await rawCallSkill(app, opId, args ?? {});
        if (r != null) return r;
      } catch { /* try next origin */ }
    }
    return null;
  };
}
