// circleGate.js — the circle bot's deterministic pre-LLM gate, DERIVED FROM THE MANIFEST.
//
// Replaces the hand-written circleGateRules.js. "add X" / "done X" / "claim X" now come from the task
// ops' `surfaces.slash.match` declarations (mockManifests.js) via `renderGate` — the SAME projection
// household's TG-bot uses (`renderSlash`). So the deterministic gate, the slash surface, and the LLM
// tool surface (`renderChat`) all read one source of truth instead of a parallel hand-written copy.
//
// Part A (manifest-gate-surfaces): the gate is now composed at the HOST level — `createGate` from
// `@onderling/manifest-host` projects the circle apps' manifests into gate rules via app-manifest's
// `renderGate` under the hood (same rules, same first-match-wins order). basis no longer reaches
// past the host into `@onderling/app-manifest/src/renderGate.js`; it consumes the substrate's public API,
// exactly as `manifestMerge.js` already consumes `createManifestHost`.
//
// Part C (2026-06-11): projects the circle apps' manifests so the gate covers tasks/pinboard/folio/
// calendar user-action verbs. Cross-app verb collisions (share/accept/reject/cancel) were resolved at
// the manifest level (each verb has one owner; losers dropped the bare token). renderGate is
// first-match-wins across the flattened rules, preserving each op's verb order (multiword before bare).
//
// household-mock is DELIBERATELY EXCLUDED from the circle gate: the circle's items are TASKS (not
// household chores), so its add/done verbs would be shadowed by tasks and its remove/list verbs would
// mis-target a chore. Household ops still reach the LLM path; household's own gate verbs serve the
// household TG-bot surface (its real manifest), not the circle.

import { createGate } from '@onderling/manifest-host';
import { mockTasksManifest, mockPinboardManifest, mockFolioManifest } from '../core/manifests/mockManifests.js';
import { calendarManifest } from '../../../calendar/manifest.js';
import { CIRCLE_GATE_TRAIL, DEFAULT_GATE_LOCALE } from './circleGateLexicon.js';
import { readDayAndTime } from '../forms/parseDate.js';
import { compileGateWords, GATE_WORDS, helpQuestionOpeners, listWords, notStockWords } from './gateWords.js';
import { compilePhrase, OPEN_LIST } from './gatePhrases.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { encodeGenericOpId } from '@onderling/app-manifest';

/** The household note's generic ops (its people-written noun's own verbs). */
const NOTE_OP = Object.freeze({ add: encodeGenericOpId('household', 'add', 'note'), list: encodeGenericOpId('household', 'list', 'note'), remove: encodeGenericOpId('household', 'remove', 'note') });

/**
 * Token-gate rules for the circle bot, projected from the circle apps' manifests.
 *
 * `locale` (the user's language, 'en' | 'nl') enables the per-locale TRAILING-verb pass so casual
 * phrasing like "kaas done" / "afwas klaar" routes through the deterministic gate instead of falling
 * to the (unreliable) small LLM. Leading verbs are language-neutral on the manifest; only trailing is
 * locale-scoped (circleGateLexicon). Defaults to English.
 */
export function circleGateRules(locale = DEFAULT_GATE_LOCALE) {
  const loc = CIRCLE_GATE_TRAIL[locale] ? locale : DEFAULT_GATE_LOCALE;
  // The household circle's own rules, first-match-wins, before the manifest-derived ones. Their WORDS are the gate's
  // locale files (gate.<lang>.json, the `circle.*` entries); what each does is CIRCLE_RULES below.
  const compiled = compileGateWords(GATE_WORDS, { list: Object.keys(HH_LIST_ALIASES) });
  return [
    ...CIRCLE_RULES.map(({ id, name, build }) => {
      const forms = compiled.get(id) ?? [];
      const slotsOf = (text) => { for (const f of forms) { const m = f.match(text); if (m) return m; } return null; };
      const command = (text, ctx) => { const m = slotsOf(String(text ?? '')); return m ? build(m, String(text).trim(), ctx) : null; };
      return { name, test: (text) => Boolean(slotsOf(String(text ?? ''))), command };
    }),
    ...createGate([
      mockTasksManifest,
      mockPinboardManifest,
      mockFolioManifest,
      calendarManifest,
    ], { locale: loc, trailLexicon: CIRCLE_GATE_TRAIL }).rules,
  ];
}

// alias → canonical household list type (the addItem `type` enum: shopping·errand·repair·schedule).
/**
 * How many compiled phrase tables the lists' gate keeps, one per set of list words (a circle's lists, the person's own,
 * a name tried): the "+" reads every gate example against the same few lists, and compiling the table again per line
 * was most of a phone's 7 s suggestion read.
 */
export const GATE_TABLES_KEPT = param({ key: 'assistant.gateTablesKept', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 32 });
const keptTables = new Map();
function compiledFor(listWordsOf, only) {
  const key = JSON.stringify([only ?? null, [...listWordsOf].sort()]);
  let table = keptTables.get(key);
  if (!table) {
    table = compileGateWords(GATE_WORDS, { list: listWordsOf }, { only });
    keptTables.set(key, table);
    if (keptTables.size > GATE_TABLES_KEPT) keptTables.delete(keptTables.keys().next().value);
  }
  return table;
}

/** The rule that puts something on a list the line names. */
export const ADD_TO_NAMED_LIST = 'lists.addToList.named';
let openAddForms = null;
/**
 * Whether a line can put something on SOME list, whatever it is called: the add-to-list rule with an open list slot,
 * compiled once. A line it does not read is no add to any list, so no list's own words need compiling for it.
 */
export function mayAddToSomeList(text) {
  openAddForms ??= compileGateWords(GATE_WORDS, { list: OPEN_LIST }, { only: [ADD_TO_NAMED_LIST] }).get(ADD_TO_NAMED_LIST) ?? [];
  const line = String(text ?? '');
  return openAddForms.some((f) => f.match(line));
}

/**
 * The deterministic gate for a household BOT, whose household lives on LISTS: the same phrasings the household rules
 * read ("zet melk op de boodschappen", "wat staat er op de klusjes"), pointed at the lists — `addToList` and
 * `listEntries` on the list the words name — and "wat moet ik nog doen" at `listMine`. The lists and the words people
 * use for them come from the bot's TEMPLATE (`templateLists`), so another template's lists get the same rules.
 * @param {string} [_locale]
 * The table needs at least one list word to compile (a `{list}` slot with no words is refused): a reader with no list
 * yet (a person's own lists before the first, `ownListsReading` in vandaagPlus.js) hands a word nobody types instead.
 * @param {Array<{name: string, aliases?: string[], defaultChild?: string|null}>} lists  the template's lists
 */
export function listsGateRules(_locale, lists = [], { greeting = true, only = null } = {}) {
  const byWord = new Map();
  for (const l of lists) for (const w of [l.name, ...(l.aliases ?? [])]) if (w) byWord.set(String(w).toLowerCase(), l.name);
  // the shopping list by its ROLE's words ("shopping", "groceries", "boodschappen"), whatever it is called: "add milk to
  // shopping" lands on the circle's list Boodschappen; a list really called so keeps its own name
  const shoppingList = lists.find((l) => l.kind === 'shopping')?.name ?? null;
  if (shoppingList) for (const [w, role] of Object.entries(HH_LIST_ALIASES)) if (role === 'shopping' && !byWord.has(w)) byWord.set(w, shoppingList);
  // "de lijst Feest" / "the list Feest" is the list Feest (a list really called so keeps its own name)
  const words = listWords();
  for (const [w, name] of [...byWord]) for (const lead of words) if (!byWord.has(`${lead} ${w}`)) byWord.set(`${lead} ${w}`, name);
  const holdsEvents = new Set(lists.filter((l) => l.defaultChild === 'calendar-event').map((l) => l.name));
  const listFor = (word) => {
    const w = String(word ?? '').trim().toLowerCase();
    return byWord.get(w) ?? byWord.get(w.replace(new RegExp(`(?:${words.join('|')})$`, 'u'), '')) ?? null;
  };
  const chores = lists.find((l) => l.defaultChild === 'task')?.name ?? null;
  // the household's general shopping list: the template's SHOPPING role, never a name
  const shopping = shoppingList;
  // The WORDS are the locale files' (gate.<lang>.json: patterns, examples, what must not match); the household bot
  // understands its languages side by side. What each rule DOES stays here, keyed by the entry's id.
  const compiled = compiledFor([...byWord.keys()], only);
  // a door without its own ops (a circle the bot joined) has no greeting to say: its greetings stay the model's
  return GATE_RULES.filter((r) => (greeting || r.id !== GREETING_RULE) && (!only || only.includes(r.id))).map(({ id, name, build, clean }) => {
    const forms = compiled.get(id) ?? [];
    // a rule may read the line cleaned first (a greeting: its punctuation and emoji are not words)
    const slotsOf = (text) => { const s = typeof clean === 'function' ? clean(text) : text; for (const f of forms) { const m = f.match(s); if (m) return m; } return null; };
    const command = (text) => { const m = slotsOf(String(text ?? '')); return m ? build(m, String(text).trim(), { listFor, holdsEvents, chores, shopping }) : null; };
    // a rule TAKES a line when it builds a command for it — its own checks included, not only its words
    return { name, test: (text) => Boolean(command(text)), command };
  });
}

/**
 * A circle's lists as the gate reads them (`listsGateRules`): each list's name, kind and default child, read through the
 * lists' own op. `call` runs an op in that circle (`(app, op, args) => …`, the circle id already bound). One reader for
 * every door that reads a circle's lists: the bot in a circle (Telegram's circle runner) and the "+" on web and mobile.
 */
export async function circleListsFor(call) {
  const r = await Promise.resolve(call('lists', 'listLists', {})).catch(() => null);
  const items = Array.isArray(r?.items) ? r.items : [];
  return items.map((l) => ({ name: l.label ?? l.text ?? l.title ?? '', kind: l.kind ?? 'list', defaultChild: l.defaultChild ?? null, aliases: [] })).filter((l) => l.name);
}

/** The greeting's rule id (a door that has no greeting op leaves it out). */
const GREETING_RULE = 'assistant.hello';
/** A line as a greeting reads it: letters, digits and spaces — "goedemorgen 👋", "Hallo!!" are "goedemorgen", "Hallo". */
const lettersOnly = (text) => String(text ?? '').replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
/** Per language, the greeting's own forms: which language a greeting is in, when only one of them has it. */
const GREETING_FORMS = Object.entries(GATE_WORDS).map(([lang, entries]) => [lang, (entries?.[GREETING_RULE]?.patterns ?? []).map((p) => compilePhrase(p))]);
const greetingLang = (text) => {
  const langs = GREETING_FORMS.filter(([, forms]) => forms.some((f) => f.match(text))).map(([lang]) => lang);
  return langs.length === 1 ? langs[0] : null;
};

/** A line's announcing lead before an appointment's title, in the bot's languages: "nieuwe afspraak:", "new appointment:". */
const APPOINTMENT_LEAD = /^(?:(?:nieuwe|new)\s+)?(?:afspraak|appointment)\s*:\s*/i;

/** What each of the household's word rules does, in order (the first that builds a command wins). */
const GATE_RULES = [
  // a greeting and nothing else: the bot's greeting line, never the model ("hoi", "goedemorgen 👋", "hello"); a greeting
  // with a request after it is that request's
  { id: GREETING_RULE, name: 'assistant:hello(greeting)', clean: lettersOnly, build: (_m, text) => {
    const lang = greetingLang(lettersOnly(text));
    return { opId: 'assistant-hello', args: lang ? { lang } : {}, appOrigin: 'assistant' };
  } },
  // "feedback voor Frits: …": app feedback gets its one honest hand-off line — before the model, which would promise
  { id: 'assistant.feedback', name: 'assistant:feedback(handoff)', build: (m) => (String(m.text ?? '').trim() ? { opId: 'assistant-feedback', args: {}, appOrigin: 'assistant' } : null) },
  // "herinner iedereen om 19:45: eten": a reminder for the whole household at a time — the household says it, to everyone
  { id: 'assistant.remindMe.everyone', name: 'assistant:remindMe(everyone-at)', build: (m) => {
    const text = String(m.text ?? '').replace(/[.!?]+$/, '').trim();
    const when = m.time ?? m.span;
    return when && text ? { opId: 'remindMe', args: { who: 'everyone', item: text, rules: when }, appOrigin: 'assistant' } : null;
  } },
  // "herinner me over 10 minuten dat ik de gootsteen ontstop" / "remind me at 8 to call mum": a reminder of one's own at a
  // time, about anything — no appointment or chore needed (one about an appointment, "een uur van tevoren", is the model's)
  { id: 'assistant.remindMe.me', name: 'assistant:remindMe(me-at)', build: (m) => {
    const text = String(m.text ?? '').replace(/[.!?]+$/, '').trim();
    const when = [m.day, m.time ?? m.span].filter(Boolean).join(' ');
    return (m.time || m.span) && text ? { opId: 'remindMe', args: { who: 'me', item: text, rules: when }, appOrigin: 'assistant' } : null;
  } },
  // "wat is er deze week gedaan": the history — today, yesterday (two days) or the week
  { id: 'lists.listDone.history', name: 'lists:listDone(history)', build: (_m, text) => {
    const w = String(text).toLowerCase();
    const days = /\b(vandaag|today)\b/.test(w) ? 1 : /\bgisteren\b/.test(w) ? 2 : 7;
    return { opId: 'listDone', args: { days }, appOrigin: 'lists' };
  } },
  // "wat moet Bob doen" / "welke klusjes heeft Ann": someone's own chores, by their name — before the list read, which
  // would take "klusjes" for the list; "ik", "je" and the like name nobody (the plain rule below, or the model)
  { id: 'tasks.listMine.who', name: 'tasks:listMine(who)', build: (m) => {
    const who = String(m.person ?? '').replace(/[.!?]+$/, '');
    return who && !NOT_A_PERSON.has(who.toLowerCase()) ? { opId: 'listMine', args: { who } } : null;
  } },
  // the household's notes, in people's own words — household's people-written `note` noun, its generic verbs: "onthoud
  // dat …" / "weetje: …" writes one (never the model: it has no tool for it), "welke weetjes zijn er" reads them,
  // "vergeet het weetje over …" takes one away (its maker or an admin; the dispatch finds it by its words)
  { id: 'household.add:note.remember', name: 'household:add-note(remember)', build: (m) => {
    const text = String(m.text ?? '').replace(/[.!]+$/, '').trim();
    return text ? { opId: NOTE_OP.add, args: { body: text }, appOrigin: 'household' } : null;
  } },
  { id: 'household.list:note.ask', name: 'household:list-note(ask)', build: () => ({ opId: NOTE_OP.list, args: {}, appOrigin: 'household' }) },
  { id: 'household.remove:note.forget', name: 'household:remove-note(forget)', build: (m) => {
    const id = String(m.text ?? '').replace(/[.!?]+$/, '').trim();
    return id ? { opId: NOTE_OP.remove, args: { id }, appOrigin: 'household' } : null;
  } },
  { id: 'lists.addToList.named', name: 'lists:addToList(named-list)', build: (m, _t, { listFor }) => {
    const list = listFor(m.list);
    const items = splitItems(m.items);
    // what is ONE item is the model's call (Frits 2026-10-18: "de afwas, maar eerst de pannen" is one): a comma line is its
    if (!list || items.length !== 1) return null;
    return { opId: 'addToList', args: { list, text: items[0] }, ...(items.length > 1 ? { more: items.slice(1).map((x) => ({ opId: 'addToList', args: { list, text: x } })) } : {}) };
  } },
  // "we hebben geen eieren meer": what ran out goes on the shopping list (its role, never a name); one thing only
  { id: 'lists.addToList.ranOut', name: 'lists:addToList(ran-out)', build: (m, _t, { shopping }) => {
    const items = splitItems(String(m.items ?? '').replace(/[.!?]+$/, ''));
    return shopping && items.length === 1 && !notStockWords().has(items[0].toLowerCase()) ? { opId: 'addToList', args: { list: shopping, text: items[0] } } : null;
  } },
  // "wat hebben we nodig?" — the shopping list (the template's shopping role, never a name)
  { id: 'lists.listEntries.need', name: 'lists:listEntries(what-we-need)', build: (_m, _t, { shopping }) => (shopping ? { opId: 'listEntries', args: { list: shopping } } : null) },
  { id: 'lists.listEntries.named', name: 'lists:listEntries(named-list-read)', build: (m, _t, { listFor, holdsEvents }) => {
    const list = listFor(m.list);
    if (!list) return null;
    // a list of appointments is read as the coming days, with their times — the calendar's own read
    return holdsEvents.has(list) ? { opId: 'listEvents', args: {}, appOrigin: 'calendar' } : { opId: 'listEntries', args: { list } };
  } },
  // "staat er melk op de lijst?": the list the line names, or the shopping list for a bare "the list"; the person sees it
  { id: 'lists.listEntries.isThere', name: 'lists:listEntries(is-it-there)', build: (m, _t, { listFor, shopping }) => {
    const list = m.list ? listFor(m.list) : shopping;
    return list ? { opId: 'listEntries', args: { list } } : null;
  } },
  // at a shop: the general list and the shop's own lists; a shop no list mentions is the model's ("ik ben bij de tandarts")
  { id: 'lists.shopVisit', name: 'lists:shopVisit(at-shop)', build: (m, _t, { shopping }) => (m.shop && !/\b(?:geweest|been)\b/i.test(m.shop) ? { opId: 'shopVisit', args: { shop: m.shop.replace(/[.!?]+$/, '').trim(), ...(shopping ? { general: shopping } : {}) }, fallback: 'model' } : null) },
  { id: 'tasks.listMine', name: 'tasks:listMine(read)', build: () => ({ opId: 'listMine', args: {} }) },
  // "wie doet de lamp": the chores' open read with the words — who holds each and when. "wie doet mee", "wie doet wat",
  // a day in the words: talk, or a day's question — the model's
  { id: 'tasks.listOpen.words', name: 'tasks:listOpen(who-does)', build: (m) => {
    const what = String(m.item ?? '').replace(/[.!?]+$/, '').trim();
    if (!what || NOT_A_THING.test(what) || readDayAndTime(what)) return null;
    return { opId: 'listOpen', args: { text: what }, appOrigin: 'tasks' };
  } },
  // the person's week overview — by rule, so the model does not summarise the week itself
  { id: 'assistant.weekOverview', name: 'assistant:weekOverview(read)', build: () => ({ opId: 'weekOverview', args: {}, appOrigin: 'assistant' }) },
  // "wie is er zaterdag" / "wat is er morgen": one day of it — its appointments with who comes, its chores with who does them
  { id: 'assistant.weekOverview.day', name: 'assistant:weekOverview(day)', build: (m) => (m.day ? { opId: 'weekOverview', args: { day: m.day }, appOrigin: 'assistant' } : null) },
  // mostly a reply to the bot's own reminder, so it works without a model; the waist finds the one item (or asks),
  // and a chore's tick is the chore's own verb underneath
  // "melk is gedaan", "melk gedaan": tick it; a question that ends the same way ("wat is er gedaan") is no item (the
  // gate's own question openers decide, `_help.questions`)
  { id: 'lists.markListItemDone.stated', name: 'lists:markListItemDone(stated)', build: (m, text) => {
    // the item by its own words: quotes around it are the line's ('mark "lamp vervangen" done')
    const item = String(m.item ?? '').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/gu, '').trim();
    // a line that ends in "?" asks ("is dinner done?"), in any language
    if (/\?\s*$/u.test(String(text ?? ''))) return null;
    // the openers' first words ("wat", "hoe", "waar", "what", …): a line that starts like a question is none
    const asks = new Set(helpQuestionOpeners().map((o) => o.trim().split(/\s+/u)[0].toLowerCase()));
    if (!item || asks.has(item.toLowerCase().split(/\s+/u)[0])) return null;
    return { opId: 'markListItemDone', args: { item } };
  } },
  // a person's own switch for what the bot writes first: every time, model or no model
  { id: 'assistant.reminders.off', name: 'assistant:reminders(off)', build: () => ({ opId: 'assistant-reminders', args: { mode: 'off' }, appOrigin: 'assistant' }) },
  { id: 'assistant.reminders.on', name: 'assistant:reminders(on)', build: () => ({ opId: 'assistant-reminders', args: { mode: 'on' }, appOrigin: 'assistant' }) },
  // the deterministic floor: exact imperatives; the words go to the waist, which finds one item or asks which
  { id: 'tasks.claimTask', name: 'tasks:claimTask(i-do)', build: (m) => {
    const what = m.item;
    // "ik doe mee" / "ik doe het morgen" are talk, not a claim: they stay the model's
    if (!what || NOT_A_THING.test(what) || readDayAndTime(what)) return null;
    return { opId: 'claimTask', args: { id: what }, fallback: 'model' };
  } },
  { id: 'lists.removeFromList', name: 'lists:removeFromList(take-off)', build: (m, _t, { listFor }) => {
    if (m.list && !listFor(m.list)) return null;
    // the list the line names goes with it (the op's optional `list`): taken off THAT list, and a reader of several
    // places (the "+": the person's own lists first) can tell which one the line meant
    return { opId: 'removeFromList', args: { item: m.item, ...(m.list ? { list: listFor(m.list) } : {}) }, fallback: 'model' };
  } },
  { id: 'lists.createList', name: 'lists:createList(make)', build: (m) => (m.name ? { opId: 'createList', args: { text: m.name } } : null) },
  // a chore that says who (and a day the bounded reader reads): "nieuwe taak voor mij: ramen lappen, morgen"
  { id: 'lists.addToList.choreFor', name: 'lists:addToList(chore-who-when)', build: (m, _t, { chores }) => {
    if (!chores) return null;
    const who = /^(?:mij|me|ik|myself)$/i.test(m.person) ? 'mij' : m.person;
    const body = m.text;
    // a tail after a comma is the chore's day ("…, morgen"): one the reader cannot read is the model's
    const tail = /,\s*([^,]+)$/.exec(body)?.[1] ?? null;
    if (tail && !readDayAndTime(tail)) return null;
    if (!CHORE_WHO_OR_WHEN.test(body)) return { opId: 'addToList', args: { list: chores, text: body.replace(/[,.;]+$/, ''), assignee: who } };
    const read = readDayAndTime(body);
    if (!read || read.time || !read.rest) return null;   // a day it does not read, or a time: the model's
    return { opId: 'addToList', args: { list: chores, text: caseOf(body, read.rest), assignee: who, due: read.day } };
  } },
  // "nieuwe taak: lamp vervangen" — a child of the list whose entries are chores; one that says who or when is the
  // rule above's, or the model's
  { id: 'lists.addToList.task', name: 'lists:addToList(task-on-chores)', build: (m, text, { chores }) => {
    if (!chores || !m.text || CHORE_WHO_OR_WHEN.test(text)) return null;
    return { opId: 'addToList', args: { list: chores, text: m.text } };
  } },
  // LAST: an appointment — a short title, a day and a time the bounded reader reads. Narrow on purpose: a sentence
  // about someone ("ik ben morgen om 10 uur weg") or without a time stays the model's.
  { id: 'calendar.addEvent.dayTime', name: 'calendar:addEvent(day-and-time)', build: (_m, text) => {
    const read = readDayAndTime(text);
    if (!read || !read.time || !read.rest) return null;
    // the words that ANNOUNCE an appointment are not its title ("nieuwe afspraak: koekhappen …" is "koekhappen")
    const rest = read.rest.replace(APPOINTMENT_LEAD, '').trim();
    if (!rest) return null;
    read.rest = rest;
    const words = read.rest.split(' ');
    if (words.length > 4 || words.some((w) => PERSON_WORDS.has(w))) return null;
    return { opId: 'addEvent', args: { title: caseOf(text, read.rest), when: `${read.day}T${read.time}` }, appOrigin: 'calendar' };
  } },
];

/** Every rule id the household's words must carry in every language (the guard reads it). */
export const GATE_RULE_IDS = Object.freeze(GATE_RULES.map((r) => r.id));


const NOT_A_THING = /^(?:mee|het|dat|dit|niks|niets|wat|ook|even|it|that|this|nothing|what)\b/i;
const PERSON_WORDS = new Set(['ik', 'je', 'jij', 'we', 'wij', 'hij', 'zij', 'ze', 'u', 'jullie', 'mij', 'me', 'i', 'you', 'he', 'she', 'they', 'my', 'mijn']);
/** Words in a "who" slot that name nobody the bot could know: the person words, and the like. */
const NOT_A_PERSON = new Set([...PERSON_WORDS, 'it', 'het', 'dat', 'dit', 'er', 'iemand', 'niemand', 'iedereen', 'someone', 'nobody', 'everyone', 'everybody', 'we']);
/** The words of `lower` as they were typed in `original` (the reader lowercases). */
const caseOf = (original, lower) => { const i = original.toLowerCase().indexOf(lower); return i >= 0 ? original.slice(i, i + lower.length) : lower; };
// A chore that says WHO ("voor mij", "voor Bert") or WHEN (a day word): the who-and-when rule reads it when it can
// (a person, and a day the bounded reader reads); the plain chore rule leaves it alone, and anything else is the model's.
const CHORE_WHO_OR_WHEN = /\b(?:voor\s+\S+|for\s+\S+|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|morgen|vandaag|overmorgen|volgende\s+week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|next\s+week)\b/i;

const HH_LIST_ALIASES = {
  shopping: 'shopping', groceries: 'shopping', grocery: 'shopping',
  boodschappen: 'shopping', boodschappenlijst: 'shopping', boodschappenlijstje: 'shopping',
  errand: 'errand', errands: 'errand', klusje: 'errand', klusjes: 'errand',
  repair: 'repair', repairs: 'repair', reparatie: 'repair', reparaties: 'repair',
  schedule: 'schedule', schedules: 'schedule', agenda: 'schedule',
};
/** "stokbrood, melk en eieren" → three items; a single item stays one ("brood en eieren" is a deliberate pair only
 *  when written without a comma list — the same rule as a person reading it). */
export function splitItems(text) {
  const s = String(text ?? '').trim();
  if (!/,/.test(s)) return [s];
  return s.split(/\s*,\s*|\s+(?:en|and)\s+/i).map((x) => x.trim()).filter(Boolean);
}

/** A household list named the way people say it ("boodschappen", "klusjes", "groceries") → the addItem enum value, or null. */
export function householdListType(word) {
  const w = String(word ?? '').trim().toLowerCase().replace(/(?:lijstje|lijst|list)$/, '');
  return HH_LIST_ALIASES[w] ?? HH_LIST_ALIASES[String(word ?? '').trim().toLowerCase()] ?? null;
}
/**
 * A command's enum args named the way people say them ("boodschappen") → the declared value ("shopping"), for the ops
 * whose enum is a household list type. Anything the op does not declare, or that is already a declared value, stays.
 * @param {{opId: string, args?: object}} cmd
 * @param {{opsById?: Map<string, {op?: object}>}} catalogue
 */
export function coerceListArgs(cmd, catalogue) {
  const op = catalogue?.opsById?.get?.(cmd.opId)?.op;
  const args = { ...(cmd.args ?? {}) };
  for (const p of (op?.params ?? [])) {
    if (p?.kind !== 'enum' || !Array.isArray(p.of)) continue;
    const v = args[p.name];
    if (typeof v !== 'string' || p.of.includes(v)) continue;
    const alt = householdListType(v);
    if (alt && p.of.includes(alt)) args[p.name] = alt;
  }
  return { ...cmd, args };
}
// The household circle's own rules: what each one does with the slots its words (gate.<lang>.json) hand back.
const CIRCLE_RULES = [
  // "zet melk op de boodschappen" · "add milk to the shopping list" — a known list type, one or more things
  { id: 'circle.addItem.typed', name: 'household:addItem(typed-list)', build: (m) => {
    const type = householdListType(m.list);
    const items = splitItems(m.items);
    // a comma line is the model's to read (what is one item is its call, not a rule's)
    if (!type || items.length !== 1) return null;
    return { opId: 'addItem', args: { type, text: items[0] }, ...(items.length > 1 ? { more: items.slice(1).map((t) => ({ opId: 'addItem', args: { type, text: t } })) } : {}) };
  } },
  // "voeg toe: spruiten kopen" (always ours, never a task) · "voeg melk toe" (no list named → the shell asks which)
  { id: 'circle.addItem.untyped', name: 'household:addItem(untyped-asks)', build: (m, _text, ctx) => {
    if (m.text !== undefined) return m.text ? { opId: 'addItem', args: { text: m.text } } : null;
    // With a conversation under way the MODEL decides — it has the recent turns ("doe broccoli erbij" after a
    // shopping-list exchange means shopping); the memory-less gate would only ask what the model already knows.
    if (Number(ctx?.memoryTurns) > 0) return null;
    const item = String(m.item ?? '').replace(/^(?:a|an|the|een|de|het)\s+/i, '');
    if (!item || /^(?:task|taak|klus)\b/i.test(item)) return null;   // "add task …" is a task — the tasks rule takes it
    return { opId: 'addItem', args: { text: item } };
  } },
  // "kaas is gekocht" · "the dishes are done" — a statement, not a command
  { id: 'circle.markComplete.stated', name: 'household:markComplete(stated-done)', build: (m) => (m.item ? { opId: 'markComplete', args: { match: m.item } } : null) },
  { id: 'circle.listOpen.typed', name: 'household:listOpenItems(typed-list-read)', build: (m) => { const type = householdListType(m.list); return type ? { opId: 'listOpenItems', args: { type } } : null; } },
  { id: 'circle.listTasks.read', name: 'household:listTasks(read)', build: () => ({ opId: 'listTasks', args: {} }) },
];
/** The circle rules' ids, in order — what the words guard checks each language against. */
export const CIRCLE_GATE_RULE_IDS = Object.freeze(CIRCLE_RULES.map((r) => r.id));
