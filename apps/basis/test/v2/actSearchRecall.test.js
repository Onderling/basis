/**
 * The act search's recall: about 200 lines in Dutch and English, each with the op it means, ranked over the ops a
 * chat may be offered. It reports recall at 1, 5 and 8 and is red below a floor. No model.
 *
 * Where the lines come from:
 *   - the gate files' examples (`locales/gate.<lang>.json`), the first of each rule in every language, read live;
 *   - the help cards' how-to lines (the headings and the "+" lines `appCards.js` quotes), read live;
 *   - one paraphrase per op description, in a person's own words (`actSearchRecall.lines.json`).
 *
 * The candidate set here stands in for the door's (`chatCandidates`, built beside the dispatch fence): weight 1 to 5,
 * some surface, not a lane, not `surfaces.internal`, not `NEVER_DELEGABLE`. The lanes are left out of the merge too.
 *
 * The numbers measured are in MEASURED below; the top-k default (8) and the search's thresholds are set from them.
 */
import { describe, it, expect } from 'vitest';
import { opWeight, NEVER_DELEGABLE } from '@onderling/app-manifest';
import { allManifests } from '../../src/v2/manifestSources.js';
import { mergeManifests } from '../../src/manifestMerge.js';
import { GATE_WORDS } from '../../src/v2/gateWords.js';
import { APP_HOWTO_CARDS } from '../../src/v2/help/appCards.js';
import { actIndex, actSearch, actSearchVerdict, ACT_SEARCH_TOP_K } from '../../src/assistant/actSearch.js';
import recallLines from './actSearchRecall.lines.json' with { type: 'json' };

const LANES = new Set(['governance', 'membership', 'keys', 'grants', 'items-lane', 'chat-lane']);
const manifests = allManifests().filter((m) => !LANES.has(m.app));
const catalogue = mergeManifests(manifests.map((m) => ({ manifest: m })));
const byApp = new Map(manifests.map((m) => [m.app, m]));

/** The pinboard machinery that still carries a chat surface: the dispatch fence's step marks it `surfaces.internal`. */
const MACHINERY = /^pinboard\.(broadcastCircle|record|verifyMembershipCodeForPeer)/;

const candidates = new Set();
for (const e of catalogue.opsById.values()) {
  const key = `${e.appOrigin}.${e.op.id}`;
  const s = e.op.surfaces ?? {};
  const surfaced = Object.keys(s).some((k) => k !== 'internal');
  const w = opWeight(byApp.get(e.appOrigin), e.op);
  const generic = !!e.op.__generic;
  if (s.internal || !surfaced || NEVER_DELEGABLE.has(key) || MACHINERY.test(key)) continue;
  if (!generic && !(w >= 1 && w <= 5)) continue;
  candidates.add(key);
}

/** A gate rule's op(s): most rules are named `<app>.<op>.<variant>`; the rest are listed here. */
const GATE_RULE_OPS = {
  'assistant.reminders.off': 'assistant.assistant-reminders',
  'assistant.reminders.on': 'assistant.assistant-reminders',
  'assistant.feedback': ['basis.feedback', 'assistant.assistant-feedback'],
  'lists.addToList.task': ['lists.addToList', 'tasks.addTask'],
  'lists.addToList.choreFor': ['lists.addToList', 'tasks.addTask'],
  'circle.addItem.typed': ['household.addItem', 'lists.addToList'],
  'circle.addItem.untyped': ['household.addItem', 'lists.addToList'],
  'circle.markComplete.stated': ['household.markComplete', 'lists.markListItemDone'],
  'circle.listOpen.typed': ['household.listOpenItems', 'lists.listEntries'],
  'circle.listTasks.read': ['tasks.listOpen', 'tasks.listMine'],
  'household.add:note.remember': 'household.__generic__:household:add:note',
  'household.list:note.ask': 'household.__generic__:household:list:note',
  'household.remove:note.forget': 'household.__generic__:household:remove:note',
};
/** Rules left out: a greeting is no op; passing a line on (`messages.passLine`) is on `NEVER_DELEGABLE`, so it is
 *  outside the candidate set (the "+" reaches it through its own card, not through the search). */
const GATE_NOT_AN_OP = new Set(['assistant.hello', '_message']);

function gateLines() {
  const out = [];
  for (const [lang, entries] of Object.entries(GATE_WORDS)) {
    for (const [id, entry] of Object.entries(entries)) {
      if (!Array.isArray(entry?.examples) || GATE_NOT_AN_OP.has(id)) continue;
      const [app, op] = id.split('.');
      const expect = GATE_RULE_OPS[id] ?? `${app}.${op}`;
      // the first example of each rule, per language: the gate reads these itself, the search must not lean on them
      out.push({ line: entry.examples[0], lang, expect, source: 'gate' });
    }
  }
  return out;
}

/** The help cards' how-to lines: each card's heading, and the "+" lines it quotes. */
const HELP_CARD_OPS = {
  'app.uitnodigen': ['tasks.issueInvite', 'pinboard.getCurrentMembershipCode', 'assistant.assistant-invite'],
  'app.lijst': 'lists.createList',
};
const HELP_LINE_OPS = { 'zet melk op Boodschappen': 'lists.addToList', 'add milk to Shopping': 'lists.addToList' };
function helpLines() {
  const out = [];
  for (const card of APP_HOWTO_CARDS) {
    const op = HELP_CARD_OPS[card.id];
    if (!op) continue;
    for (const lang of ['nl', 'en']) {
      out.push({ line: card.kop[lang], lang, expect: op, source: 'help' });
      for (const line of card.plusLines?.[lang] ?? []) out.push({ line, lang, expect: HELP_LINE_OPS[line] ?? op, source: 'help' });
    }
  }
  return out;
}

const LINES = [...gateLines(), ...helpLines(), ...recallLines.lines.map((l) => ({ ...l, source: 'paraphrase' }))];
const index = actIndex(catalogue, { manifests });
const wanted = (l) => (Array.isArray(l.expect) ? l.expect : [l.expect]);

function measure() {
  const at = { 1: 0, 5: 0, 8: 0, 13: 0 };
  const misses = [];
  const sure = { n: 0, right: 0, inK: 0 };
  for (const l of LINES) {
    const ranked = actSearch(index, l.line, { candidates, limit: 13 });
    const keys = ranked.map((r) => r.key);
    const rank = keys.findIndex((k) => wanted(l).includes(k));
    for (const k of Object.keys(at)) if (rank >= 0 && rank < Number(k)) at[k] += 1;
    if (actSearchVerdict(ranked) === 'sure') { sure.n += 1; if (rank === 0) sure.right += 1; if (rank >= 0 && rank < ACT_SEARCH_TOP_K) sure.inK += 1; }
    if (rank < 0 || rank >= 8) misses.push(`${l.source} ${l.lang} "${l.line}" → want ${wanted(l).join('|')}, got ${keys.slice(0, 3).join(', ') || 'nothing'}`);
  }
  const n = LINES.length;
  const pct = (x) => Math.round((1000 * x) / n) / 10;
  return { n, at1: pct(at[1]), at5: pct(at[5]), at8: pct(at[8]), at13: pct(at[13]), sure, misses };
}

/**
 * MEASURED 2026-12-31 on 209 lines over 252 candidates: recall@1 69.4 · @5 88.0 · @8 92.8 · @13 94.7.
 * "Sure" (score 0.5, gap 0.1) on 93 lines: 83 right at 1, 91 within the top 8. Floor 0.1: 4 lines fall below it,
 * none of them had the meant op in its top 8. Thirteen tools instead of eight buy 1.9 points for about 400 more
 * tokens a turn, so the default k is 8. The floors sit two to three points under the measure.
 */
const FLOOR = { at1: 67, at5: 85, at8: 90, sureInK: 0.95 };

describe('the act search: recall over the ops a chat may be offered', () => {
  it('holds about 200 lines in Dutch and English, each naming an op the candidate set holds', () => {
    expect(LINES.length).toBeGreaterThanOrEqual(180);
    expect(new Set(LINES.map((l) => l.lang))).toEqual(new Set(['nl', 'en']));
    const unknown = LINES.filter((l) => !wanted(l).some((k) => candidates.has(k))).map((l) => `${l.line} → ${wanted(l).join('|')}`);
    expect(unknown).toEqual([]);
  });

  it('finds the meant op at 1, 5 and 8 above its floor', () => {
    const m = measure();
    console.info(`act search recall over ${m.n} lines, ${candidates.size} candidates: @1 ${m.at1} · @5 ${m.at5} · @8 ${m.at8} · @13 ${m.at13}; sure ${m.sure.n}: ${m.sure.right} right at 1, ${m.sure.inK} in the top k`);
    if (process.env.ACT_SEARCH_MISSES) console.info(m.misses.join('\n'));
    expect(m.at1).toBeGreaterThanOrEqual(FLOOR.at1);
    expect(m.at5).toBeGreaterThanOrEqual(FLOOR.at5);
    expect(m.at8).toBeGreaterThanOrEqual(FLOOR.at8);
    expect(m.sure.inK / m.sure.n).toBeGreaterThanOrEqual(FLOOR.sureInK);
  });

  it('offers the top-k default, and never an op outside the candidates it is handed', () => {
    const only = new Set(['lists.addToList', 'calendar.addEvent']);
    const r = actSearch(index, 'zet melk op de boodschappenlijst', { candidates: only });
    expect(r.every((x) => only.has(x.key))).toBe(true);
    expect(actSearch(index, 'lijst taak afspraak kring bericht', { candidates }).length).toBeLessThanOrEqual(ACT_SEARCH_TOP_K);
    expect(actSearch(index, '   ', { candidates })).toEqual([]);
  });
});
