/**
 * botThreads — each person's conversation with a door's assistant, kept across restarts.
 *
 * A door that is not a circle (the box's Telegram chat) had its memory in a Map inside the engine and its pending
 * ask in a Map inside the runner, so a restart forgot every conversation and every half-answered question. Now:
 *   - the TURNS are `assistant-turn` entries on the device log, carrying the thread id and no circle: nothing that
 *     re-sends a circle's chat picks them up, and on the box the log is sealed at rest. They are NOT the record: what a
 *     turn did (a list line, an appointment, a setting) is a store row and stays; the words are plumbing to it — the
 *     chat retention class, so they age out on the device's chat window through the log's own compactor. Memory is a
 *     PROJECTION over them — the last turns of one thread inside that window — the same shape web's circle memory
 *     reads from its rows. A person empties their own thread with `/vergeet` (`forget`), the log's own purge, scoped.
 *   - the thread's SETTINGS — its memory mode, its language, the ask it is waiting on — are one `chat-thread` row
 *     per thread, in a store the host hands in (sealed on the box).
 * A thread is one person's: the door keys it by the person it admitted (their contact id), so what one person said
 * is never the memory of another's turn.
 *
 * MEMORY MODES (the person chooses; the admin's default is `assistant.memoryDefault`):
 *   - `short` — the last turns are sent with every call (the model remembers nothing between calls);
 *   - `off`   — no turn is kept and none is sent: every line stands alone. What the person adds to a list is still
 *               the household's and stays; only the conversation is not kept;
 *   - `long`  — short, plus what the bot knows about the household once that exists; until then it reads as short.
 */
import { isReminderRule } from '@onderling/item-types';
import { isQuietHours } from './botSettings.js';
import { addUsage as addCounts, emptyUsage, monthOf } from './botUsage.js';
import { SURFACE_PREFS } from './surfacePref.js';
import { ASSISTANT_MEMORY_TURNS } from './assistantEngine.js';

/** The entry kind a turn is written as (the dictionary's row: `@onderling/item-store` entryKinds). */
export const ASSISTANT_TURN_KIND = 'assistant-turn';

export const MEMORY_MODES = Object.freeze(['off', 'short', 'long']);
export const DEFAULT_MEMORY_MODE = 'short';
/** The admin's default mode — a parameter (`paramsService`), read by the door at each turn. */
export const ASSISTANT_MEMORY_DEFAULT_KEY = 'assistant.memoryDefault';
import { THREAD_LANGS } from './threadLangs.js';
export { THREAD_LANGS };

const isMode = (m) => MEMORY_MODES.includes(m);

/**
 * The settings a person chooses for their thread, each with the test that it differs from the standard: what a dropped
 * row (`drop`) gives back to the standard, so the reply can say so. Memory is compared by the mode in force.
 */
const CHOSEN_SETTINGS = Object.freeze({
  lang:            (v) => v != null,
  reminders:       (v) => v != null && v !== 'on',
  overview:        (v) => v === 'on',
  view:            (v) => v != null && v !== 'inline',
  quiet:           (v) => v != null,
  reminderDefault: (v) => v != null,
  reminderExtras:  (v) => v != null && Object.keys(v).length > 0,
});

/**
 * Rows by id kept in a DataSource (a sealed one on the box), one path per row — the door's thread rows, its
 * admission state.
 * @param {{read:Function, write:Function, list:Function}} ds
 * @param {string} [prefix]
 */
/** A reminder layer as the thread row keeps it: a mode and rules of the closed vocabulary — anything else is refused. */
function checkLayer(layer) {
  if (layer?.mode !== 'replace' && layer?.mode !== 'add') throw new TypeError(`botThreads: a reminder layer's mode is replace or add, not "${layer?.mode}"`);
  const rules = Array.isArray(layer.rules) ? layer.rules : [];
  const bad = rules.find((r) => !isReminderRule(r));
  if (bad !== undefined) throw new TypeError(`botThreads: "${bad}" is not a reminder rule`);
  return { mode: layer.mode, rules: [...new Set(rules)] };
}

/** Where a thread's row sits in a data source (`dataSourceRowStore`): the prefix, then the thread id URI-encoded. */
export const THREAD_ROW_PREFIX = 'mem://basis/bot-threads/';

export function dataSourceRowStore(ds, prefix = THREAD_ROW_PREFIX) {
  const pathOf = (id) => `${prefix}${encodeURIComponent(id)}`;
  const parse = (v) => { if (v == null) return null; try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };
  return {
    async get(id) { return parse(await ds.read(pathOf(id))); },
    async put(row) { await ds.write(pathOf(row.id), JSON.stringify(row)); return row; },
    async remove(id) { await ds.delete(pathOf(id)); },
    async list() {
      const rows = [];
      for (const p of await ds.list(prefix)) { const r = parse(await ds.read(p)); if (r?.id) rows.push(r); }
      return rows;
    },
  };
}

/** A store that keeps nothing past the process (tests, a door without a data dir). */
export function memoryThreadStore() {
  const m = new Map();
  return {
    async get(id) { return m.get(id) ?? null; },
    async put(row) { m.set(row.id, row); return row; },
    async remove(id) { m.delete(id); },
    async list() { return [...m.values()]; },
  };
}

/**
 * @param {object} a
 * @param {{append:Function, query:Function}} a.eventLog  the device log the turns are kept on
 * @param {{get:Function, put:Function, list:Function}} [a.store]  the thread rows
 * @param {(threadId: string) => unknown} [a.memoryDefault]  the default mode for a thread with no setting (the admin's
 *   parameter); invalid → `short`
 * @param {number} [a.memoryTurns]
 * @param {() => number} [a.now]
 * @param {(msg: string, err?: unknown) => void} [a.onWarn]
 */
/** The row that holds the household's model-use total (no person's: a thread id never has this shape). */
const HOUSEHOLD_ROW = '(household)';

export function createBotThreads({ eventLog, store = memoryThreadStore(), memoryDefault = () => DEFAULT_MEMORY_MODE, memoryTurns = ASSISTANT_MEMORY_TURNS, now = Date.now, onWarn = null } = {}) {
  if (!eventLog || typeof eventLog.append !== 'function' || typeof eventLog.query !== 'function') {
    throw new TypeError('createBotThreads: an event log with append + query is required');
  }
  const warn = typeof onWarn === 'function' ? onWarn : (m, e) => console.warn(m, e?.message ?? e ?? '');
  const rows = new Map();   // id → the thread row (the store's, kept here so a turn reads it without waiting)
  let seq = 0;

  const rowOf = (id) => rows.get(id) ?? { id, type: 'chat-thread', name: id };
  // the store's writes in the order they were made, so a row dropped (`drop`) is not put back by a save still under way
  let writes = Promise.resolve();
  function save(row) {
    rows.set(row.id, row);
    writes = writes.then(() => store.put(row)).catch((e) => warn(`[bot-threads] ${row.id}: not saved`, e));
    return row;
  }
  const modeOf = (id) => {
    const own = rows.get(id)?.memory;
    if (isMode(own)) return own;
    const d = memoryDefault(id);   // the default may differ per thread (a row set aside: `plusThreadsStore.js`)
    return isMode(d) ? d : DEFAULT_MEMORY_MODE;
  };

  return {
    /** Read the stored rows once, before the door answers anyone. */
    async load() {
      for (const r of await store.list()) if (r?.id) rows.set(r.id, r);
      return rows.size;
    },
    /**
     * Drop one thread's row, here and in the store: its settings (memory mode, language and the rest) go with it, so
     * nothing a backup or the history mirror's head carries shows the thread was there (`/vergeet`). A later turn
     * starts a new row, with the defaults. Says what went back to the standard: `reset` (any chosen setting, memory
     * included) and `memoryBack` (memory was off and is on again), so the person is told, never left to find out.
     * @returns {Promise<{dropped: boolean, reset: boolean, memoryBack: boolean}>}
     */
    async drop(id) {
      if (!id) return { dropped: false, reset: false, memoryBack: false };
      const row = rows.get(id) ?? null;
      const memoryBefore = modeOf(id);
      const dropped = rows.delete(id);
      const memoryNow = modeOf(id);
      writes = writes.then(() => store.remove?.(id)).catch((e) => warn(`[bot-threads] ${id}: row not removed`, e));
      await writes;
      const memoryBack = memoryBefore === 'off' && memoryNow !== 'off';
      const reset = memoryBefore !== memoryNow || Object.entries(CHOSEN_SETTINGS).some(([k, differs]) => differs(row?.[k]));
      return { dropped, reset, memoryBack };
    },
    modeOf,
    /** @param {string} id @param {string} mode */
    setMode(id, mode) {
      if (!isMode(mode)) throw new TypeError(`botThreads: unknown memory mode "${mode}" (one of ${MEMORY_MODES.join(', ')})`);
      return save({ ...rowOf(id), memory: mode });
    },
    /** The language a person fixed their thread to, or null (the reply follows how they write). */
    langOf: (id) => (THREAD_LANGS.includes(rows.get(id)?.lang) ? rows.get(id).lang : null),
    /** @param {string} id @param {string} lang  one of THREAD_LANGS, or `auto` to clear */
    setLang(id, lang) {
      if (lang === 'auto') { const { lang: _l, ...rest } = rowOf(id); return save(rest); }
      if (!THREAD_LANGS.includes(lang)) throw new TypeError(`botThreads: unknown language "${lang}"`);
      return save({ ...rowOf(id), lang });
    },
    /** Has this thread been greeted (the door says who it is and what it keeps, once per person)? */
    greeted: (id) => rows.get(id)?.greeted === true,
    markGreeted(id) { return save({ ...rowOf(id), greeted: true }); },
    /** Was this person, not admitted, already told they need a code (a door that says it once)? */
    refused: (id) => rows.get(id)?.refused === true,
    markRefused(id) { return save({ ...rowOf(id), refused: true }); },
    /** Reminders for this person: on unless they switched them off (`/herinneringen uit`). */
    remindersOn: (id) => rows.get(id)?.reminders !== 'off',
    setReminders(id, on) { return save({ ...rowOf(id), reminders: on ? 'on' : 'off' }); },
    /** The weekly overview: off until the person switches it on (`/overzicht aan`). */
    overviewOn: (id) => rows.get(id)?.overview === 'on',
    setOverview(id, on) { return save({ ...rowOf(id), overview: on ? 'on' : 'off' }); },
    /** Why the bot cannot write first to this person (a Telegram refusal), or null — kept until they next write. */
    unreachableOf: (id) => rows.get(id)?.unreachable ?? null,
    markUnreachable(id, reason) { return save({ ...rowOf(id), unreachable: reason }); },
    clearUnreachable(id) {
      if (!rows.get(id)?.unreachable) return rows.get(id) ?? null;
      const { unreachable: _u, ...rest } = rowOf(id);
      return save(rest);
    },
    /** Has this person had a reminder before (the first one says how to stop)? */
    remindedOnce: (id) => rows.get(id)?.reminded === true,
    markReminded(id) { return save({ ...rowOf(id), reminded: true }); },
    /** The person's own default reminders `{mode, rules}` (over the household's), or null: the household's. */
    reminderDefaultOf: (id) => rows.get(id)?.reminderDefault ?? null,
    setReminderDefault(id, layer) {
      const { reminderDefault: _d, ...rest } = rowOf(id);
      return save(layer ? { ...rest, reminderDefault: checkLayer(layer) } : rest);
    },
    /** The person's own reminders for one item `{mode, rules}` (over everything else), or null. */
    reminderExtraOf: (id, itemId) => rows.get(id)?.reminderExtras?.[itemId] ?? null,
    setReminderExtra(id, itemId, layer) {
      const row = rowOf(id);
      const { [itemId]: _e, ...others } = row.reminderExtras ?? {};
      return save({ ...row, reminderExtras: layer ? { ...others, [itemId]: checkLayer(layer) } : others });
    },
    /** Was this person asked, once, how they want to be reminded (at their first dated add)? */
    reminderAskedOf: (id) => rows.get(id)?.reminderAsked === true,
    markReminderAsked(id) { return save({ ...rowOf(id), reminderAsked: true }); },
    /** Announcements held through this person's quiet hours (said in their next message, then let go). */
    heldAnnouncementsOf: (id) => [...(rows.get(id)?.heldAnnouncements ?? [])],
    setHeldAnnouncements(id, list) {
      const { heldAnnouncements: _h, ...rest } = rowOf(id);
      return save(list?.length ? { ...rest, heldAnnouncements: list.map((a) => ({ ...a })) } : rest);
    },
    /** The items this person has extras for (so finished ones can be let go). */
    reminderExtraIds: (id) => Object.keys(rows.get(id)?.reminderExtras ?? {}),
    /** What was already said to this person: item id → the slots it was said for (before the done-marks; read only). */
    saidOf: (id) => ({ ...(rows.get(id)?.said ?? {}) }),
    setSaid(id, said) { return save({ ...rowOf(id), said: { ...said } }); },
    /** The ask this thread is waiting on (a form, a confirmation), or null. */
    pendingOf: (id) => rows.get(id)?.pending ?? null,
    setPending(id, pending) {
      const { pending: _p, ...rest } = rowOf(id);
      return save(pending ? { ...rest, pending } : rest);
    },
    /** How this person's menus are painted (`inline` · `screen` · `chat`, the surface preference words); default inline. */
    viewOf: (id) => (SURFACE_PREFS.includes(rows.get(id)?.view) ? rows.get(id).view : 'inline'),
    setView(id, view) {
      if (!SURFACE_PREFS.includes(view)) throw new TypeError(`botThreads: unknown view "${view}"`);
      return save({ ...rowOf(id), view });
    },
    /** The screen this person asked to connect (`/scherm`): `{hash, until}` of its one-time nonce, or null. */
    screenNonceOf: (id) => rows.get(id)?.screenNonce ?? null,
    setScreenNonce(id, nonce) {
      const { screenNonce: _n, ...rest } = rowOf(id);
      return save(nonce ? { ...rest, screenNonce: { hash: nonce.hash, until: nonce.until } } : rest);
    },
    /** A screen's offer waiting for this person's yes: `{viewPubKey, nonce, label, toolbox?, until}`, or null. */
    screenOfferOf: (id) => rows.get(id)?.screenOffer ?? null,
    setScreenOffer(id, offer) {
      const { screenOffer: _o, ...rest } = rowOf(id);
      // a toolbox's page names its toolbox: kept with the offer so the grant is for that toolbox only (L1049)
      return save(offer ? { ...rest, screenOffer: { viewPubKey: offer.viewPubKey, nonce: offer.nonce, label: offer.label ?? null, ...(offer.toolbox ? { toolbox: String(offer.toolbox) } : {}), until: offer.until } } : rest);
    },
    /** The key of the person's screen opened inside Telegram (one per person: a new launch replaces it), or null. */
    telegramScreenOf: (id) => rows.get(id)?.telegramScreen ?? null,
    setTelegramScreen(id, viewPubKey) {
      const { telegramScreen: _s, ...rest } = rowOf(id);
      return save(viewPubKey ? { ...rest, telegramScreen: viewPubKey } : rest);
    },
    /** When the person's last Telegram launch that was taken was opened (Telegram's `auth_date`, seconds), or null. */
    lastLaunchOf: (id) => rows.get(id)?.lastLaunch ?? null,
    setLastLaunch(id, authDate) { return save({ ...rowOf(id), lastLaunch: authDate }); },
    /** One model call's counts (never its words): on the person's row when there is one, and in the household's total. */
    addUsage(id, u, now = Date.now()) {
      const month = monthOf(now);
      if (id && id !== HOUSEHOLD_ROW) save({ ...rowOf(id), usage: addCounts(rows.get(id)?.usage, u, month) });
      save({ ...rowOf(HOUSEHOLD_ROW), usage: addCounts(rows.get(HOUSEHOLD_ROW)?.usage, u, month) });
    },
    /** A person's own counts this month. */
    usageOf: (id, now = Date.now()) => { const month = monthOf(now); const c = rows.get(id)?.usage; return c?.month === month ? { ...c } : emptyUsage(month); },
    /** The household's counts this month (every call, whoever made it). */
    householdUsage: (now = Date.now()) => { const month = monthOf(now); const c = rows.get(HOUSEHOLD_ROW)?.usage; return c?.month === month ? { ...c } : emptyUsage(month); },
    /**
     * The person's agenda link (`/agenda-link`): `{id, k}`, kept so the bot can re-seal their file after a change (this
     * store is the bot's own, sealed at rest); never shown again, and never on the companion.
     */
    feedLinkOf: (id) => { const l = rows.get(id)?.feedLink; return l?.id && l?.k ? { id: l.id, k: l.k } : null; },
    setFeedLink(id, link) {
      const { feedLink: _f, ...rest } = rowOf(id);
      return save(link?.id && link?.k ? { ...rest, feedLink: { id: link.id, k: link.k } } : rest);
    },
    /** Who has an agenda link now. */
    feedPeople: () => [...rows].filter(([, r]) => r?.feedLink?.id).map(([id]) => id),
    /** A person's own quiet hours ("23:00-09:00"), or null: they follow the household's. */
    quietOf: (id) => { const v = rows.get(id)?.quiet; return isQuietHours(v) ? v : null; },
    setQuiet(id, hours) {
      const { quiet: _q, ...rest } = rowOf(id);
      return save(isQuietHours(hours) ? { ...rest, quiet: hours } : rest);
    },
    /** Whose pending screen nonce has this hash (one pending per person), or null. */
    screenNonceOwner(hash) {
      for (const [id, r] of rows) if (r?.screenNonce?.hash === hash) return id;
      return null;
    },
    /** The engine's memory: what a thread remembers, and the last turns it reads. */
    memory: {
      /**
       * `passed`: this turn sent the person's line somewhere (`{to, name, at}`), for the sheet to find the reply; `held`: it
       * asks the person's yes for a program's act (`{id, asker}`, its answer `{id, asker, outcome}`), for the sheet's
       * buttons. The model gets neither. Returns whether the turn was kept (memory off keeps nothing).
       */
      remember(threadId, who, text, { passed = null, held = null } = {}) {
        const words = String(text ?? '').trim();
        if (!threadId || !words || modeOf(threadId) === 'off') return false;
        const ts = now();
        const voice = who === 'assistant' ? 'assistant' : who === 'system' ? 'system' : 'you';
        seq += 1;
        eventLog.append({
          id: `bot-turn:${ts.toString(36)}:${seq}:${Math.random().toString(36).slice(2, 8)}`,
          type: ASSISTANT_TURN_KIND, app: 'basis', ts, actor: voice === 'you' ? threadId : 'bot',
          payload: { kind: ASSISTANT_TURN_KIND, threadId, who: voice, text: words, ...(passed ? { passed } : {}), ...(held ? { held } : {}) },
        });
        return true;
      },
      recent(threadId) {
        if (!threadId || modeOf(threadId) === 'off') return [];
        const out = [];
        for (const e of eventLog.query({})) {   // most recent first
          const p = e?.payload;
          if (e?.type !== ASSISTANT_TURN_KIND || p?.threadId !== threadId || typeof p.text !== 'string') continue;
          out.push(`${p.who}: ${p.text}`);
          if (out.length >= memoryTurns) break;
        }
        return out.reverse();
      },
      /**
       * The last `n` turns of one thread as rows, oldest first (`{who, text, ts}`): what a screen paints of the thread
       * (the "+"), the same projection `recent` hands the model as lines. Nothing with memory off.
       */
      turns(threadId, n = memoryTurns) {
        if (!threadId || modeOf(threadId) === 'off') return [];
        const out = [];
        for (const e of eventLog.query({})) {   // most recent first
          const p = e?.payload;
          if (e?.type !== ASSISTANT_TURN_KIND || p?.threadId !== threadId || typeof p.text !== 'string') continue;
          out.push({ who: p.who, text: p.text, ts: e.ts, ...(p.passed ? { passed: p.passed } : {}), ...(p.held ? { held: p.held } : {}) });
          if (out.length >= n) break;
        }
        return out.reverse();
      },
      /**
       * Forget one person's thread: every turn of it on this device, now (`/vergeet`). The log's own purge, scoped to the
       * thread — no one else's turns, no circle's lines. Returns how many turns went.
       */
      forget(threadId) {
        if (!threadId || typeof eventLog.purgeConversation !== 'function') return 0;
        return eventLog.purgeConversation({ olderThanMs: 0, threadId });
      },
    },
  };
}
