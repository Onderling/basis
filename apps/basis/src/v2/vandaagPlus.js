/**
 * Vandaag's "+": an own note or an own appointment — the person's own items, in their own store (the own-devices
 * scope: carried to their other devices, never to a circle's members). One model both shells paint: the acts, their
 * fields, and the op each compiles to through the waist. Moving one into a circle later is the existing share act.
 */
import { appearanceWords } from './appearance.js';
import { OWN_DEVICES_SCOPE } from './grantsManifest.js';
import { getActiveScreen } from './userScreens.js';
import { readDayAndTime } from '../forms/parseDate.js';
import { nounWord } from './nounNames.js';
import { attachEntriesFor } from './attachEntries.js';
import { catalogueManifests } from './manifestSources.js';
import { actCard } from '../assistant/actCard.js';
import { renderGate } from '@onderling/app-manifest';
import { listsGateRules, circleListsFor, mayAddToSomeList, ADD_TO_NAMED_LIST } from './circleGate.js';
import { PASS_LINE_OP, passCard, passPlaces, passedWords } from './passLine.js';
import { GATE_WORDS, helpWords, helpQuestionOpeners, askOpeners, referringWords, referringAround, leadWords, inCircleWords, circleMessageText } from './gateWords.js';
import { answerHelp } from './help/helpAnswer.js';
import { HELP_CIRCLE_ID } from './helpCircle.js';
import { replyLine } from './replyLine.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/**
 * The acts the "+" offers: the composed manifests' attach entries declared for the OWN scope (`surfaces.attach.scopes`,
 * a noun's `attach` included), through the same projection and filter a circle's composer uses (`attachEntriesFor`) —
 * so an app that declares an own-scope entry shows up here with no basis code. Each act: what it makes (its noun),
 * its fields, the op that adds it, and the ops that change and take it away.
 * @param {{manifestsByOrigin?: Record<string, object>}} [a]   default: the catalogue this app runs
 */
export function plusActs({ manifestsByOrigin } = {}) {
  const byOrigin = manifestsByOrigin ?? Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
  return Object.freeze(attachEntriesFor({ manifestsByOrigin: byOrigin, scope: 'own' }).map((e) => Object.freeze({
    id: `${e.appOrigin}.${e.itemType ?? e.opId}`,
    appOrigin: e.appOrigin, opId: e.opId, noun: e.itemType ?? null,
    // an act that makes no item names itself (its entry's label): "Feedback geven"
    ...(e.itemType ? {} : { labelKey: e.label ?? null }),
    fields: Object.freeze((e.fields ?? (e.params ?? []).filter((p) => p.required).map((p) => ({ name: p.name, kind: p.kind === 'date' ? 'datetime' : 'text' })))
      .map((f) => Object.freeze({ ...f }))),
    ...(e.edit ? { edit: e.edit } : {}),
    ...(e.remove ? { remove: e.remove } : {}),
    // whom it goes to: the source the share op's `with` declares (read from that op, not the entry's add op)
    ...(e.share ? { share: e.share, shareWith: (byOrigin[e.appOrigin]?.operations ?? []).find((o) => o?.id === e.share)?.params?.find((p) => p?.name === 'with')?.pickerSource ?? null } : {}),
  })));
}

/** The acts on this device: the catalogue's own-scope entries. */
export const PLUS_ACTS = plusActs();

/**
 * An act's words ("Eigen afspraak"): basis's frame around the word the declaring manifest names its noun with.
 * @param {Function} t @param {{noun: string}} act
 */
/** The counter's key space for the sheet's OWN acts (beside each circle's features): what this person makes most. */
export const OWN_USAGE_SCOPE = 'own';

/**
 * The sheet's own acts, most used first on this device (`actionFrequency` under `OWN_USAGE_SCOPE`); acts never used
 * keep their declared order after them. No counter: the declared order. The host bumps the act on each save.
 */
export function orderedPlusActs(acts = PLUS_ACTS, frequency = null) {
  const ranked = typeof frequency?.top === 'function' ? frequency.top(OWN_USAGE_SCOPE, acts.length) : [];
  const byId = new Map(acts.map((a) => [a.id, a]));
  const first = ranked.map((id) => byId.get(id)).filter(Boolean);
  return [...first, ...acts.filter((a) => !first.includes(a))];
}

export function plusLabel(t, act) {
  if (!act?.noun && act?.labelKey) return t(act.labelKey);
  return t('circle.vandaag.plus_own', { noun: nounWord(t, act.noun) });
}

/** An act that makes no item and asks nothing (feedback: it opens a thread) runs at once — no empty form in between. */
export const actRunsAtOnce = (act) => Boolean(act) && !act.noun && !(act.fields?.length);

const EMPTY = { error: 'circle.vandaag.plus_empty' };

/** A moment from what was filled in: a picker's "YYYY-MM-DDTHH:mm", or words ("morgen om 14:00", "vrijdag 10:30") read
 *  by the one bounded reader; a day without a time is that day at nine. Null when it cannot be read. */
function momentOf(text) {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) { const d = new Date(text); return Number.isNaN(d.getTime()) ? null : d; }
  const r = readDayAndTime(text);
  if (!r?.day) return null;
  const d = new Date(`${r.day}T${r.time ?? '09:00'}`);
  return Number.isNaN(d.getTime()) ? null : d;
}
const word = (v) => (typeof v === 'string' ? v.trim() : '');
const actOf = (actId, acts = PLUS_ACTS) => acts.find((a) => a.id === actId) ?? null;

/** The args from what was filled in: every field, trimmed; a datetime read to an ISO moment — or `{error}`. */
function argsOf(act, values) {
  const args = {};
  for (const f of act.fields) {
    const v = word(values?.[f.name]);
    if (!v) return EMPTY;
    if (f.kind === 'datetime') {
      const at = momentOf(v);
      if (!at) return { error: 'circle.vandaag.plus_when_unread' };
      args[f.name] = at.toISOString();
    } else args[f.name] = v;
  }
  return { args };
}

/**
 * The op an act compiles to, from what was filled in — or `{error}` (a locale key) when something is missing.
 * Always on the OWN scope (named as the circle: the own route for a noun, the own agenda for the calendar).
 * @param {string} actId
 * @param {Record<string, string>} values   a datetime is a picker's local "YYYY-MM-DDTHH:mm" or words ("morgen om 14:00")
 * @returns {{app: string, opId: string, args: object}|{error: string}}
 *   (who it is made AS — the switcher's ticked self — is the call's, not the op's: the host passes `{ actAs }`)
 */
export function plusOp(actId, values = {}, { acts = PLUS_ACTS } = {}) {
  const act = actOf(actId, acts);
  if (!act) return EMPTY;
  const r = argsOf(act, values);
  if (r.error) return r;
  return { app: act.appOrigin, opId: act.opId, args: { circleId: OWN_DEVICES_SCOPE, ...r.args } };
}

/**
 * A row on Vandaag opening the sheet on itself: its act (by the row's noun), its words as made, its id — for an OWN
 * row only (a circle's row opens the circle's own actions; the sheet never edits a circle's item as if it were yours).
 * @param {{id: string, own?: boolean, circleId?: string|null, fields?: object, maker?: string|null}} row
 * @param {string} noun
 * @returns {{act: object, id: string, values: object, asSelf: string}|null}   `asSelf`: the self it is changed as
 */
export function plusEditFor(row, noun, { acts = PLUS_ACTS } = {}) {
  if (!row?.id || row.circleId || row.own === false) return null;
  // changed AS the self that made it: a row whose maker is not run here stays read-only
  if (row.maker === null) return null;
  const act = acts.find((a) => a.noun === noun) ?? null;
  if (!act || !act.edit) return null;
  const values = {};
  for (const f of act.fields) {
    const v = row.fields?.[f.name];
    if (v == null) continue;
    // a moment as the picker shows it (local "YYYY-MM-DDTHH:mm")
    if (f.kind === 'datetime') { const d = new Date(v); if (!Number.isNaN(d.getTime())) { const p = (n) => String(n).padStart(2, '0'); values[f.name] = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; continue; } }
    values[f.name] = String(v);
  }
  return { act, id: row.id, values, asSelf: row.maker ?? 'default' };
}

/** The change of an own item: the act's edit op with what was filled in — or `{error}`. */
export function plusSaveOp(actId, values = {}, { id, acts = PLUS_ACTS } = {}) {
  const act = actOf(actId, acts);
  if (!act?.edit || !id) return EMPTY;
  const r = argsOf(act, values);
  if (r.error) return r;
  return { app: act.appOrigin, opId: act.edit, args: { circleId: OWN_DEVICES_SCOPE, id, ...r.args } };
}

/** Taking an own item away: the act's remove op. */
export function plusRemoveOp(actId, { id, acts = PLUS_ACTS } = {}) {
  const act = actOf(actId, acts);
  if (!act?.remove || !id) return EMPTY;
  return { app: act.appOrigin, opId: act.remove, args: { circleId: OWN_DEVICES_SCOPE, id } };
}

/**
 * Sharing an own item with a contact ("Delen met…"): the act's share op, for the contact picked — or `{error}`.
 * The item stays the person's own; the op puts a copy in the pair circle the two of them share.
 */
export function plusShareOp(actId, { id, with: who, acts = PLUS_ACTS } = {}) {
  const act = actOf(actId, acts);
  if (!act?.share || !id || !word(who)) return EMPTY;
  return { app: act.appOrigin, opId: act.share, args: { circleId: OWN_DEVICES_SCOPE, id, with: word(who) } };
}

/**
 * Whom an own item can be shared with: the share op's `with` source (the agent's read of exactly the contacts the share
 * accepts — the pair circle of the self they are filed under is one of mine). The sheet filters nothing itself. Each: its id the value, its name the label.
 * @param {object} act
 * @param {(app: string, op: string, args: object) => Promise<any>} call
 * @returns {Promise<Array<{id: string, label: string}>>}
 */
export async function plusShareTargets(act, call) {
  const src = act?.shareWith;
  if (!act?.share || !src?.listOp || typeof call !== 'function') return [];
  const r = await Promise.resolve(call(src.appOrigin ?? act.appOrigin, src.listOp, {})).catch(() => null);
  // the read decides whom (the agent's `shareTargets`: exactly the contacts the share accepts) — the sheet filters nothing
  return (Array.isArray(r?.items) ? r.items : [])
    .filter((c) => c?.id)
    .map((c) => ({ id: String(c.id), label: String(c.label ?? c.id) }));
}

/** The words an act's noun goes by, in every language its manifest names it ("notitie", "afspraak", "appointment"). */
function wordsFor(act, manifestsByOrigin) {
  const names = manifestsByOrigin?.[act.appOrigin]?.nouns?.[act.noun]?.names ?? {};
  return Object.values(names).flatMap((n) => [n?.one, n?.other]).filter((w) => typeof w === 'string' && w).map((w) => w.toLowerCase());
}
const catalogueByOrigin = () => Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
// the moment a reading fills in: the day and the time that were SAID; no time said, the day alone (the form then asks
// for the time, `plusMomentNeedsTime`): a time nobody said is never filled in
const pickerMoment = (day, time) => (time ? `${day}T${time}` : day);
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Does this act's moment still need its time? The day a reading kept (a day was said, no time), or null. Both shells ask
 * for the time on that day and hold Save until it is there.
 * @param {{fields: Array<{name: string, kind?: string}>}} act @param {object} values
 * @returns {string|null}
 */
export function plusMomentNeedsTime(act, values = {}) {
  const f = (act?.fields ?? []).find((x) => x.kind === 'datetime');
  const v = f ? String(values?.[f.name] ?? '') : '';
  return DAY_ONLY.test(v) ? v : null;
}

/**
 * The question the sheet asks when a day was read but no time: the DAY in the person's words ("dinsdag 17 nov."), never
 * the stored form (2026-11-17). Null when there is nothing to ask. Both sheets show this one sentence.
 * @param {object} act @param {Record<string,string>} values
 * @param {{t: Function, lang?: string|null}} o
 * @returns {string|null}
 */
export function plusAskTime(act, values = {}, { t, lang = 'nl' } = {}) {
  const day = plusMomentNeedsTime(act, values);
  if (!day || typeof t !== 'function') return null;
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  const words = new Intl.DateTimeFormat(String(lang ?? 'nl').startsWith('en') ? 'en-GB' : 'nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' })
    .format(new Date(Date.UTC(y, m - 1, d)));
  return t('circle.vandaag.plus_which_time', { day: words });
}

/**
 * THE FREE LINE at the top of the "+" sheet: what was typed, read by the same bounded readers the circle chat uses —
 * the manifests' gate rules, then the day-and-time reader and the noun's own word ("notitie: …", "afspraak morgen
 * 14:00 …"). Only the sheet's own acts may be chosen; a reading that names anything else is no reading (the fields stay
 * empty, the line as typed). The act compiles on the OWN scope (`plusOp`), so a line can never reach a circle.
 * @param {string} line
 * @returns {{actId: string, values: Record<string, string>}|null}
 */
/**
 * What a reminder of one's own is ABOUT ("herinner me morgen om 9 uur aan de vuilnis" → "de vuilnis"), read by the
 * phrase table's own reminder rule (the household assistant's `remindMe` for "me"), or null when the line is no reminder.
 * @param {string} text
 * @returns {string|null}
 */
export function reminderThing(text) {
  for (const rule of listsGateRules(null, [{ name: NO_OWN_LIST }], { greeting: false })) {
    let cmd = null;
    try { cmd = rule.test(text) ? rule.command(text) : null; } catch { cmd = null; }
    if (cmd?.opId === 'remindMe' && cmd.args?.who === 'me' && cmd.args?.item) return String(cmd.args.item);
  }
  return null;
}

// each manifest's gate rule, built once per manifest (its phrasing is compiled when built): the "+" reads every line,
// and the suggestion pool every gate example, against the same few manifests
const gateRules = new WeakMap();
function gateOf(manifests) {
  return manifests.filter(Boolean).map((m) => {
    let rule = gateRules.get(m);
    if (!rule) { rule = renderGate([m])[0]; gateRules.set(m, rule); }
    return rule;
  });
}

export function plusRead(line, { acts = PLUS_ACTS, manifestsByOrigin, now } = {}) {
  const text = word(line);
  if (!text) return null;
  const byOrigin = manifestsByOrigin ?? catalogueByOrigin();
  // 1. the gate: an app's declared phrasing, accepted only when it names one of the sheet's acts
  const origins = new Set(acts.map((a) => a.appOrigin));
  for (const rule of gateOf(Object.values(byOrigin).filter((m) => origins.has(m?.app)))) {
    let cmd = null;
    try { cmd = rule.command(text); } catch { cmd = null; }
    const act = cmd && acts.find((a) => a.opId === cmd.opId && (!cmd.appOrigin || cmd.appOrigin === a.appOrigin));
    if (!act) continue;
    const values = {};
    for (const f of act.fields) if (cmd.args?.[f.name] != null) values[f.name] = String(cmd.args[f.name]);
    // a timed act whose phrasing left the moment in its words ("afspraak morgen 14:00 tandarts"): the day reader takes it out
    const dt = act.fields.find((f) => f.kind === 'datetime');
    const tf = act.fields.find((f) => f.kind !== 'datetime');
    if (dt && !values[dt.name] && tf && values[tf.name]) {
      const m = readDayAndTime(values[tf.name], now ? { now: () => new Date(now) } : {});
      if (m?.day) { values[dt.name] = pickerMoment(m.day, m.time); values[tf.name] = word(m.rest ?? ''); if (!values[tf.name]) delete values[tf.name]; }
    }
    if (Object.keys(values).length) return { actId: act.id, values };
  }
  // 2. the noun's own word at the start names the act; the day-and-time reader takes a moment out of the rest
  const lower = text.toLowerCase();
  let act = null; let rest = text;
  for (const a of acts) {
    const w = wordsFor(a, byOrigin).find((x) => lower === x || lower.startsWith(`${x}:`) || lower.startsWith(`${x} `));
    if (w) { act = a; rest = text.slice(w.length).replace(/^[:\s]+/, ''); break; }
  }
  const timed = (a) => a.fields.some((f) => f.kind === 'datetime');
  const moment = readDayAndTime(rest, now ? { now: () => new Date(now) } : {});
  // a day alone makes a line an appointment, unless the line ASKS something ("wat is het weer morgen", "…?"): a question
  // is not an act, nor is a line that asks without one or tells someone to ask ("wie komt morgen", "vraag aan de kring").
  // The openers are the gate's own (`_help.questions`, `_help.asks`); an act word above still names its act.
  // a line that names its place first ("Straat: vraag of …") asks the same: the opener is read after that name
  const opens = lower.replace(/^[^:]{1,60}:\s*/u, '');
  const asks = /\?\s*$/u.test(text) || [...helpQuestionOpeners(), ...askOpeners()].some((o) => lower.startsWith(o) || opens.startsWith(o));
  // …and unless what is left only POINTS back ("zet dat morgen om 10 in mijn agenda"): the fixed phrases cannot know
  // what "dat" is; the person's own model, which has the previous turns, reads it (none set: the "+" says so)
  // (a pointing word, and nothing else but the words around one: "onthoud dat de vuilnis dinsdag buiten gaat" says what)
  const points = () => {
    const ws = (moment?.rest ?? rest).toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
    const refers = referringWords(); const around = referringAround();
    return ws.some((w) => refers.has(w)) && ws.every((w) => refers.has(w) || around.has(w));
  };
  if (!act && moment?.day && !asks && !points()) act = acts.find(timed) ?? null;
  if (!act) return null;
  const values = {};
  let words = rest;
  if (timed(act)) {
    if (moment?.day) { const f = act.fields.find((x) => x.kind === 'datetime'); values[f.name] = pickerMoment(moment.day, moment.time); words = moment.rest ?? ''; }
    for (const w of wordsFor(act, byOrigin)) words = words.replace(new RegExp(`^${w}\\b[:\\s]*`, 'i'), '');
  }
  // "herinner me morgen om 9 uur aan de vuilnis": the reminder's own words are the title ("de vuilnis"), read by the
  // SAME rule the household assistant reads a reminder with (its {text} slot), never "herinner me aan de vuilnis"
  if (timed(act)) {
    const thing = reminderThing(text);
    if (thing) words = thing;
  }
  // "ik moet …", "I need to …": how the line opens, not what it makes (an appointment's title)
  if (timed(act)) {
    const low = word(words).toLowerCase();
    const lead = leadWords().find((w) => low === w || low.startsWith(`${w} `));
    if (lead) words = word(words).slice(lead.length);
  }
  const textField = act.fields.find((f) => f.kind !== 'datetime');
  if (textField && word(words)) values[textField.name] = word(words);
  return Object.keys(values).length ? { actId: act.id, values } : null;
}

/**
 * What the "+" line comes to:
 *   - `{ kind: 'own', actId, values }` — one of the sheet's own acts (`plusRead`), made on the own scope;
 *   - `{ kind: 'circle', command, to, circleId, atOnce }` — the line names something that lives in a circle. Each circle
 *     reads it with the SAME phrase table the box reads (`listsGateRules` over that circle's lists), then its own
 *     manifests' gate, offering only what works there. `atOnce` when the target is unambiguous: exactly one circle reads
 *     it, or the line names one of those that do (`circleId` set); otherwise a card with the circles in `to` to choose
 *     from (`circleId` null). The shell runs `command` as the person through `callSkill`, so the circle's own doors
 *     and governance apply: the "+" has no authority the circle's own composer lacks;
 *   - null — no reading.
 * THE PERSON'S OWN LISTS (`own`: the lists of the self ticked in the "+", and the word the card calls them by) are read
 * FIRST, with the same phrase table: a line naming one of them runs there at once (the own scope, `OWN_DEVICES_SCOPE`,
 * as `circleId`), unless a circle holds a list of that name too: then the card asks, 'mine' first. A line that MAKES a
 * list ("nieuwe lijst Vakantie") makes an own one, unless it names a circle ("Thuis: maak een lijst Vakantie").
 * @param {string} line
 * @param {{ circles?: Array<{id: string, name?: string, lists?: object[], manifestsByOrigin: object, availability?: {of: Function}|null}>, own?: {lists?: object[], name?: string}|null, acts?: object[], manifestsByOrigin?: object, now?: number, lang?: string|null }} [o]
 */
export function plusLineOutcome(line, { circles = [], own = null, acts = PLUS_ACTS, manifestsByOrigin, now, lang = null } = {}) {
  // "help", "?": what the "+" can do (read first: the help cards' matcher alone answers "help" with the wrong card)
  const asked = word(line).toLowerCase();
  if (helpWords().has(asked.replace(/[!.?]+$/u, '') || asked)) return { kind: 'help', acts: acts.map((a) => a.id) };
  // a message to the circle ("stuur een bericht naar de kring: ik ben later"): always a card, every circle a place to send
  // it (it reaches everyone); its yes runs `passLine`, as every line the "+" passes on (./passLine.js).
  const message = circleMessageText(line);
  if (message) {
    const places = (Array.isArray(circles) ? circles : []).filter((c) => c?.id && c.id !== HELP_CIRCLE_ID);
    const card = passCard(line, { text: message }, passPlaces({ circles: places }));
    if (card) return { kind: 'circle', atOnce: false, circleId: null, to: card.to, command: card.command, message: card.message };
  }
  const ownAct = plusRead(line, { acts, manifestsByOrigin, now });
  if (ownAct) return { kind: 'own', ...ownAct };
  const text = word(line);
  if (!text) return null;
  // the Help circle is where the Onderling bot answers, never a place for a person's things: the "+" never offers it
  const all = (Array.isArray(circles) ? circles : []).filter((c) => c?.id !== HELP_CIRCLE_ID);
  // "<circle>: …" names the circle: the rest is read there only
  const m = /^([^:]{1,60}):\s*(.+)$/u.exec(text);
  const before = m ? all.filter((c) => c?.name && String(c.name).trim().toLowerCase() === m[1].trim().toLowerCase()) : [];
  // … and so does "… in de kring <circle>" at its end
  const after = before.length ? null : namedAtTheEnd(text, all);
  // … when that circle reads the rest; else those words are the line's own
  const reads = after && (circleReading(after.rest, after.circle, { named: true }).command || unknownListReading(after.rest));
  const named = reads ? [after.circle] : before;
  const [scope, rest] = named.length === 1 ? [named, reads ? after.rest : m[2]] : [all, text];
  const mine = own && named.length !== 1 ? ownListsReading(text, own) : null;
  const ownTo = { circleId: OWN_DEVICES_SCOPE, name: own?.name ?? '', own: true };
  const atOwn = (command) => ({ kind: 'circle', atOnce: true, circleId: OWN_DEVICES_SCOPE, to: [ownTo], command: { ...command, args: { ...command.args, circleId: OWN_DEVICES_SCOPE } } });
  if (mine?.makes) return atOwn(mine.command);
  // a line that names a list some circle HOLDS is about that list: those circles read it, and a manifest's looser
  // phrasing elsewhere does not count (the tasks gate reads "zet melk op …" as a new task anywhere)
  const read = scope.map((c) => ({ circle: c, ...circleReading(rest, c, { named: named.length === 1 }) })).filter((x) => x.command);
  const byList = read.filter((x) => x.fromLists);
  // a list line naming a list that is nowhere (not own, no circle's): ask to make it as an OWN list, never a chore by
  // the tasks phrasing (the card's yes makes the list; nothing runs before it)
  if (!mine && !byList.length) {
    const asks = unknownListReading(rest);
    // the circle the line names, when it has lists: it is asked to be made there
    const at = named.length === 1 ? (offersLists(named[0]) ? { circleId: named[0].id, name: named[0].name ?? '' } : null) : ownTo;
    if (asks && at) {
      return {
        kind: 'circle', atOnce: false, circleId: null, to: [at], makeList: asks.list,
        command: { appOrigin: 'lists', opId: 'createList', args: { text: asks.list, circleId: at.circleId } },
        // the yes also puts the item on it: a person who said "zet melk op boodschappen" expects melk there (Fable)
        followUp: { appOrigin: 'lists', opId: 'addToList', args: { list: asks.list, text: asks.item, circleId: at.circleId } },
      };
    }
  }
  if (mine) {
    // an own list of that name: there at once, unless a circle holds one too (then the card, 'mine' first)
    if (!byList.length) return atOwn(mine.command);
    return { kind: 'circle', atOnce: false, circleId: null, to: [ownTo, ...byList.map(({ circle: c }) => ({ circleId: c.id, name: c.name ?? '' }))], command: mine.command };
  }
  const readers = byList.length ? byList : read;
  if (!readers.length) {
    // nothing to do here: a line that ASKS how something works ("hoe …", gate words `_help.questions`) is looked up in the
    // help cards (before any model reads it); only such a line: the cards' matcher alone hits ordinary lines on a keyword
    const asks = helpQuestionOpeners().some((o) => text.toLowerCase().startsWith(o));
    // looked up WITHOUT the person's circle names: a circle called "Thuis" is no help topic (the personas card says
    // "thuis"), so a line about a circle borrows no card by its name, while a real how-to question keeps its own
    const withoutCircles = all.reduce((acc, c) => (c?.unnamed !== true && typeof c?.name === 'string' && c.name.trim()
      ? acc.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${c.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'giu'), '$1')
      : acc), text);
    const card = asks ? answerHelp(withoutCircles, { lang: lang ?? undefined }) : null;
    return card ? { kind: 'help', card: { cardId: card.source?.cardId ?? null, text: card.text } } : null;
  }
  const to = readers.map(({ circle: c }) => ({ circleId: c.id, name: c.name ?? '' }));
  // what lands on the others' screens is a card first, even in the one circle that reads it (Frits 2026-12-23)
  const pick = readers.length === 1 && !plusCardFirst(readers[0].command) ? readers[0] : null;
  const command = (pick ?? readers[0]).command;
  return {
    kind: 'circle', atOnce: !!pick, circleId: pick ? pick.circle.id : null, to,
    command: pick ? { ...command, args: { ...command.args, circleId: pick.circle.id } } : command,
  };
}

/**
 * The circle acts the "+" shows as a card first, even where exactly one circle reads the line: what lands on the
 * other members' screens (a post on the board, an appointment in the circle's calendar, a task), so a line read wrong
 * (a question taken for an appointment, a date misread) is caught before anyone else sees it. An item on a list stays
 * at once: fast, and a mistake costs little (Frits 2026-12-23).
 */
const PLUS_CARD_FIRST = new Set(['pinboard.postRequest', 'calendar.addEvent', 'tasks.addTask']);
const isBoardPost = (cmd) => cmd?.appOrigin === 'pinboard' && cmd?.opId === 'postRequest';
export const plusCardFirst = (cmd) => PLUS_CARD_FIRST.has(`${cmd?.appOrigin}.${cmd?.opId}`);

/** The list ops a person's own lists answer in the "+" (what the phrase table reads to; a chore or a person is a circle's). */
/** Stands in for the list words while a person has no own list (a control character: never typed). */
/** The stand-in list word when a self has no own list yet: the lists table needs list words to compile; nobody types it. */
export const NO_OWN_LIST = '\u0000';
const OWN_LIST_OPS = new Set(['createList', 'addToList', 'listEntries', 'removeFromList', 'markListItemDone']);

/**
 * The person's own lists' reading of a line (`plusLineOutcome`): the box's phrase table over THEIR lists, accepted only
 * when it names one of them, or makes a list (`makes`). Their agenda is the calendar's, not a list here.
 * @returns {{command: {appOrigin: string, opId: string, args: object}, makes: boolean}|null}
 */
/**
 * A line that puts something on a list NOBODY holds ("zet melk op boodschappen" with no list of that name, own or in a
 * circle): the list it names and the item, or null. Read by the SAME phrase table as every list line (`listsGateRules`),
 * with the line's last one to three words tried as the list's name, so no second pattern decides what a list line is.
 * The "+" then asks to make that list instead of letting the tasks phrasing make a chore of it (the help-card audit).
 * @param {string} text
 * @returns {{list: string, item: string}|null}
 */
/**
 * The commands a "+" card's yes runs, in order: its command, then its follow-up when it has one (the make-a-list card:
 * make the list, then put the item on it). Both sheets run exactly these, stopping at the first that fails.
 * @param {{command?: object, followUp?: object}} card
 * @returns {object[]}
 */
export function plusCardCommands(card) {
  return [card?.command, card?.followUp].filter(Boolean);
}

export function unknownListReading(text) {
  // a line no list's words could make an add is none (the rule with an open list slot, compiled once)
  if (!mayAddToSomeList(text)) return null;
  const words = String(text ?? '').trim().replace(/[.!?]+$/u, '').split(/\s+/u).filter(Boolean);
  for (let n = 1; n <= Math.min(3, words.length - 1); n += 1) {
    const name = words.slice(-n).join(' ');
    // only the add-to-a-named-list rule can put it on THIS name (the others name the shopping or the chores list)
    for (const rule of listsGateRules(null, [{ name }], { greeting: false, only: [ADD_TO_NAMED_LIST] })) {
      let cmd = null;
      try { cmd = rule.test(text) ? rule.command(text) : null; } catch { cmd = null; }
      if (cmd?.opId === 'addToList' && cmd.args?.list === name && cmd.args?.text) return { list: name, item: String(cmd.args.text) };
    }
  }
  return null;
}

function ownListsReading(text, own) {
  const lists = (Array.isArray(own?.lists) ? own.lists : []).filter((l) => l?.name && l.defaultChild !== 'calendar-event');
  const names = new Set(lists.map((l) => l.name));
  // the table needs list words to compile; with no own list yet, a word nobody types stands in (only a make can read)
  for (const rule of listsGateRules(null, lists.length ? lists : [{ name: NO_OWN_LIST }], { greeting: false })) {
    let cmd = null;
    try { cmd = rule.test(text) ? rule.command(text) : null; } catch { cmd = null; }
    if (!cmd?.opId || !OWN_LIST_OPS.has(cmd.opId) || (cmd.appOrigin && cmd.appOrigin !== 'lists')) continue;
    const command = { appOrigin: 'lists', opId: cmd.opId, args: { ...(cmd.args ?? {}) } };
    if (cmd.opId === 'createList') return { command, makes: true };
    if (names.has(command.args.list)) return { command, makes: false };
    // "melk is gedaan": a tick names the item, not the list; the lists find it (`list` is optional on the op), so it
    // reads to the person's own lists when they have any
    if (command.opId === 'markListItemDone' && !command.args.list && command.args.item && lists.length) return { command, makes: false };
  }
  return null;
}

/**
 * The person's OWN lists, as `plusLineOutcome`'s `own` reads them: the lists' own read with the own scope named. `call`
 * runs an op AS the self ticked in the "+" (`(app, opId, args) => …`), so another self's lists are never read.
 */
export function plusOwnLists(call) {
  return circleListsFor((app, opId, args = {}) => call(app, opId, { ...args, circleId: OWN_DEVICES_SCOPE })).catch(() => []);
}

/** The "+" card's button for one place the line may run: a circle by its name, the person's own lists as theirs. */
export function plusCardLabel(t, to) {
  if (to?.contactId) return t('circle.vandaag.plus_message_to', { name: to.name });
  return to?.own ? t('circle.vandaag.plus_card_mine') : t('circle.vandaag.plus_circle_in', { name: to?.name || t('circle.screens.untitled') });
}

/**
 * The "+" card in words, the one wording both sheets and the thread use: a card whose ONLY place is the person's own
 * asks to confirm the act, named ("“maak een lijstje …”: een nieuwe lijst. Zal ik dat doen?", Bevestigen), since there
 * is no circle to choose; a card with a choice of places asks which, one button per place.
 * @param {{line?: string, to?: Array<object>, command?: {appOrigin?: string, opId?: string}}} card
 * @param {{t: Function}} o
 * @returns {{question: string, labelFor: (to: object) => string}}
 */
export function plusCardWords(card, { t } = {}) {
  // an act that was done already: what it did, and the button that puts it back
  if (card?.undo) return { question: card.said, labelFor: () => t('circle.vandaag.plus_undo') };
  // a setting of this conversation the model picked: what would change, never only that something would
  if (card?.setting) return { question: t(`circle.vandaag.plus_setting_ask.${card.setting}_${card.value}`), labelFor: () => t('circle.confirm.accept') };
  const to = Array.isArray(card?.to) ? card.to : [];
  // a list nobody holds: ask to make it (the yes runs the card's createList on the own lists)
  if (card?.makeList) return { question: t('circle.vandaag.plus_make_list_ask', { list: card.makeList }), labelFor: (to) => (to && !to.own ? plusCardLabel(t, to) : t('circle.confirm.accept')) };
  // a message: the message itself, who gets it on each button
  if (card?.message?.text) return { question: t(to.some((r) => r?.contactId) ? 'circle.vandaag.plus_message_ask_to' : 'circle.vandaag.plus_message_ask', { text: card.message.text }), labelFor: (r) => plusCardLabel(t, r), ...(card.mayRemember ? { remember: t('circle.vandaag.plus_message_remember') } : {}) };
  // an appointment or a task for a circle: the line as that act, the circle (or the circles) on the buttons
  if (plusCardFirst(card?.command) && !isBoardPost(card?.command)) {
    const act = t(`circle.vandaag.plus_card_act.${card.command.appOrigin}_${card.command.opId}`);
    return { question: t('circle.vandaag.plus_circle_confirm', { line: card?.line ?? '', act }), labelFor: (r) => plusCardLabel(t, r) };
  }
  // the act in its own words (the op's person description, never the model's), its values in the rows below it
  if (to.length === 1 && to[0]?.own) {
    const act = actCard(card?.command, { line: card?.line ?? '' })?.actPart ?? '';
    return { question: t('circle.vandaag.plus_own_confirm', { line: card?.line ?? '', act }), labelFor: () => t('circle.confirm.accept') };
  }
  // an ask to the circle's board says the ask itself (the words that led it are gone), the circle on its button
  if (isBoardPost(card?.command)) {
    return { question: t('circle.vandaag.plus_post_ask', { text: card.command.args?.text ?? '' }), labelFor: (r) => plusCardLabel(t, r) };
  }
  return { question: t('circle.vandaag.plus_circle_ask', { line: card?.line ?? '' }), labelFor: (r) => plusCardLabel(t, r) };
}

/**
 * The rows under a "+" card's question: each value the yes would run with, under its parameter's phrase, a value the
 * person did not type marked as the assistant's wording, and the line a level 3 to 5 act carries (`actCard`). Both
 * sheets paint exactly these; a card that says its act some other way (a setting, a message, an undo) has none.
 * @param {object} card @param {{t: Function}} o
 * @returns {string[]}
 */
export function plusCardRows(card, { t } = {}) {
  if (!card?.command || card.undo || card.setting || card.message) return [];
  const c = actCard(card.command, { line: card.line ?? '' });
  if (!c || c.tooLong) return [];
  const rows = c.rows.map((r) => t('circle.vandaag.plus_card_row', { label: r.label, value: r.value }) + (r.worded ? ` ${t('circle.vandaag.plus_card_worded')}` : ''));
  const toCircle = (card.to ?? []).some((r) => r && !r.own);
  if (c.levelKey && toCircle) rows.push(t(c.levelKey));
  return rows;
}

/**
 * What the "+" thread answers after a circle or own act ran: the reply line every door words an act with
 * (`replyLine`); for a read of one list (`listEntries`), its entries, the done ones marked, or that it is empty.
 * @param {object} result @param {{opId: string, args?: object, t: Function}} o
 */
/**
 * Whether the sheet shows an answer (or an error) on its own line below the thread. Every answer the door gives is kept
 * as the assistant's turn, so once the thread shows it the line below would say it twice (the walk, 2026-11-17): the
 * line is for an answer the thread does not hold yet (no thread, or not its last assistant turn).
 * @param {string|null} said  the answer or error line
 * @param {Array<{who: string, text: string}>} [turns]  the thread as the sheet shows it, oldest first
 */
export function plusAnswerLineShown(said, turns = []) {
  if (!said) return false;
  const answers = (Array.isArray(turns) ? turns : []).filter((x) => x?.who !== 'you');
  const last = answers.length ? answers[answers.length - 1] : null;
  return !(last && String(last.text ?? '').trim() === String(said).trim());
}

/** The card's other button: leave things as they are. After an act that was done already that means keeping it. */
export function plusCardNoLabel(card, { t }) {
  return t(card?.undo ? 'circle.vandaag.plus_keep' : 'circle.confirm.cancel');
}

export function plusDoneLine(result, { opId, args = {}, t } = {}) {
  const own = appearanceWords(result, { t }) ?? passedWords(result, { t });
  if (own) return own;
  const said = replyLine(result, { opId, args, t });
  // ANY read that answers items (a list's entries, the own agenda's appointments, …) is said by its name and its lines,
  // empty as "nothing on it": a read the "+" ran never ends in "could not read that"
  if (said || !result || result.ok === false || result.error || !(Array.isArray(result.items) || opId === 'listEntries')) return said;
  const name = result.title ?? args?.list ?? '';
  const items = (Array.isArray(result.items) ? result.items : []).map((i) => i?.label ?? i?.text ?? i?.title ?? '').filter(Boolean);
  if (!name) return items.length ? items.join(', ') : t('circle.vandaag.plus_read_none');
  return items.length ? t('circle.vandaag.plus_list_items', { name, items: items.join(', ') }) : t('circle.vandaag.plus_list_empty', { name });
}

/**
 * What the "+" answers to a how-to question a help card knows (`plusLineOutcome` kind 'help' with a card): the card's
 * own text. Plain "help" is generated from what the door offers (`plusHelp`, plusIntro.js).
 * @param {{card?: {text: string}|null}} o
 * @returns {string|null}
 */
export function plusHelpAnswer(o) {
  return o?.card?.text ?? null;
}

/**
 * One circle's reading of a line: the box's lists table first (`fromLists`: the circle holds the list it names), then the
 * circle's manifests' gate; only an op it offers. `{command: null}` when it reads nothing.
 */
function circleReading(text, c, { named = false } = {}) {
  const ms = Object.values(c?.manifestsByOrigin ?? {}).filter(Boolean);
  const av = c?.availability ?? null;
  const shown = (opId) => !av || av.of(opId).state !== 'hidden';
  const appOf = (opId) => ms.find((m) => m.app === 'lists' && (m.operations ?? []).some((o) => o.id === opId))?.app
    ?? ms.find((m) => (m.operations ?? []).some((o) => o.id === opId))?.app ?? null;
  const tryRules = (rules, needOffer) => {
    for (const rule of rules) {
      let cmd = null;
      try { cmd = rule.test(text) ? rule.command(text) : null; } catch { cmd = null; }
      if (!cmd?.opId) continue;
      const app = cmd.appOrigin ?? appOf(cmd.opId);
      if (!app || !shown(cmd.opId)) continue;
      if (needOffer && !offered(c, app, cmd.opId, ms, av)) continue;
      return { appOrigin: app, opId: cmd.opId, args: { ...(cmd.args ?? {}) } };
    }
    return null;
  };
  const lists = Array.isArray(c?.lists) ? c.lists : [];
  // the lists table needs list words to compile; a circle with no list yet, NAMED in the line, gets the word nobody types
  // (as the own lists do), so only a MAKE reads there: "Thuis: maak een lijst Boodschappen" is a newcomer's first list.
  // Unnamed, a make stays the person's own (plusLineOutcome reads the own lists first); no circle is guessed.
  const fromLists = lists.length
    ? tryRules(listsGateRules(null, lists, { greeting: false }), false)
    : !named ? null : (() => { const cmd = tryRules(listsGateRules(null, [{ name: NO_OWN_LIST }], { greeting: false }), false); return cmd?.opId === 'createList' ? cmd : null; })();
  if (fromLists) return { command: fromLists, fromLists: true };
  return { command: tryRules(gateOf(ms), true), fromLists: false };
}

/** Whether a list can be made in a circle. */
function offersLists(c) {
  const ms = Object.values(c?.manifestsByOrigin ?? {}).filter(Boolean);
  const av = c?.availability ?? null;
  return (!av || av.of('createList').state !== 'hidden') && offered(c, 'lists', 'createList', ms, av);
}

/**
 * The one circle a line names at its END ("zet chips op Feest in de kring Thuis", "… in Thuis"), and the line without
 * that; null when none is named or two circles carry the name.
 */
function namedAtTheEnd(text, circles) {
  const line = text.replace(/[.!?]+$/u, '').trim();
  const low = line.toLowerCase();
  for (const word of inCircleWords()) {
    const hits = circles.filter((c) => c?.unnamed !== true && typeof c?.name === 'string' && c.name.trim() && low.endsWith(` ${word} ${c.name.trim().toLowerCase()}`));
    if (hits.length > 1) return null;
    if (hits.length === 1) return { circle: hits[0], rest: line.slice(0, line.length - hits[0].name.trim().length - word.length - 2).trim() };
  }
  return null;
}

/** Whether a circle offers an op (the + menu's entries, or an op its manifests declare). */
function offered(c, app, opId, ms, av) {
  const offers = new Set(attachEntriesFor({ manifestsByOrigin: c?.manifestsByOrigin ?? {}, availability: av }).map((e) => `${e.appOrigin}.${e.opId}`));
  return offers.has(`${app}.${opId}`) || ms.some((m) => m.app === app && (m.operations ?? []).some((o) => o.id === opId));
}

/** The block that shows what each noun makes. */
const SHOWN_BY = Object.freeze({ note: 'notes', 'calendar-event': 'calendar' });

/**
 * After a save: when the active page has no block showing what was just made, the screen op that adds one (so the
 * person sees their note; it is an ordinary, undoable page change) — or null.
 * @param {object} book   the screens book
 * @param {string} actId
 * @returns {{opId: string, args: object}|null}
 */
export function plusFollowUp(book, actId) {
  const type = SHOWN_BY[actOf(actId)?.noun];
  const page = getActiveScreen(book ?? {});
  if (!type || !page) return null;
  if ((page.blocks ?? []).some((b) => b?.type === type)) return null;
  // a notes block takes the page's recent-notes default (userScreenBlocks.js); an agenda shows five
  return { opId: 'screen-add-block', args: { pageId: page.id, type, config: type === 'notes' ? {} : { limit: 5 } } };
}

/**
 * The op a "+" circle reading runs in one circle (`plusLineOutcome`'s `command`, at once or after the card's pick):
 * the command's own app and op, with the circle it runs in. Both shells run it as the person through `callSkill`.
 * @param {{appOrigin: string, opId: string, args?: object}|null} command
 * @param {string} circleId
 * @returns {{app: string, opId: string, args: object}|null}
 */
export function plusCircleOp(command, circleId) {
  if (!command?.appOrigin || !command?.opId || typeof circleId !== 'string' || !circleId) return null;
  // a line passed on names its place itself (a circle, a person or a bot), and runs as the person
  if (command.opId === PASS_LINE_OP) return { app: command.appOrigin, opId: command.opId, args: { ...(command.args ?? {}), to: circleId } };
  // the person's own lists run AS the self ticked in the "+" (`own`: the shell's call with that self); a circle's as the person
  return { app: command.appOrigin, opId: command.opId, args: { ...(command.args ?? {}), circleId }, ...(circleId === OWN_DEVICES_SCOPE ? { own: true } : {}) };
}

/** How many suggestions the "+" shows under its line at once. */
export const PLUS_SUGGESTIONS_SHOWN = param({ key: 'assistant.plusSuggestionsShown', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 5 });

/**
 * What the person can type in the "+" HERE: the gate rules' own examples (every language the gate speaks; each is
 * proven by the gate-words guard to give its rule's op), kept only where the "+" reads it with this person's circles
 * (`plusLineOutcome`: the circle filter, so a line that would do nothing is never offered). Computed once per sheet
 * open from the same circles the read uses.
 * @param {{circles?: object[], acts?: object[], manifestsByOrigin?: object, words?: object, lang?: string|null}} [o]  lang: the person's language, whose examples come first
 * @returns {string[]}
 */
export function plusSuggestionPool({ circles = [], acts = PLUS_ACTS, manifestsByOrigin, words = GATE_WORDS, lang = null } = {}) {
  return poolExamples(words, lang).filter((ex) => poolKeeps(ex, { circles, acts, manifestsByOrigin }));
}

// every gate example once, the person's own language first (the others after it, since the "+" reads every language)
function poolExamples(words, lang) {
  const seen = new Set();
  const langs = Object.keys(words ?? {}).sort((a, b) => (b === lang) - (a === lang));
  for (const entries of langs.map((l) => words[l])) {
    for (const [id, entry] of Object.entries(entries ?? {})) {
      if (id.startsWith('_')) continue;   // a word list, not a rule
      for (const ex of entry?.examples ?? []) if (typeof ex === 'string') seen.add(ex);
    }
  }
  return [...seen];
}

// an example stays when the "+" reads it here; one that would only ask to make a list nobody holds is no example
function poolKeeps(ex, { circles, acts, manifestsByOrigin }) {
  let read = null;
  try { read = plusLineOutcome(ex, { circles, acts, manifestsByOrigin }); } catch { read = null; }
  return Boolean(read && !read.makeList);
}

/** How long one slice of the pool's reading may hold the screen's thread before it hands it back, in ms. */
export const PLUS_POOL_SLICE_MS = param({ key: 'assistant.plusPoolSliceMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 12 });

// The pools already read, by what they were read against (the circles as the "+" reads them, the language): opening
// the "+" again with the same circles reads nothing. A few kept (another language, a circle added and removed).
export const PLUS_POOLS_KEPT = param({ key: 'assistant.plusPoolsKept', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 4 });
const keptPools = new Map();
const poolKey = ({ circles, manifestsByOrigin, lang }) => JSON.stringify([lang ?? null, Object.keys(manifestsByOrigin ?? {}).sort(),
  (circles ?? []).map((c) => [c?.id ?? null, c?.name ?? null, c?.unnamed === true, Object.keys(c?.manifestsByOrigin ?? {}).sort(), c?.availability ?? null, c?.lists ?? null])]);
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * `plusSuggestionPool`, read in slices so the screen keeps drawing while it reads (each example goes through the
 * whole "+" read; on a phone the full pool took 4.5 s in one go when the "+" opened), and kept while what it was read
 * against is unchanged. Both shells and the "+" door take the pool from here.
 * @param {{circles?: object[], acts?: object[], manifestsByOrigin?: object, words?: object, lang?: string|null}} [o]
 * @param {{sliceMs?: number, yieldTurn?: () => Promise<void>, now?: () => number}} [opts]  yieldTurn: how a slice hands the thread back
 * @returns {Promise<string[]>}
 */
export async function plusSuggestionPoolInSlices(o = {}, { sliceMs = PLUS_POOL_SLICE_MS, yieldTurn = nextTurn, now = () => Date.now() } = {}) {
  const { circles = [], acts = PLUS_ACTS, manifestsByOrigin, words = GATE_WORDS, lang = null } = o;
  const keepable = acts === PLUS_ACTS && words === GATE_WORDS;
  const key = keepable ? poolKey({ circles, manifestsByOrigin, lang }) : null;
  // kept as soon as it starts: a second ask while it reads (a line typed before the pool is there) shares this read
  if (key !== null && keptPools.has(key)) return keptPools.get(key);
  const reading = (async () => {
    const out = [];
    let sliceStart = now();
    for (const ex of poolExamples(words, lang)) {
      if (now() - sliceStart >= sliceMs) { await yieldTurn(); sliceStart = now(); }
      if (poolKeeps(ex, { circles, acts, manifestsByOrigin })) out.push(ex);
    }
    return out;
  })();
  if (key !== null) {
    keptPools.set(key, reading);
    if (keptPools.size > PLUS_POOLS_KEPT) keptPools.delete(keptPools.keys().next().value);
    // a read that failed is not kept: the next ask reads again
    reading.catch(() => { if (keptPools.get(key) === reading) keptPools.delete(key); });
  }
  return reading;
}

const suggestWords = (v) => String(v ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * The suggestions for what is typed so far: the pool's lines in which every typed word starts a word of the line,
 * at most `limit`; none under two letters, and none once the line is typed in full.
 * @param {string[]} pool @param {string} typed @param {{limit?: number}} [o]
 */
export function plusSuggest(pool, typed, { limit = PLUS_SUGGESTIONS_SHOWN } = {}) {
  const t = String(typed ?? '').trim().toLowerCase();
  if (t.length < 2) return [];
  const want = suggestWords(t);
  return (Array.isArray(pool) ? pool : [])
    .filter((line) => line.toLowerCase() !== t)
    .filter((line) => { const have = suggestWords(line); return want.every((w) => have.some((h) => h.startsWith(w))); })
    .slice(0, limit);
}
