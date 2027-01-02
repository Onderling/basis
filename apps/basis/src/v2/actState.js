import { HISTORY_LOADING } from './restoreHold.js';
import { isAtom, isWritingVerb } from '@onderling/app-manifest';
import { replyLine } from './replyLine.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/**
 * ACT STATE — every act a person takes paints pending · done · failed, once, for every op.
 *
 * The two-phone walk (sitting Part 2 §4): Save said nothing, a join showed nothing for 23 seconds, an Accept made the
 * post vanish and said nothing. Each screen had invented its own feedback, or none. Every act goes through the waist
 * (`{opId, args}` → `callSkill`), so ONE wrapper around the waist can know when an act starts and how it ended, and
 * ONE shared strip can paint it — the shell paints `store.current`, nothing more. A new act gets its feedback for free.
 *
 * What counts as an act (`isActOp`): an op whose verb WRITES — an atom other than `list`/`get`, or a domain verb the
 * manifest classifies `write`. Reads paint nothing (a tab's list refresh is not an act). An op the manifests do not
 * know paints nothing either: the strip never claims a state for an act it cannot name. Ops whose own surface already
 * carries their state (a message's bubble) are excluded by id.
 *
 * Which calls are the person's: the waist is also what background work dispatches (an address announce, a sync, a
 * clock's row). The shell notes the person's last interaction (a pointer, a key, a touch — `noteInteraction`), and
 * only an act begun within `ACT_INTERACTION_WINDOW_MS` of it paints. A heuristic, said plainly: a background write
 * landing inside that window would paint; the window is short so it rarely does.
 *
 * Timing, shared so the shells cannot differ: `pending` paints only after `ACT_PENDING_DELAY_MS` (a fast act never
 * flickers); `done` stays `ACT_DONE_SHOWN_MS` and clears; `failed` stays until the next act, or until the person's next touch once it has shown `ACT_FAILED_HELD_MS` (a
 * failure belongs where it happened: a tap on Settings is the person moving on, and the line must not follow them
 * there; the phone walk saw a failed note's line over Settings and Recovery). One act at a time: the
 * newest replaces the one before.
 *
 * Words (`actStateLine`): pending → the generic line; done → the op's reply-family line when it has one (the words the
 * bot's doors already use, `replyLine`), else the generic "done"; failed → the generic line with the error's words.
 */

export const ACT_PENDING_DELAY_MS = 400;
export const ACT_DONE_SHOWN_MS = 2500;
export const ACT_INTERACTION_WINDOW_MS = 1500;
/** How long a failed line is held against a touch: long enough to be read, so a touch right after it keeps it. */
export const ACT_FAILED_HELD_MS = param({ key: 'actState.failedHeldMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2000 });

/**
 * An op whose own surface carries its state declares it on its manifest entry — `surfaces.actState: 'bubble'` (the
 * message's or the sent file's delivery chip) — and the strip stays quiet for it. The manifest is the source of truth
 * for surfaces, and the strip is one: a list of names here would silently double-paint after a rename or a new
 * bubble-carrying op.
 */
export const ACT_STATE_OWN = 'bubble';

/**
 * An op that writes but is NEVER a person's act — background work a tap sets off (read marks on opening a circle, the
 * key fan-out after a circle is made) — declares `surfaces.actState: 'none'`. The strip paints nothing for it and the
 * wrapper names no tap, so the person's own record (ownActions.js) leaves it out too: one declaration, both readers.
 * (A declared UI control cannot stand in for this: 141 of the 222 writing ops declare none, real taps among them.)
 */
export const ACT_STATE_NONE = 'none';

/**
 * Does this op WRITE, by the manifests' own classification, and paint on the strip? Unknown op or verb → false (no claim).
 * @param {object|(() => object)|null} manifestsByOrigin   appOrigin → manifest (or a getter)
 */
export function isActOp(manifestsByOrigin, appOrigin, opId) {
  if (typeof opId !== 'string' || !opId) return false;
  let byOrigin = null;
  try { byOrigin = typeof manifestsByOrigin === 'function' ? manifestsByOrigin() : manifestsByOrigin; } catch { byOrigin = null; }
  const manifest = byOrigin?.[appOrigin] ?? null;
  const op = manifest?.operations?.find?.((o) => o?.id === opId) ?? null;
  if (op?.surfaces?.actState === ACT_STATE_OWN || op?.surfaces?.actState === ACT_STATE_NONE) return false;
  const verb = typeof op?.verb === 'string' ? op.verb : null;
  if (!verb) return false;
  if (isAtom(verb)) return isWritingVerb(verb);   // alias-aware: `edit`, `done`, `delete` are writes; `list`/`get`/`read` are not
  const kind = manifest?.domainVerbs?.[verb];
  return kind === 'write';
}

/** A failed act, by the waist's own conventions: thrown, `{ ok: false }`, or a string `error`. */
export function actFailed(result) {
  if (result?.ok === false) return true;
  return typeof result?.error === 'string' && result.error.length > 0;
}

/**
 * The store: `current` is `null` or `{ opId, appOrigin, args, state, result?, error?, startedAt }`.
 * Timers are injected so a test can drive them; the defaults are the host's.
 */
export function createActState({ now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let current = null;
  let lastInteraction = -Infinity;
  let seq = 0;
  let newest = null;   // the act begun last — what `end` paints, whether or not pending ever showed
  let timer = null;
  const subs = new Set();
  const notify = () => { for (const fn of subs) { try { fn(current); } catch { /* a bad painter must not stop the act */ } } };
  const later = (fn, ms) => { if (timer) clearTimer(timer); timer = setTimer(() => { timer = null; fn(); }, ms); };
  const set = (next) => { current = next; notify(); };

  return {
    get current() { return current; },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    /** The person did something (a pointer, a key, a touch). */
    noteInteraction() {
      lastInteraction = now();
      // a failed line that has been readable gives way to the person moving on; pending and done keep their own clock
      if (current?.state === 'failed' && lastInteraction - (current.endedAt ?? lastInteraction) >= ACT_FAILED_HELD_MS) set(null);
    },
    /** Was the person active just now? */
    recentlyInteracted() { return now() - lastInteraction <= ACT_INTERACTION_WINDOW_MS; },
    /** An act started: returns a token the end is reported with. Pending paints after the delay, not before. */
    begin({ appOrigin, opId, args, failureSaid = false, endSaid = false }) {
      const token = ++seq;
      // `failureSaid`: the act's own surface tells its failure (the join wizard, beside its button): the line stays quiet
      // `endSaid`: the act's own surface tells how it ended, either way (the help forward's answer bubble): only the
      // pending line shows, and it clears at the end
      newest = { token, appOrigin, opId, args, startedAt: now(), ...(failureSaid ? { failureSaid: true } : {}), ...(endSaid ? { endSaid: true } : {}) };
      if (timer) { clearTimer(timer); timer = null; }
      // the previous act's done/failed line gives way at once (a new act has started), but silently until the delay
      if (current && current.token !== token) set(null);
      later(() => { if (seq === token) set({ ...newest, state: 'pending' }); }, ACT_PENDING_DELAY_MS);
      return token;
    },
    /** The act ended. Only the newest act paints its end; an older one is forgotten. */
    end(token, { result = undefined, error = null } = {}) {
      if (token !== seq || !newest) return;
      if (timer) { clearTimer(timer); timer = null; }
      const base = newest;
      if (base.endSaid) { set(null); return; }
      const failed = error != null || actFailed(result);
      set({ ...base, state: failed ? 'failed' : 'done', endedAt: now(), result, error: error == null ? null : (error?.message ?? String(error)) });
      if (!failed) later(() => { if (current?.token === token) set(null); }, ACT_DONE_SHOWN_MS);
    },
    /** Clear whatever shows (a tap on the strip). */
    dismiss() { if (timer) { clearTimer(timer); timer = null; } if (current) set(null); },
    /**
     * An act the host KNOWS is the person's and that does not pass the waist (a circle's policy Save writes a local
     * store and the governance lane): followed the same way, no interaction window. Resolves/rejects as `promise` does.
     */
    async track({ appOrigin = 'basis', opId, args = {}, failureSaid = false, endSaid = false } = {}, promise) {
      const token = this.begin({ appOrigin, opId, args, failureSaid, endSaid });
      let result;
      try { result = await promise; }
      catch (err) { this.end(token, { error: err }); throw err; }
      this.end(token, { result });
      return result;
    },
  };
}

/**
 * The waist, wrapped: the same `(appOrigin, opId, args)` in, the same result out, and the store told about every act
 * the person just took. Reads, unknown ops, background calls and ops with their own state pass through untouched.
 */
export function wrapCallSkillWithActState(callSkill, { store, manifestsByOrigin } = {}) {
  if (typeof callSkill !== 'function' || !store) return callSkill;
  // the call's context (a self it is made as, the selves it reads for) is passed on, never dropped
  const wrapped = async function callSkillWithActState(appOrigin, opId, args, ctx) {
    const call = (c) => (c === undefined ? callSkill(appOrigin, opId, args) : callSkill(appOrigin, opId, args, c));
    if (!store.recentlyInteracted() || !isActOp(manifestsByOrigin, appOrigin, opId)) return call(ctx);
    // The act this strip follows is a TAP: say so to the waist, so the person's own record (ownActions.js) names the
    // same act the strip paints. A door a turn already named (slash, phrase, model) is kept.
    const token = store.begin({ appOrigin, opId, args });
    let result;
    try { result = await call(tappedCtx(ctx)); }
    catch (err) { store.end(token, { error: err }); throw err; }
    store.end(token, { result });
    return result;
  };
  /**
   * A person's ONE act made of several waist calls (a join: the code tried here first, the admin asked over the peer
   * path when this device holds no code, the joined circle recorded): followed as one act with the end `fn` really has.
   * `fn(callSkill)` is handed the waist to make THAT act's calls with: each goes straight down as the person's tap and
   * paints nothing of its own, so an inner answer is not the act's (the local redeem's invalid-or-expired-code is how a
   * join from another device is meant to begin) and a call after the tap's window is still part of it. Being inside the
   * act travels with those calls, never with the clock: every other call through this waist meanwhile is judged on its
   * own, as before. `fn` rejecting is the act failing; its resolved value is judged by `actFailed`. With no tap in the
   * window (a turn started it), `fn` gets this waist unchanged and nothing is followed.
   */
  wrapped.asOneAct = (meta, fn) => {
    if (!store.recentlyInteracted()) return fn(wrapped);
    // a write inside the act is the person's tap (their own record names it); a read passes as it came
    const inner = (appOrigin, opId, args, ctx) => (isActOp(manifestsByOrigin, appOrigin, opId)
      ? callSkill(appOrigin, opId, args, tappedCtx(ctx))
      : (ctx === undefined ? callSkill(appOrigin, opId, args) : callSkill(appOrigin, opId, args, ctx)));
    return store.track(meta, Promise.resolve().then(() => fn(inner)));
  };
  return wrapped;
}

/** The context a person's tap travels with: the caller's own, with door 'tap' unless a turn already named its door. */
function tappedCtx(ctx) {
  return ctx && typeof ctx === 'object' ? (ctx.door ? ctx : { ...ctx, door: 'tap' }) : { door: 'tap' };
}

/**
 * The words for what shows, or null for nothing. `{ state, text }`.
 * @param {object|null} current   `store.current`
 * @param {{ t: Function }} o
 */
export function actStateLine(current, { t } = {}) {
  if (!current || typeof t !== 'function') return null;
  if (current.state === 'pending') return { state: 'pending', text: t('circle.act.pending') };
  if (current.state === 'failed') {
    // the act's own surface says it, in words (the join wizard): not a second time here, as a code
    if (current.failureSaid) return null;
    // a restored device whose history in that circle has not answered yet: said, never the bare failure (restoreHold.js)
    if (current.result?.outcome === HISTORY_LOADING) return { state: 'failed', text: t('circle.act.held_history') };
    // a failure that carries its own words (`errorKey`: the join's "No admin is online right now") is said in them, not as
    // "That did not work: <its code>"
    if (typeof current.result?.errorKey === 'string' && current.result.errorKey) return { state: 'failed', text: t(current.result.errorKey) };
    const error = current.error ?? (typeof current.result?.error === 'string' ? current.result.error : '');
    return { state: 'failed', text: error ? t('circle.act.failed_with', { error }) : t('circle.act.failed') };
  }
  // done: the op's own family line when it has one — the words the bot's doors already use — else the plain word
  let line = null;
  try { line = replyLine(current.result, { opId: current.opId, args: current.args ?? {}, t }); } catch { line = null; }
  return { state: 'done', text: line || t('circle.act.done') };
}
