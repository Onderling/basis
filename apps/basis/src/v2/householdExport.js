/**
 * householdExport — a household's data as ONE file that a later version can still read.
 *
 * The rule here is "no backwards compatibility" (stores and wire may break freely); this file is its one exception
 * (Frits, 2026-09-30). What makes it version-proof is where it stands: it is WRITTEN from the dictionary's public
 * fields (a list, its entries, a chore, an appointment — nothing store-internal) and READ BACK by the ordinary ops
 * (`createList`, `addToList`, `addEvent`, the tick, the rsvp), each called as the person it was — the host vouches, as
 * its door does. A store layout can change under it; the ops' contract is what it depends on, and a checked-in v1
 * file that must keep importing (`test/fixtures/household-export-v1.json`) holds us to it.
 *
 * The household's SWITCHES that live as planned rows — a person's week overview on, an announcement switched off — are
 * in the file as switches (`switches`), never as rows: a row is the host's own (its signature, its scope), and the new
 * box seeds its own announce rows at boot; the import sets the switches on what is there.
 *
 * Not in the file: a person's thread with the bot (theirs, sealed to the bot), the reminder marks, creation times,
 * ids, the planned rows themselves. Containment is the nesting; an entry on a second list is referred to by its number in the file.
 *
 * Reading a file back onto a household that has things already: what is there stays (an entry, chore or appointment
 * that exists is kept as it is, and a person in the book keeps the role the book gives them). A file is not trusted
 * beyond the household: it never makes an admin, sets only the household's own settings, and writes only as people
 * in the book. What v1 does not restore — a second list, a second holder, sub-chores, loose items, a board's kind, a
 * chore's maker (its holder writes it) — and any step the gate refuses is returned in `notRestored`.
 */
import { withAnswers, RSVP_TYPE } from './rsvpItems.js';
import { childIdsOf } from '@onderling/item-store';
import { isAnnounceRow } from './announceRows.js';
import { WEEK_OVERVIEW_OP } from './weekOverviewRows.js';

export const EXPORT_FORMAT = 'onderling-household-export';
export const EXPORT_VERSION = 1;

const CONTAINERS = new Set(['list', 'board']);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && !v.length)));
const holdersOf = (it) => [...new Set([...(Array.isArray(it.assignees) ? it.assignees : []), it.assignee].filter(Boolean))];

/** One entry by its public fields — the dictionary's, by type. */
function entryOf(it) {
  const done = it.completedAt ? { completedAt: new Date(it.completedAt).toISOString(), completedBy: it.completedBy ?? undefined } : {};
  if (it.type === 'calendar-event') {
    return clean({
      type: 'calendar-event', title: it.title ?? it.text ?? '', startsAt: it.startsAt, endsAt: it.endsAt,
      createdBy: it.createdBy, rsvp: it.rsvp && Object.keys(it.rsvp).length ? { ...it.rsvp } : undefined,
      cancelled: it.state === 'cancelled' ? true : undefined, ...done,
    });
  }
  if (it.type === 'task') {
    return clean({ type: 'task', text: it.text ?? it.title ?? '', holders: holdersOf(it), dueAt: it.dueAt, createdBy: it.createdBy, ...done });
  }
  return clean({ type: it.type || 'list-item', text: it.text ?? '', createdBy: it.createdBy, ...done });
}

/**
 * The file, from the household's items (the circle's store, as it is), its people and its settings. Pure.
 * @param {object} a
 * @param {object[]} a.items  every item of the household's circle store
 * @param {Array<{id: string, channel?: string, uid?: string, role?: string, displayName?: string}>} [a.people]
 * @param {Record<string, any>} [a.settings]  the household's own settings (`assistant.*`)
 * @param {number} [a.now]
 */
export function exportHousehold({ items: stored = [], people = [], settings = {}, planned = [], now = Date.now() } = {}) {
  // an appointment's answers are their own items: each event carries them as read (`withAnswers`), and the answer items
  // themselves are not entries of the file (an import answers again, through the answer ops)
  const answers = stored.filter((i) => i?.type === RSVP_TYPE);
  const answered = new Map(withAnswers(stored.filter((i) => i?.type === 'calendar-event'), answers).map((e) => [e.id, e]));
  const items = stored.filter((i) => i && i.type !== RSVP_TYPE).map((i) => answered.get(i.id) ?? i);
  const byId = new Map(items.filter(Boolean).map((i) => [i.id, i]));
  const numberOf = new Map();   // item id → its number in the file (the first place it is written)
  let next = 1;
  const write = (item) => {
    if (numberOf.has(item.id)) return { ref: numberOf.get(item.id) };
    const n = next++;
    numberOf.set(item.id, n);
    const children = childIdsOf(item).map((id) => byId.get(id)).filter(Boolean).map(write);
    return { n, ...entryOf(item), ...(children.length ? { children } : {}) };
  };
  const lists = items.filter((i) => i && CONTAINERS.has(i.type)).map((l) => {
    numberOf.set(l.id, next++);
    return clean({ n: numberOf.get(l.id), name: l.text ?? '', kind: l.type === 'board' ? 'board' : undefined, defaultChild: l.defaultChild, entries: childIdsOf(l).map((id) => byId.get(id)).filter(Boolean).map(write) });
  });
  // what sits on no list (a chore added without one): kept, beside the lists
  // a planned row is the host's, not a thing of the household's: its switch is carried below, never the row
  const loose = items.filter((i) => i && !CONTAINERS.has(i.type) && i.type !== 'intention' && !numberOf.has(i.id) && !(Array.isArray(i.containedBy) && i.containedBy.length)).map(write);
  const rows = [...planned, ...items.filter((i) => i?.type === 'intention')];
  const overview = [...new Set(rows.filter((r) => r.op === WEEK_OVERVIEW_OP && r.state === 'open' && r.actsAs).map((r) => r.actsAs))];
  const off = [...new Set(rows.filter((r) => isAnnounceRow(r) && r.state === 'cancelled').map((r) => r.label))];
  return {
    format: EXPORT_FORMAT, v: EXPORT_VERSION, exportedAt: new Date(now).toISOString(),
    lists, loose,
    people: people.filter((p) => p?.id).map((p) => clean({ id: p.id, channel: p.channel, uid: p.uid, role: p.role, displayName: p.displayName })),
    settings: { ...settings },
    switches: clean({ overview, off }),
    knowledge: [],
  };
}

/**
 * The file, from a running host: its household items, the people in its book, and its own settings (the household's,
 * `assistant.*` — nothing else the register holds). What a shell composes into its nightly export.
 * @param {object} a
 * @param {() => Promise<object[]>} a.items
 * @param {() => Promise<object[]>} a.people
 * @param {() => Promise<Array<{key: string, value: any}>>} a.params
 * @param {() => Promise<object[]>} [a.planned]   the host's planned rows (every store it holds): their switches go in the file
 */
export async function exportFromHost({ items, people, params, planned = null }) {
  const own = ((await params().catch(() => [])) ?? []).filter((p) => HOUSEHOLD_SETTING.test(String(p?.key ?? '')));
  const rows = typeof planned === 'function' ? ((await planned().catch(() => [])) ?? []) : [];
  return exportHousehold({ items: await items(), people: await people(), settings: Object.fromEntries(own.map((p) => [p.key, p.value])), planned: rows });
}

/** Is this a file this version can read? `{ok}` or `{ok: false, reason}`. */
export function checkExport(file) {
  if (!file || typeof file !== 'object' || file.format !== EXPORT_FORMAT) return { ok: false, reason: 'not-an-export' };
  if (file.v !== 1) return { ok: false, reason: 'unknown-version' };
  return { ok: true };
}

/** What a file holds, counted — for the question before an import. */
export function countExport(file) {
  const c = { lists: 0, entries: 0, chores: 0, appointments: 0, people: (file?.people ?? []).length };
  const walk = (e) => {
    if (!e || e.ref) return;
    if (e.type === 'task') c.chores += 1; else if (e.type === 'calendar-event') c.appointments += 1; else c.entries += 1;
    for (const ch of e.children ?? []) walk(ch);
  };
  for (const l of file?.lists ?? []) { c.lists += 1; for (const e of l.entries ?? []) walk(e); }
  for (const e of file?.loose ?? []) walk(e);
  return c;
}

/**
 * Read a file back, through the ops. Returns what was restored and what was not (said, never silently dropped).
 * @param {object} file
 * @param {object} a
 * @param {(app: string, op: string, args: object, ctx?: object) => Promise<any>} a.call  the host's call: without a
 *        caller it is the host's own write; with `ctx.caller` the gate vouches for that person, as a door does
 * @param {(id: string, role: string) => Promise<void>} [a.tier]  put a restored person in the gate (their role)
 * @param {{overview: (id: string) => Promise<void>, off: (label: string) => Promise<boolean>}} [a.switches]  the host's
 *        planned-row switches: a person's week overview on; one of the household's announce rows off (false: none here)
 */
export async function importHousehold(file, { call, tier = null, switches = null } = {}) {
  const checked = checkExport(file);
  if (!checked.ok) return { ok: false, reason: checked.reason };
  const done = { lists: 0, entries: 0, chores: 0, appointments: 0, people: 0, settings: 0, kept: 0, answersKept: 0 };
  const notRestored = [];
  try {
    await restore(file, { call, tier, switches, done, notRestored });
  } catch (e) {
    // a failure part-way still says what was restored before it
    return { ok: false, reason: 'failed', error: e?.message ?? String(e), done, notRestored };
  }
  return { ok: true, done, notRestored };
}

/** Which kind of thing a step that was not restored is about, in the words an admin reads (`circle.bot.import_missed_<kind>`). */
const MISSED_KIND = {
  person: 'person', 'role-capped': 'person', overview: 'person',
  setting: 'setting', 'announce-off': 'setting',
  appointment: 'appointment', cancel: 'appointment', passed: 'appointment',
  chore: 'chore', holder: 'chore', 'second-holder': 'chore', 'sub-chore': 'chore',
  list: 'list', 'board-as-list': 'list',
};
/** One `notRestored` step, named: its kind (person, setting, appointment, chore, entry, list) and the thing's own name. */
export function missedNamed(n) {
  const name = n?.title ?? n?.text ?? n?.name ?? n?.label ?? n?.key ?? n?.of ?? n?.who ?? n?.id ?? n?.list ?? '';
  return { kind: MISSED_KIND[n?.what] ?? 'entry', name: String(name) };
}

/** What a file may set: the household's own settings, nothing else the register holds. */
const HOUSEHOLD_SETTING = /^assistant\./;
/** The roles a file may give a NEW person: a file never makes an admin (the one importing already is one). */
const FILE_ROLES = new Set(['member', 'coordinator', 'observer']);

async function restore(file, { call, tier, switches, done, notRestored }) {
  // The book as it is now. A person already in it keeps the role the book gives them (a file is older than the book);
  // a new person comes in with the file's role, never as an admin.
  const bookNow = await call('pinboard', 'listContacts', {});
  const rowsNow = Array.isArray(bookNow) ? bookNow : (bookNow?.contacts ?? bookNow?.items ?? []);
  const inBook = new Map(rowsNow.filter((c) => c?.webid).map((c) => [c.webid, c.role ?? null]));

  for (const p of file.people ?? []) {
    if (!p?.id) continue;
    // the people, the settings and the lists are the HOST's own writes (the book, the register, the containers):
    // no door caller — as the box writes them itself; each entry after is written as its person
    if (inBook.has(p.id)) {
      if (typeof tier === 'function' && inBook.get(p.id)) await tier(p.id, inBook.get(p.id)).catch(() => {});
      done.kept += 1;
      continue;
    }
    let role = p.role ?? 'member';
    if (!FILE_ROLES.has(role)) { notRestored.push({ what: 'role-capped', id: p.id, name: p.displayName, from: role, to: 'member' }); role = 'member'; }
    const r = await call('pinboard', 'addContact', clean({ webid: p.id, channel: p.channel, role, displayName: p.displayName }));
    if (r?.ok === false) { notRestored.push({ what: 'person', id: p.id, name: p.displayName, why: r.error ?? 'refused' }); continue; }
    inBook.set(p.id, role);
    if (typeof tier === 'function') await tier(p.id, role).catch(() => {});
    done.people += 1;
  }
  for (const [key, value] of Object.entries(file.settings ?? {})) {
    if (!HOUSEHOLD_SETTING.test(key)) { notRestored.push({ what: 'setting', key, why: 'not-the-household-s' }); continue; }
    const r = await call('params', 'set-param', { key, value });
    if (r?.ok === false) notRestored.push({ what: 'setting', key, why: r.error ?? 'refused' }); else done.settings += 1;
  }
  // the switches that live as the host's planned rows: set on what this box has (its own announce rows, seeded at boot)
  const sw = file.switches ?? {};
  for (const id of sw.overview ?? []) {
    if (!inBook.has(id)) { notRestored.push({ what: 'overview', who: id, why: 'not-in-the-book' }); continue; }
    if (!switches?.overview) { notRestored.push({ what: 'overview', who: id, why: 'unwired' }); continue; }
    await switches.overview(id);
    done.settings += 1;
  }
  for (const label of sw.off ?? []) {
    if (!switches?.off || !(await switches.off(label))) { notRestored.push({ what: 'announce-off', label, why: switches?.off ? 'not-here' : 'unwired' }); continue; }
    done.settings += 1;
  }

  // A write is made AS a person the book now holds (the gate vouches for them); anyone else — the host's own
  // placeholder, a person no longer in the book — is the host's own write.
  const as = (who, app, op, args) => (who && inBook.has(who)
    ? call(app, op, { ...args, actor: who }, { caller: who })
    : call(app, op, args));
  // a follow-up step (the rsvp, the tick, the cancel) that the gate refuses is said, and the thing is not counted done
  // A tick or a cancel by someone no longer in the book is still made (the thing's state is restored), as the host's
  // own — and said: the file named a person the book does not hold.
  const byHost = (stepName, who, label, run) => {
    if (who && !inBook.has(who)) notRestored.push({ what: 'by-the-host', step: stepName, who, of: label });
    return run();
  };
  const step = async (what, extra, promise) => { const r = await promise; if (r?.ok === false) { notRestored.push({ what, ...extra, why: r.error ?? 'refused' }); return false; } return true; };

  const existing = new Set((((await call('lists', 'listLists', {}))?.items) ?? []).map((l) => String(l.label ?? '').toLowerCase()));
  const addEntry = async (list, e) => {
    if (e.ref) { notRestored.push({ what: 'second-list', list, ref: e.ref }); return; }
    if (e.type !== 'task') for (const ch of e.children ?? []) notRestored.push({ what: 'child', of: e.text ?? e.title ?? '', text: ch.text ?? ch.title ?? '' });
    if (e.type === 'calendar-event') {
      // the answers in the file come back as a RECORD on the appointment (`answersAt`, shown, never counted as an
      // answer): an answer is signed by the person who gave it, and the host cannot sign for them — new answers are given again
      const answersAt = Object.fromEntries(Object.entries(e.rsvp ?? {}).filter(([who, answer]) => typeof who === 'string' && ['accepted', 'tentative', 'declined'].includes(answer)));
      const r = await as(e.createdBy, 'calendar', 'addEvent', clean({ title: e.title, when: e.startsAt, until: e.endsAt, ...(Object.keys(answersAt).length ? { answersAt } : {}) }));
      if (!r?.ok) { notRestored.push({ what: 'appointment', title: e.title, why: r?.error ?? 'refused' }); return; }
      // already there (the same title at the same moment): it stays as it is, its answers too
      if (r.duplicate) { done.kept += 1; return; }
      let ok = true;
      done.answersKept += Object.keys(answersAt).length;
      if (e.cancelled) ok = (await step('cancel', { title: e.title }, byHost('cancel', e.createdBy, e.title, () => as(e.createdBy, 'calendar', 'cancelEvent', { id: r.itemId })))) && ok;
      else if (e.completedAt) ok = (await step('passed', { title: e.title }, byHost('tick', e.completedBy, e.title, () => as(e.completedBy, 'lists', 'markListItemDone', { item: r.itemId })))) && ok;
      if (ok) done.appointments += 1;
      return;
    }
    if (e.type === 'task') {
      const holder = (e.holders ?? [])[0] ?? null;
      // the due MOMENT as written (a day would shift with the importing box's zone)
      const due = e.dueAt || undefined;
      const r = holder && inBook.has(holder)
        ? await as(holder, 'lists', 'addToList', clean({ list, text: e.text, assignee: 'mij', due }))
        : await as(null, 'lists', 'addToList', clean({ list, text: e.text, due }));
      if (!r?.ok) { notRestored.push({ what: 'chore', text: e.text, why: r?.error ?? 'refused' }); return; }
      if (r.duplicate) { done.kept += 1; return; }
      if (holder && !inBook.has(holder)) notRestored.push({ what: 'holder', text: e.text, holder });
      if ((e.holders ?? []).length > 1) notRestored.push({ what: 'second-holder', text: e.text, holders: e.holders.slice(1) });
      let ok = true;
      if (e.completedAt && r.itemId) ok = await step('tick', { text: e.text }, byHost('tick', e.completedBy ?? holder, e.text, () => as(e.completedBy ?? holder, 'tasks', 'completeTask', { id: r.itemId })));
      for (const ch of e.children ?? []) notRestored.push({ what: 'sub-chore', text: ch.text ?? ch.title ?? '' });
      if (ok) done.chores += 1;
      return;
    }
    const r = await as(e.createdBy, 'lists', 'addToList', { list, text: e.text });
    if (!r?.ok) { notRestored.push({ what: 'entry', text: e.text, why: r?.error ?? 'refused' }); return; }
    if (r.duplicate) { done.kept += 1; return; }
    const ok = e.completedAt ? await step('tick', { text: e.text }, byHost('tick', e.completedBy, e.text, () => as(e.completedBy, 'lists', 'markListItemDone', { item: r.itemId ?? e.text, list }))) : true;
    if (ok) done.entries += 1;
  };

  for (const l of file.lists ?? []) {
    if (l.kind === 'board') notRestored.push({ what: 'board-as-list', name: l.name });
    if (!existing.has(String(l.name ?? '').toLowerCase())) {
      const r = await call('lists', 'createList', clean({ text: l.name, defaultChild: l.defaultChild }));
      if (!r?.ok) { notRestored.push({ what: 'list', name: l.name, why: r?.error ?? 'refused' }); continue; }
      existing.add(String(l.name).toLowerCase());
      done.lists += 1;
    }
    for (const e of l.entries ?? []) await addEntry(l.name, e);
  }
  for (const e of file.loose ?? []) notRestored.push({ what: 'loose', text: e.text ?? e.title ?? '' });
}
