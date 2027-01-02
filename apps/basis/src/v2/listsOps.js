/**
 * listsOps — the composable lists' handlers, once.
 *
 * The ops are declared in `apps/lists/manifest.js` and MOUNTED on the agent's waist by whichever shell is
 * running (`agent.mountAppOps('lists', …)`), because the service is per-circle: it holds the circle's own
 * `CircleItemStore`, which only a live composition has. What must NOT be per-shell is the behaviour — a
 * copy in `circleApp.js` and another in `CircleLauncherScreen.js` is the drift this repo spends its guards
 * on, and it is what "a shell does composition and paint, nothing else" forbids. So the shells inject
 * their seams (which store, which translator, who is acting) and this decides what the ops mean.
 *
 * A list lives in the circle's own store, like a task or a message, so it rides the one fan-out path and
 * obeys the circle's data-move branch. Nothing here knows about sharing; that is the point.
 */
import { parseDateInput, hasTimeOfDay } from '@onderling-app/calendar';
import { reminderLayerFromWords, describeRules } from './reminderWords.js';
import { makeCircleLists, entryWords } from '@onderling/kring-host/circleLists';
import { calendarManifest } from '../../../calendar/manifest.js';
import { matchEntry, choicesOf } from './entryRef.js';
import { childIdsOf, deleteContainer, contain, RETAIN, retentionWindowFor } from '@onderling/item-store';
import { LOCAL_ME } from './rowAuthor.js';
import { circleRequired } from './householdBucketGone.js';   // the one answer to an act that names no circle
import { circleWriteTarget } from './circleActGate.js';   // which circle an op writes into, read from its declaration
import { listsManifest } from '../../../lists/manifest.js';
import { WRITE_REFUSED } from './circleWriteOpen.js';   // a write into a circle left or removed from: its code and words
import { viewerAdminState } from './opAvailability.js';   // the viewer's admin state in a circle, by its roster

/**
 * @param {object} a
 * @param {(circleId: string) => object} a.storeFor   the circle's own CircleItemStore
 * @param {(k: string, vars?: object) => string} a.t  locale resolver
 * @param {() => string|null} a.activeCircle  the circle a call means when it does not name one
 * @param {string|((circleId: string|null, name: string|null, o?: {actAs?: string|null}) => string|null)} [a.localActor]
 *        who a row names as its maker, per circle (`rowAuthorFor` in rowAuthor.js: a circle's self, never the local
 *        'me'); null = no writer here, the write is refused with `no-self`. A plain string is that maker everywhere
 *        (a store no one else reads).
 * @param {() => {mode: 'keep'|'hide'|'delete', days: number}} [a.passed]  a household bot's setting for what is done or
 *        has passed (shown marked · shown marked for N days · deleted); absent → a done entry leaves the read at once
 * @param {(a: {circleId: string, entry: object, ctx?: object}) => Promise<object>} [a.completeChore]  how a chore on a
 *        list is ticked: the chore's own verb (a household bot's tasks); absent → a plain tick
 * @param {(a: {circleId: string, parentId: string, text: string, ctx?: object}) => Promise<object>} [a.addSubtask]  how an
 *        add under a task is made: the tasks app's `addSubtask` op, as the person (`subtaskThroughTasks`); absent → such
 *        an add is refused, never written as a plain entry (the op holds who may spawn one and how deep)
 * @param {(circleId: string) => Promise<void>} [a.openForWrite]  opens a circle before an op writes into it (the agent's
 *        `ensureCircleSync`), so its sync runs and the write fans to the members: a circle the call names, or the one the
 *        person is looking at, whose sync never ran on this device (a write during boot, before the reopen reached it;
 *        a reopen that failed). Which ops write into which circle: the manifest (`circleWriteTarget`). Absent: none
 * @returns {Record<string, (args: object, ctx?: object) => Promise<object>>} opId → handler
 */
/** How long a removed list or an entry in the trash can be put back, in days: the shared table's keep-aside window. */
const KEEP_ASIDE_MS = retentionWindowFor(RETAIN.KEEP_ASIDE);
export const KEEP_ASIDE_DAYS = Math.round(KEEP_ASIDE_MS / 86_400_000);

/** Who holds a chore (contact ids — data; the door words them as far as the names setting lets the asker see). */
const holdersOf = (c) => {
  if (c?.type !== 'task') return {};
  const ids = [...new Set([...(Array.isArray(c.assignees) ? c.assignees : []), c.assignee].filter((x) => typeof x === 'string' && x))];
  // its day goes with it: a reader of the list (the week overview, a screen) says when, not only who
  return { holders: ids, ...(c.dueAt ? { dueAt: c.dueAt } : {}) };
};

/**
 * The THING an entry stands for and how many: the entry's plain reference (`rel: 'refers'`,
 * never a containment edge) and its quantity (absent = one). Data for every door; nothing here reads what the type means.
 */
export const thingOf = (c) => {
  const e = (Array.isArray(c?.embeds) ? c.embeds : []).find((x) => x?.rel === 'refers' && typeof x.type === 'string' && typeof x.ref === 'string');
  return e ? { type: e.type, ref: e.ref } : null;
};
export const quantityOf = (c) => (Number.isInteger(c?.quantity) && c.quantity > 1 ? c.quantity : 1);
const entryFacts = (c) => {
  const thing = thingOf(c);
  return { quantity: quantityOf(c), ...(thing ? { ref: thing } : {}) };
};
/** A ref and a quantity as the caller gave them: absent is fine; present must be well formed, or the add is refused. */
/**
 * What a form sends for a field left alone (an empty string, whitespace, an empty object) is ABSENT, not malformed:
 * a screen's or a page's form posts every field it painted (development was red on this, 2026-11-18). A whole number a
 * form sends as text ('3') is that number.
 */
const blank = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim())
  || (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => x === undefined || x === null || (typeof x === 'string' && !x.trim())));
const wholeOf = (v) => (typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : v);
const readThing = (args) => {
  const ref = blank(args?.ref) ? undefined : args.ref;
  const okRef = ref === undefined
    || (ref && typeof ref === 'object' && typeof ref.type === 'string' && ref.type.trim() && typeof ref.ref === 'string' && ref.ref.trim());
  const q = blank(args?.quantity) ? undefined : wholeOf(args.quantity);
  const okQ = q === undefined || (Number.isInteger(q) && q >= 1);
  return { ok: Boolean(okRef && okQ), ref: okRef && ref ? { type: ref.type.trim(), ref: ref.ref.trim() } : null, quantity: okQ && Number.isInteger(q) ? q : 1, badRef: !okRef, badQuantity: !okQ };
};

// An item id (a ULID) — what a button carries; a person never types one.
const ID_SHAPED = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export function makeListsOps({ storeFor, peekStoreFor = null, t, activeCircle, localActor = 'me', passed = null, completeChore = null, addSubtask = null, openForWrite = null, now = Date.now } = {}) {
  // What a list may hold beyond its own entries and tasks: appointments (the calendar's `accepts` line). The READ ops look
  // (`peekStoreFor`, the agent's `circleStorePeek`): a read never builds a circle's store, the way the lists screens read;
  // a write opens its circle first, so its store is built by then.
  const svc = makeCircleLists({ storeFor, peekStoreFor, manifests: [calendarManifest] });
  // A call names its circle, or means the one the person is looking at. Named wins: an agent or a
  // journey acts on a circle it is not "in", and must be able to say which.
  const circleOf = (args) => args?.circleId ?? activeCircle?.() ?? null;
  // the door's person, or nobody (this device's own call)
  const doorPersonOf = (ctx) => (typeof ctx?.person === 'string' && ctx.person ? ctx.person : null);
  // WHO A WRITE RECORDS: the door's person (`ctx.person`, set by the host from who is asking) or the caller, else this
  // device's own maker in that circle (`localActor`, per circle: rowAuthor.js). No maker here: the op is refused with
  // `no-self` before anything is written (every op asks before its first write).
  const NO_SELF = Symbol('no-self');
  const writer = (circleId, ctx) => {
    const name = doorPersonOf(ctx) ?? (typeof ctx?.caller === 'string' && ctx.caller ? ctx.caller : null);
    const by = typeof localActor === 'function' ? localActor(circleId, name, { actAs: ctx?.actAs ?? null }) : (name ?? localActor);
    if (!by) throw NO_SELF;
    return by;
  };
  // this device's own maker in a circle: a tick by it is not "done by someone else"
  const selfIn = (circleId) => { try { return writer(circleId, null); } catch { return null; } };
  // may this caller see and restore every entry in the trash: an admin, or this device's own call (no door person)
  const seesAllTrash = async (ctx) => !doorPersonOf(ctx) || (typeof ctx?.personRole === 'function' && (await ctx.personRole()) === 'admin');
  // the lists removed in this circle that can still come back, and dropping those past the keep window
  const removedOf = async (circleId, type = 'removed-list') => ((await storeFor(circleId).listByType(type)) ?? []);
  // one sweep for everything kept aside — a removed list and an entry in the trash — past the one keep window
  const dropExpired = async (circleId) => {
    const keep = KEEP_ASIDE_MS;
    for (const type of ['removed-list', 'removed-entry']) {
      for (const r of await removedOf(circleId, type)) if (now() - (Number(r.removedAt) || 0) >= keep) await storeFor(circleId).delete(r.id);
    }
  };

  /** A person types a list's NAME; an id is what the app uses. Accept either. */
  // `look`: a READ op's (never builds the store; nothing before the circle opens); a write's helpers build (it opened first)
  const containersOf = (circleId, look) => (look ? svc.lookContainers(circleId) : svc.listContainers(circleId));
  const treeOf = (circleId, listId, look) => (look ? svc.lookTree(circleId, listId) : svc.tree(circleId, listId));
  const findList = async (circleId, ref, look = false) => {
    const containers = await containersOf(circleId, look);
    return containers.find((c) => c.id === ref)
      ?? containers.find((c) => String(c.text ?? '').toLowerCase() === String(ref).toLowerCase())
      ?? null;
  };

  /**
   * Where an add goes: a list by its name or id, else an ENTRY by its id when that entry takes entries of its own (a
   * sub-item): "+ add" on a row names the row's id. Only by id: a person's words name a list, never an entry to add under.
   */
  const findAddTarget = async (circleId, ref) => {
    const list = await findList(circleId, ref);
    if (list) return list;
    let entry = null;
    try { entry = await svc.storeFor(circleId).get(ref); } catch { entry = null; }
    if (!entry || entry.completedAt || entry.state === 'cancelled') return null;
    return (svc.acceptsFor(entry.type) ?? []).length ? entry : null;
  };

  /** A list's open entries (its direct children), oldest first. */
  const entriesOf = async (circleId, listId, look = false) => {
    const tree = await treeOf(circleId, listId, look);
    return (Array.isArray(tree?.children) ? tree.children : []).filter((c) => c && !c.completedAt && c.state !== 'cancelled');
  };
  /** An entry on a list, by its id or its words (`matchEntry`: exact words, else the one entry that contains them; several → which). */
  const findEntry = async (circleId, listId, ref) => matchEntry(await entriesOf(circleId, listId), ref, (c) => c.text, undefined, { partialAsks: true });
  /** An open entry on ANY of the circle's lists, by its id or its words — with the list that holds it. */
  const findAnyEntry = async (circleId, ref) => {
    const all = [];
    const listOf = new Map();
    for (const c of await svc.listContainers(circleId)) {
      for (const e of await entriesOf(circleId, c.id)) { all.push(e); listOf.set(e.id, c); }
    }
    const m = matchEntry(all, ref, (c) => c.text, undefined, { partialAsks: true });
    return { ...m, target: m.entry ? listOf.get(m.entry.id) ?? null : null };
  };
  /** Words that are part of one entry ask about it ("Bedoel je 'melk en kaas'?"); words that fit several ask which. */
  const which = (among) => (among.length === 1
    ? t('circle.lists.mean_this', { item: among[0].text ?? '' })
    : t('circle.lists.which_one', { options: choicesOf(among, (c) => c.text) }));
  /**
   * Why a named line is not open, in words. A button on an older list message names its line by ID, and someone else
   * may have ticked it (or taken it off) since: the reply says what happened to the LINE, by its words — never the id.
   * Words that name nothing are answered with the words the person typed.
   */
  const notOpen = async (circleId, item) => {
    let stored = null;
    try { stored = await svc.storeFor(circleId).get(item); } catch { stored = null; }
    if (stored?.completedAt) return t('circle.lists.already_done', { text: stored.text ?? '' });
    if (stored) return t('circle.lists.not_there', { item: stored.text ?? '' });
    if (ID_SHAPED.test(item)) return t('circle.lists.line_gone');
    return t('circle.lists.not_there', { item });
  };

  /**
   * The entry a call names, and the list that holds it — or the refusal. A person names the ENTRY ("verander melk in
   * halfvolle melk"); a list, when given, only tells two entries on different lists apart.
   */
  const locate = async (args) => {
    const circleId = circleOf(args);
    if (!circleId) return circleRequired(t);
    const item = String(args?.item ?? '').trim();
    if (!item) return { error: t('circle.lists.need_item') };
    const ref = String(args?.list ?? '').trim();
    if (!ref) {
      const { entry, among, target } = await findAnyEntry(circleId, item);
      if (!entry) return among.length ? { error: which(among) } : { error: await notOpen(circleId, item), notFound: true };
      return { circleId, target, entry };
    }
    const target = await findList(circleId, ref);
    if (!target) return { error: await noSuchList(circleId, ref) };
    const { entry, among } = await findEntry(circleId, target.id, item);
    if (!entry) return among.length ? { error: which(among) } : { error: ID_SHAPED.test(item) ? await notOpen(circleId, item) : t('circle.lists.no_such_entry', { item, name: target.text ?? ref }), notFound: true };
    return { circleId, target, entry };
  };

  /**
   * The refusal for a list that is not there. A person names a list by its words, and those are said back; the app
   * names one by its id (a tap), and an id is never said back: the row it names is worded by what became of it (done,
   * gone), else a plain line.
   */
  const noSuchList = async (circleId, ref) => (ID_SHAPED.test(ref) ? notOpen(circleId, ref) : t('circle.lists.no_such_list', { name: ref }));

  /** An add under a task: the tasks app's `addSubtask` makes the subtask (its rules: who may, how deep), worded here. */
  const subtaskAdd = async ({ circleId, target, ref, text, ctx }) => {
    const name = target.text ?? ref;
    if (typeof addSubtask !== 'function') return { ok: false, error: t('circle.lists.not_accepted', { name }) };
    const r = await addSubtask({ circleId, parentId: target.id, text, ctx });
    // a refusal the op words by its key (`errorKey`) is said in the person's language, here and on the act line
    if (!r || r.ok === false || typeof r.error === 'string') {
      const key = typeof r?.errorKey === 'string' && r.errorKey ? r.errorKey : null;
      return { ok: false, error: key ? t(key) : (r?.error ?? t('circle.lists.not_accepted', { name })), ...(key ? { errorKey: key } : {}), ...(r?.code ? { code: r.code } : {}) };
    }
    if (r.queued) return { ok: true, queued: true, kind: 'task', entry: text, list: name, message: t('circle.lists.subtask_held', { text, name }) };
    // a claimant not confirmed yet gets a PROVISIONAL subtask: it shows under the task once the claim is confirmed, so
    // the answer says it waits, never a plain "added" for something the person does not see yet
    if (r.provisional) return { ok: true, provisional: true, itemId: r.task?.id ?? null, kind: 'task', entry: text, list: name, message: t('circle.lists.subtask_provisional', { text, name }) };
    return { ok: true, itemId: r.task?.id ?? null, kind: 'task', entry: text, list: name, message: t('circle.lists.added', { text, name }) };
  };

  const ops = {
    createList: async (args, ctx) => {
      const circleId = circleOf(args);
      const text = String(args?.text ?? '').trim();
      if (!circleId) return circleRequired(t);
      if (!text) return { ok: false, error: t('circle.lists.need_name') };
      // What a bare add to it makes (a chores list: `task`) — one of the kinds a list accepts, else ignored.
      const defaultChild = typeof args?.defaultChild === 'string' && args.defaultChild.trim() ? args.defaultChild.trim() : undefined;
      const made = await svc.createList(circleId, text, writer(circleId, ctx), defaultChild ? { defaultChild } : undefined);
      return { ok: true, itemId: made?.id ?? null, message: t('circle.lists.made', { name: text }) };
    },

    addToList: async (args, ctx) => {
      const circleId = circleOf(args);
      const text = String(args?.text ?? '').trim();
      const ref = String(args?.list ?? '').trim();
      if (!circleId) return circleRequired(t);
      if (!text || !ref) return { ok: false, error: t('circle.lists.need_list_and_text') };
      const thingIn = readThing(args);
      if (thingIn.badRef) return { ok: false, error: t('circle.lists.bad_ref') };
      if (thingIn.badQuantity) return { ok: false, error: t('circle.lists.bad_quantity') };
      const target = await findAddTarget(circleId, ref);
      if (!target) return { ok: false, error: await noSuchList(circleId, ref) };
      // WHICH KIND of child is the container's `accepts` policy's decision, not this handler's: `hint`
      // names one of the kinds that container accepts, and absent it the policy's default child wins.
      const kind = String(args?.kind ?? '').trim() || undefined;
      // An appointment needs a time: a bare add to a list whose entries are events (the Agenda) goes through the
      // calendar's own add, which asks when — never as an event with no date.
      if ((kind ?? target.defaultChild) === 'calendar-event') return { ok: false, error: t('circle.calendar.say_when', { name: target.text ?? ref }) };
      // The same THING already open on this list (by its reference, never by what it is): its quantity goes up.
      if (thingIn.ref) {
        const held = (await entriesOf(circleId, target.id)).find((c) => { const th = thingOf(c); return th && th.type === thingIn.ref.type && th.ref === thingIn.ref.ref; });
        if (held) {
          const quantity = quantityOf(held) + thingIn.quantity;
          const by = writer(circleId, ctx);
          await svc.storeFor(circleId).put({ ...held, quantity }, { by });
          return { ok: true, itemId: held.id, duplicate: true, quantity, entry: held.text ?? text, list: target.text ?? ref,
            message: t('circle.lists.quantity_raised', { item: held.text ?? text, list: target.text ?? ref, quantity }) };
        }
      }
      // The same words already open on this list: not a second entry (the walk: "lamp vervangen" twice on Klusjes).
      // An add that names a thing is matched by the thing above, never by its words.
      const same = thingIn.ref ? null : (await entriesOf(circleId, target.id)).find((c) => String(c.text ?? '').trim().toLowerCase() === text.toLowerCase());
      if (same) return { ok: true, itemId: same.id, duplicate: true, message: t('circle.lists.already_there', { item: same.text ?? text, list: target.text ?? ref }) };
      // who added it: the door's person (the id the tasks record — the bot's own key is nobody), else this device's own
      const made = await svc.addItem(circleId, target.id, text, writer(circleId, ctx), { ...(kind ? { hint: kind } : {}), ...(thingIn.ref ? { ref: thingIn.ref } : {}), quantity: thingIn.quantity });
      if (!made) return { ok: false, error: t('circle.lists.not_accepted', { name: target.text ?? ref }) };
      // A kind another app's verb makes (a task's subtask): that op makes it, as the person; its refusal is the add's
      if (made.through) return subtaskAdd({ circleId, target, ref, text: made.through.text, ctx });
      return {
        ok: true, itemId: made.id ?? null, kind: made.type ?? null,
        // what was put on which list: the door words it (`replyLine`), folding several adds into one line
        entry: text, list: target.text ?? ref, ...(thingIn.quantity > 1 ? { quantity: thingIn.quantity } : {}),
        message: t('circle.lists.added', { text: entryWords({ text, quantity: thingIn.quantity }), name: target.text ?? ref }),
      };
    },

    listLists: async (args) => {
      const circleId = circleOf(args);
      if (!circleId) return circleRequired(t);
      const containers = await containersOf(circleId, true);
      return { ok: true, items: containers.map((c) => ({ id: c.id, label: c.text ?? c.id, type: c.type })) };
    },

    /**
     * A line becomes a chore, in place: the same item (id, list, words), its type now `task` — what someone means when
     * they say who does it or when. A chore stays one (`already`); an appointment is its own type and stays it. Who and
     * when are the chore's own verbs' to set, after this (the door's add, or the person's call, passes them on).
     */
    makeChore: async (args, ctx) => {
      const at = await locate(args);
      if (at.error) return { ok: false, error: at.error, ...(at.notFound ? { code: 'not-found' } : {}) };
      const { circleId, entry } = at;
      if (entry.type === 'task') return { ok: true, itemId: entry.id, kind: 'task', already: true, entry: entry.text ?? '', message: t('circle.lists.chore_already', { text: entry.text ?? '' }) };
      if (entry.type !== 'list-item') return { ok: false, error: t('circle.lists.not_a_line', { text: entry.text ?? '' }) };
      // the item as stored (the tree's rows are projections), every field kept, the type changed
      const store = svc.storeFor(circleId);
      const stored = await store.get(entry.id);
      if (!stored) return { ok: false, error: t('circle.lists.not_there', { item: entry.text ?? '' }), code: 'not-found' };
      await store.put({ ...stored, type: 'task' }, { by: writer(circleId, ctx) });
      return { ok: true, itemId: entry.id, kind: 'task', entry: entry.text ?? '', message: t('circle.lists.chore_made', { text: entry.text ?? '' }) };
    },

    /**
     * At a shop ("ik ben bij de Lidl"): the household's general shopping list AND every list whose name mentions that
     * shop — what to buy here. A shop no list mentions is `not-found` (the door hands such words to the model).
     */
    shopVisit: async (args) => {
      const circleId = circleOf(args);
      if (!circleId) return circleRequired(t);
      const shop = String(args?.shop ?? '').trim();
      if (!shop) return { ok: false, error: t('circle.lists.need_list_and_text') };
      const containers = (await containersOf(circleId, true)).filter((c) => c.type === 'list');
      const lower = shop.toLowerCase();
      const own = containers.filter((c) => String(c.text ?? '').toLowerCase().includes(lower));
      if (!own.length) return { ok: false, code: 'not-found', error: t('circle.lists.no_shop_list', { shop }) };
      const general = String(args?.general ?? '').trim();
      const generalList = general ? containers.find((c) => String(c.text ?? '').toLowerCase() === general.toLowerCase() && !own.includes(c)) : null;
      const parts = [];
      for (const list of [...(generalList ? [generalList] : []), ...own]) {
        const open = await entriesOf(circleId, list.id, true);
        parts.push(open.length ? t('circle.lists.shop_part', { list: list.text, items: open.map((c) => entryWords(c)).filter(Boolean).join(', ') }) : t('circle.lists.shop_part_empty', { list: list.text }));
      }
      return { ok: true, message: parts.join('\n') };
    },

    markListItemDone: async (args, ctx) => {
      // Never "done" for an entry that is not there: nothing would have been ticked.
      const at = await locate(args);
      if (at.error) return { ok: false, error: at.error, ...(at.notFound ? { code: 'not-found' } : {}) };
      // A chore is ticked by the chore's own verb (its rules, its state, its reply) — one entry point, the noun's verb
      // underneath — as the person asking.
      if (at.entry.type === 'task' && typeof completeChore === 'function') return completeChore({ circleId: at.circleId, entry: at.entry, ctx });
      // who ticked it: the door's person, as who added it (the history read says it, through the door's ceiling only)
      await svc.markDone(at.circleId, at.entry.id, writer(at.circleId, ctx));
      // the reply names what was ticked — the entry found, not the words it was asked by
      return { ok: true, entry: at.entry.text ?? '', list: at.target?.text ?? null, message: t('circle.lists.done_named', { text: at.entry.text ?? '' }) };
    },

    /**
     * What was DONE in the last days ("wat is er deze week gedaan"): every ticked or completed entry of the window, on
     * one list or all — what, which list, when, and the doer's id when a person did it (the door's ceiling turns that
     * into words a reader may see; never a name from here). A done entry stays in the store: the "passed" setting hides
     * it from the list, and this reads it.
     */
    listDone: async (args) => {
      const circleId = circleOf(args);
      if (!circleId) return circleRequired(t);
      const days = Math.min(31, Math.max(1, Math.round(Number(args?.days) || 7)));
      const since = now() - days * 86_400_000;
      // this device's own ticks name no doer (as before: they were stamped 'me'; now the circle's self)
      const mine = selfIn(circleId);
      const ref = String(args?.list ?? '').trim();
      const containers = await containersOf(circleId, true);
      const lists = ref ? containers.filter((c) => c.id === ref || String(c.text ?? '').toLowerCase() === ref.toLowerCase()) : containers;
      if (ref && !lists.length) return { ok: false, error: await noSuchList(circleId, ref) };
      const items = [];
      for (const list of lists) {
        const tree = await treeOf(circleId, list.id, true);
        for (const c of (Array.isArray(tree?.children) ? tree.children : [])) {
          if (!c?.completedAt || c.state === 'cancelled') continue;
          const at = new Date(c.completedAt).getTime();
          if (!Number.isFinite(at) || at < since) continue;
          const by = typeof c.completedBy === 'string' && c.completedBy && c.completedBy !== LOCAL_ME && c.completedBy !== mine ? c.completedBy : null;
          items.push({ id: c.id, label: c.text ?? c.id, type: c.type, list: list.text ?? null, doneAt: new Date(at).toISOString(), ...(by ? { doneBy: by } : {}) });
        }
      }
      items.sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
      return { ok: true, days, ...(ref ? { list: lists[0].text ?? ref } : {}), items };
    },

    listEntries: async (args) => {
      const circleId = circleOf(args);
      if (!circleId) return circleRequired(t);
      const ref = String(args?.list ?? '').trim();
      const target = ref ? await findList(circleId, ref, true) : null;
      if (!target) return { ok: false, error: await noSuchList(circleId, ref) };
      // the list's own name goes with its entries: a read of five lists says which is which
      if (typeof passed !== 'function') {
        const open = await entriesOf(circleId, target.id, true);
        return { ok: true, title: target.text ?? ref, items: open.map((c) => ({ id: c.id, label: entryWords(c) || c.id, type: c.type, ...entryFacts(c), ...holdersOf(c) })) };
      }
      // A household bot: what is done (ticked, completed) or has passed (an appointment before now) follows its setting.
      const { mode, days } = passed();
      const now = Date.now();
      const keepMs = Math.max(0, Number(days) || 0) * 86_400_000;
      const tree = await treeOf(circleId, target.id, true);
      const items = [];
      for (const c of (Array.isArray(tree?.children) ? tree.children : [])) {
        if (!c || c.state === 'cancelled') continue;
        const doneAt = c.completedAt ? new Date(c.completedAt).getTime() : null;
        const startAt = c.type === 'calendar-event' && c.startsAt ? new Date(c.startsAt).getTime() : null;
        const at = doneAt ?? (startAt !== null && startAt < now ? startAt : null);
        if (at === null) { items.push({ id: c.id, label: entryWords(c) || c.id, type: c.type, ...entryFacts(c), ...holdersOf(c) }); continue; }
        if (mode === 'delete') { await svc.remove(circleId, c.id); continue; }
        if (mode === 'keep' || now - at < keepMs) {
          items.push({ id: c.id, label: t(doneAt !== null ? 'circle.lists.entry_done' : 'circle.lists.event_passed', { text: entryWords(c) || c.id }), type: c.type, done: true });
        }
      }
      return { ok: true, title: target.text ?? ref, items };
    },

    removeList: async (args, ctx) => {
      const circleId = circleOf(args);
      if (!circleId) return circleRequired(t);
      const ref = String(args?.list ?? '').trim();
      const target = ref ? await findList(circleId, ref) : null;
      // a fixed code beside the words: a toolbox's page (and any caller) tells "no such list" from other refusals
      if (!target) return { ok: false, code: 'not-found', error: await noSuchList(circleId, ref) };
      // What goes: the list, and every item under it that has no parent left once it is gone (children of children
      // too). An item on another list as well is detached from this one and stays there.
      const store = svc.storeFor(circleId);
      const removing = [target.id];
      const gone = new Set(removing);
      const kept = new Set();
      for (let i = 0; i < removing.length; i++) {
        const parent = await store.get(removing[i]);
        for (const id of childIdsOf(parent)) {
          const child = await store.get(id);
          if (!child || gone.has(id)) continue;
          if ((Array.isArray(child.containedBy) ? child.containedBy : []).some((p) => !gone.has(p))) { kept.add(id); continue; }
          kept.delete(id); gone.add(id); removing.push(id);
        }
      }
      const items = (await Promise.all(removing.slice(1).map((id) => store.get(id)))).filter(Boolean);
      const chores = items.filter((i) => i.type === 'task');
      const held = chores.filter((c) => (Array.isArray(c.assignees) && c.assignees.length) || c.assignee).length;
      const vars = { list: target.text ?? ref, entries: items.length - chores.length, chores: chores.length, held, kept: kept.size };
      // the confirm asks with the counts: a read, through the same gate as the removal
      if (args?.preview) {
        const what = [
          ...(vars.entries ? [t('circle.lists.remove_count_entries', { count: vars.entries })] : []),
          ...(vars.chores ? [`${t('circle.lists.remove_count_chores', { count: vars.chores })}${held ? ` (${t('circle.lists.remove_count_held', { count: held })})` : ''}`] : []),
        ];
        const ask = what.length ? t('circle.lists.remove_list_confirm_counts', { list: vars.list, what: what.join(', ') }) : t('circle.lists.remove_list_confirm', { list: vars.list });
        return { ok: true, vars, message: vars.kept ? `${ask} ${t('circle.lists.remove_count_kept', { count: vars.kept })}` : ask };
      }
      // kept aside, whole, so it can be put back for a while: the list first, then what went with it
      const whole = (await Promise.all(removing.map((id) => store.get(id)))).filter(Boolean);
      await store.put({
        id: `removed-list-${target.id}`, type: 'removed-list', listId: target.id, name: String(target.text ?? ref),
        removedAt: now(), removedBy: doorPersonOf(ctx), items: whole, keptIds: [...kept],
      }, { by: writer(circleId, ctx) });
      for (const id of removing) await deleteContainer(store, id);
      await dropExpired(circleId);
      return { ok: true, message: t('circle.lists.list_removed', { name: target.text ?? ref, days: KEEP_ASIDE_DAYS }), vars };
    },

    /**
     * Put a removed list back (`/list-restore Feest`): its lines, chores and appointments under their own ids, and an item
     * that stayed on another list linked to it again. Without a name: what can come back, a button each.
     */
    restoreList: async (args, ctx) => {
      const circleId = circleOf(args);
      if (!circleId) return circleRequired(t);
      await dropExpired(circleId);
      const removed = (await removedOf(circleId)).sort((a, b) => b.removedAt - a.removedAt);
      const ref = String(args?.list ?? '').trim();
      if (!ref) {
        if (!removed.length) return { ok: true, message: t('circle.lists.restore_none'), quickReplies: [] };
        return {
          ok: true,
          message: [t('circle.lists.restore_offer'), ...removed.map((r) => `· ${r.name}`)].join('\n'),
          quickReplies: removed.map((r) => ({ label: r.name, slash: `/list-restore ${r.name}` })),
        };
      }
      const want = ref.toLowerCase();
      const rec = removed.find((r) => r.name.toLowerCase() === want) ?? removed.find((r) => r.name.toLowerCase().includes(want));
      if (!rec) return { ok: false, error: t('circle.lists.restore_not_found', { name: ref }), code: 'not-found' };
      if (await findList(circleId, rec.name)) return { ok: false, error: t('circle.lists.restore_name_taken', { name: rec.name }) };
      const store = svc.storeFor(circleId);
      for (const item of rec.items) await store.put(item, { by: writer(circleId, ctx) });
      for (const id of rec.keptIds ?? []) if (await store.get(id)) await contain(store, rec.listId, id);
      await store.delete(rec.id);
      return { ok: true, message: t('circle.lists.list_restored', { name: rec.name, count: rec.items.length - 1 }) };
    },

    removeFromList: async (args, ctx) => {
      const at = await locate(args);
      if (at.error) return { ok: false, error: at.error, ...(at.notFound ? { code: 'not-found' } : {}) };
      const store = svc.storeFor(at.circleId);
      const stored = await store.get(at.entry.id);
      const deleter = doorPersonOf(ctx);
      const said = { text: at.entry.text ?? '', name: at.target.text ?? '' };
      // someone else's entry goes to the trash: kept aside, whole, out of every read, for its creator or an admin to put
      // back (`restoreEntry`) — the same keep-aside, window and sweep as a removed list. One's own (or this device's own
      // call): gone, as before.
      if (stored && deleter && deleter !== stored.createdBy) {
        await store.put({
          id: `removed-entry-${stored.id}`, type: 'removed-entry', entryId: stored.id, listId: at.target.id, listName: String(at.target.text ?? ''),
          name: String(stored.text ?? stored.title ?? ''), removedAt: now(), removedBy: deleter, createdBy: stored.createdBy ?? null, items: [stored],
        }, { by: deleter });
        await svc.remove(at.circleId, stored.id);
        await dropExpired(at.circleId);
        return { ok: true, trashed: true, entry: said.text, list: said.name, message: t('circle.lists.removed_to_trash', { ...said, days: KEEP_ASIDE_DAYS }) };
      }
      await svc.remove(at.circleId, at.entry.id);
      return { ok: true, entry: said.text, list: said.name, message: t('circle.lists.removed', said) };
    },

    /**
     * The trash (`/prullenbak`): an entry someone took off another person's list. Without words: what the caller may put
     * back — an admin all of it, anyone else what they made — a button each, and who took it off (the door words it).
     * With words: that entry back on its list, under its own id. Past the keep window it is gone for good.
     */
    restoreEntry: async (args, ctx) => {
      const circleId = circleOf(args);
      if (!circleId) return circleRequired(t);
      await dropExpired(circleId);
      const me = doorPersonOf(ctx);
      const all = await seesAllTrash(ctx);
      const mine = (await removedOf(circleId, 'removed-entry')).filter((r) => all || r.createdBy === me).sort((a, b) => b.removedAt - a.removedAt);
      const ref = String(args?.item ?? '').trim();
      if (!ref) {
        if (!mine.length) return { ok: true, message: t('circle.lists.trash_none'), items: [], quickReplies: [] };
        return {
          ok: true,
          message: t('circle.lists.trash_offer', { days: KEEP_ASIDE_DAYS }),
          items: mine.map((r) => ({ id: r.id, label: r.name, list: r.listName, removedAt: new Date(r.removedAt).toISOString(), ...(r.removedBy ? { removedBy: r.removedBy } : {}) })),
          quickReplies: mine.map((r) => ({ label: r.name, slash: `/prullenbak ${r.name}` })),
        };
      }
      const want = ref.toLowerCase();
      const rec = mine.find((r) => r.id === ref) ?? mine.find((r) => r.name.toLowerCase() === want) ?? mine.find((r) => r.name.toLowerCase().includes(want));
      if (!rec) return { ok: false, error: t('circle.lists.trash_not_found', { item: ref }), code: 'not-found' };
      const store = svc.storeFor(circleId);
      if (!(await store.get(rec.listId))) return { ok: false, error: t('circle.lists.trash_list_gone', { item: rec.name, list: rec.listName }) };
      for (const item of rec.items) await store.put(item, { by: writer(circleId, ctx) });
      await contain(store, rec.listId, rec.entryId);
      await store.delete(rec.id);
      return { ok: true, entry: rec.name, list: rec.listName, message: t('circle.lists.trash_restored', { item: rec.name, list: rec.listName }) };
    },

    editEntry: async (args, ctx) => {
      const text = String(args?.text ?? '').trim();
      // a new time: an appointment moves (keeping its length), a chore gets a new due — the line's time, as its words
      const when = args?.when ? parseDateInput(args.when) : null;
      if (args?.when && !when) return { ok: false, error: t('circle.lists.need_list_and_text') };
      // how many: a whole number of at least one, or absent (the same reading an add makes: `readThing`)
      const q = blank(args?.quantity) ? undefined : wholeOf(args.quantity);   // a form's empty field is absent (readThing)
      const hasQuantity = q !== undefined;
      if (hasQuantity && !(Number.isInteger(q) && q >= 1)) return { ok: false, error: t('circle.lists.bad_quantity') };
      if (!text && !when && !hasQuantity) return { ok: false, error: t('circle.lists.need_list_and_text') };
      const at = await locate(args);
      if (at.error) return { ok: false, error: at.error, ...(at.notFound ? { code: 'not-found' } : {}) };
      const timed = {};
      if (when && at.entry.type === 'calendar-event') {
        const length = Math.max(0, new Date(at.entry.endsAt ?? at.entry.startsAt).getTime() - new Date(at.entry.startsAt).getTime());
        // only a day said ("zet de tandarts op vrijdag"): the day moves, its time of day stays (14:00 is still 14:00)
        const start = new Date(when);
        if (!hasTimeOfDay(args.when)) { const was = new Date(at.entry.startsAt); start.setHours(was.getHours(), was.getMinutes(), 0, 0); }
        Object.assign(timed, { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + (length || 3_600_000)).toISOString() });
      } else if (when) {
        Object.assign(timed, { dueAt: when });
      }
      const words = text || at.entry.text || at.entry.title || '';
      // stored only above one (absent = one), as an add stores it
      const { quantity: _was, ...rest } = at.entry;
      const counted = hasQuantity ? (q > 1 ? { ...rest, quantity: q } : rest) : at.entry;
      await svc.storeFor(at.circleId).put({ ...counted, ...(text ? { text, ...(at.entry.type === 'calendar-event' ? { title: text } : {}) } : {}), ...timed }, { by: writer(at.circleId, ctx) });
      const shown = entryWords({ text: words, quantity: hasQuantity ? q : at.entry.quantity });
      return { ok: true, message: t('circle.lists.edited', { text: shown, name: at.target.text ?? '' }) };
    },

    /**
     * The reminders everyone it is for gets for one entry, in a person's words; "gewoon" drops them (the usual ones
     * apply again). The household's statement about the item, so it syncs like its words.
     */
    entryReminders: async (args, ctx) => {
      const words = String(args?.reminders ?? '').trim();
      const usual = /^(gewoon|normaal|usual|normal)$/i.test(words);
      const reminders = usual ? null : reminderLayerFromWords(words);
      if (!usual && !reminders) return { ok: false, error: t('circle.bot.reminders_usage') };
      const at = await locate(args);
      if (at.error) return { ok: false, error: at.error, ...(at.notFound ? { code: 'not-found' } : {}) };
      const { reminders: _old, ...entry } = at.entry;
      await svc.storeFor(at.circleId).put(reminders ? { ...entry, reminders } : entry, { by: writer(at.circleId, ctx) });
      const name = at.entry.text ?? at.entry.title ?? '';
      return { ok: true, message: reminders ? t('circle.lists.reminders_set', { text: name, rules: describeRules(reminders.rules, t) + (reminders.mode === 'add' ? ` (${t('circle.lists.reminders_on_top')})` : '') }) : t('circle.lists.reminders_usual', { text: name }) };
    },

    /** The service itself, for a screen that projects containers (a read, not a second write path). */
    _service: svc,
  };
  // no maker here (`writer` threw before the first write): said, never written; an op that writes into a circle opens
  // it first (an open that fails: the write lands here, and reaches a member when they next catch up from this device)
  for (const [id, handler] of Object.entries(ops)) {
    ops[id] = async (args, ctx) => {
      const into = typeof openForWrite === 'function' ? circleWriteTarget({ app: 'lists', op: id, args, manifests: [listsManifest], activeCircle }) : null;
      // a circle the person LEFT (or was removed from) is refused here, with the reason, before anything is written
      let opened = null;
      if (into) { try { opened = await openForWrite(into.circleId); } catch { /* the write still lands here */ } }
      const refused = opened?.refused ? WRITE_REFUSED[opened.refused] : null;
      if (refused) return { ok: false, code: refused.code, error: t(refused.key) };
      try { return await handler(args, ctx); } catch (err) {
        if (err === NO_SELF) return { ok: false, code: 'no-self', error: t('circle.lists.no_self') };
        throw err;
      }
    };
  }
  return ops;
}

/**
 * "+ ADD" FROM A LIST SCREEN, both shells: the add through the one op, and what the input keeps after it. The typed
 * text is cleared only when the add answered ok; a refusal leaves it, so nothing the person typed is lost to a refusal
 * (seen 2026-11-27: the text went with the error). The shells paint `keepText`, and a refusal through the shared act
 * line (`actStateLine`: "That did not work." with the op's own worded refusal); a throw is a fixed code, never its text.
 * @param {{ callSkill: Function, circleId: string, target: string, text: string, hint?: string|null }} a
 * @returns {Promise<{ result: object|null, keepText: string }>}
 */
export async function submitListAdd({ callSkill, circleId, target, text, hint = null } = {}) {
  const typed = String(text ?? '').trim();
  if (!typed || !target || typeof callSkill !== 'function') return { result: null, keepText: typed };
  let result = null;
  try {
    result = await callSkill('lists', 'addToList', { circleId, list: target, text: typed, ...(hint ? { kind: hint } : {}) }, { door: 'tap' });
  } catch (err) {
    // a person never reads a thrown error: the log keeps it, the screen says its own plain line (the code says why)
    console.warn(`[lists] the add threw: ${err?.message ?? err}`);
    result = { ok: false, code: 'threw' };
  }
  return { result, keepText: result?.ok === true ? '' : typed };
}

/**
 * The `addSubtask` seam every composition hands `makeListsOps`: an add under a task goes to the tasks app's own spawn
 * op through the waist, as the person who asked (the door's context passes on). `callSkill` is the agent's own waist,
 * not a shell's act-painting wrapper: the lists' add is the act the person took, this is how it is carried out.
 * @param {(app: string, op: string, args: object, ctx?: object) => Promise<object>} callSkill
 */
export function subtaskThroughTasks(callSkill) {
  return ({ circleId, parentId, text, ctx }) => callSkill('tasks', 'addSubtask', { circleId, parentTaskId: parentId, text }, ctx);
}

/**
 * WHO IS LOOKING at a circle's Lists view, asked once for both shells: who this device is in that circle (`self`, a
 * persona's circle: the persona; else `whoAmI`) and whether the roster calls them an admin (`viewerAdminState`). The
 * tree's "+ add" under a task asks this viewer the subtask op's own rule. Nothing known is `{ id: null, isAdmin: null }`:
 * no "+ add" under a task, never a guess.
 * @param {string} circleId
 * @param {{ callSkill?: Function, self?: string|null }} a
 * @returns {Promise<{ id: string|null, isAdmin: boolean|null }>}
 */
export async function listsViewer(circleId, { callSkill, self = null } = {}) {
  let id = typeof self === 'string' && self ? self : null;
  if (!id && typeof callSkill === 'function') {
    try { const r = await callSkill('pinboard', 'whoAmI', {}); id = r?.webid ?? r?.webId ?? null; } catch { id = null; }
  }
  if (!id) return { id: null, isAdmin: null };
  return { id, isAdmin: await viewerAdminState(circleId, { callSkill, self: id }) };
}

/**
 * The viewer a lists view KEEPS, per circle (both shells' lists views hold one): `now(circleId)` answers `listsViewer`
 * for that circle, kept once it is known (an id and an admin state) and asked again while the roster has not answered.
 * Keyed by the circle, so a view that stays open while the person moves on never carries one circle's answer (a
 * persona, an admin) into another.
 * @param {{ callSkill?: Function, selfIn?: (circleId: string) => string|null }} a
 */
export function createListsViewer({ callSkill, selfIn = null } = {}) {
  const known = new Map();   // circleId → a viewer fully known
  return {
    async now(circleId) {
      const held = known.get(circleId);
      if (held) return held;
      let self = null;
      try { self = typeof selfIn === 'function' ? selfIn(circleId) : null; } catch { self = null; }
      const viewer = await listsViewer(circleId, { callSkill, self });
      if (viewer.id && viewer.isAdmin !== null) known.set(circleId, viewer);
      return viewer;
    },
  };
}

export default makeListsOps;
