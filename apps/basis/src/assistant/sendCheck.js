/**
 * THE QUESTION BEFORE SENSITIVE TEXT GOES TO A COMPANY'S MODEL: what one turn of the person's own "+" may send, judged
 * on this device with the fixed patterns of `presendFloor.js` (no model call). It knows the FORM of a bank account, a
 * citizen number, a phone number and an e-mail address, never the meaning of a text.
 *
 * It stands around the model client, so it sees what a call says: the instruction, the line, the own things looked
 * up for it, a read handed back. A value of a kind nobody decided on stops the call (`asked`), and nothing has left. The person's
 * earlier turns are never asked about again: their values go as placeholders (`conceal`), unless the kind is on the
 * persona's list as "written".
 */
import { PRESEND_DEFAULT_CONFIG, applyPresendFloor } from '../v2/presendFloor.js';
import { SEND_KINDS } from '@onderling/agent-registry';

/** Does this route need the question? Only a route nobody outside can read does not; an unknown one does. */
export const routeAsksFirst = (route) => !(route?.kind === 'local' || route?.kind === 'confidential');

// a mark no pattern matches and no person types, so each find can be told from the next
const MARK = (kind) => `\u0001${kind}\u0001`;
const MARKED = { rules: PRESEND_DEFAULT_CONFIG.rules, placeholders: Object.fromEntries(SEND_KINDS.map((k) => [k, MARK(k)])) };
const ANY_MARK = new RegExp(`\u0001(${SEND_KINDS.join('|')})\u0001`, 'g');

/** LLM-facing: how to treat a placeholder. */
const PLACEHOLDER_LINE = 'A word in square brackets such as [iban] or [phone 2] stands for a value the member kept back. Copy it exactly as it stands, never ask for it.';

/** A value with every string in it, however deep, replaced by what `fn` answers. */
const inStrings = (v, fn) => {
  if (typeof v === 'string') return fn(v);
  if (Array.isArray(v)) return v.map((x) => inStrings(x, fn));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inStrings(x, fn)]));
  return v;
};

/**
 * One turn's check.
 * @param {object} a
 * @param {Record<string, 'written'|'without'>} [a.unasked]  the persona's list: the kinds sent without asking, and how
 * @param {{how: 'written'|'without', found: Array<{kind: string, value: string}>}|null} [a.answer]  the person's answer
 *        on the card. It covers the values that card showed, never one found later.
 */
export function createSendCheck({ unasked = {}, answer = null } = {}) {
  const names = new Map();    // value → its placeholder
  const values = new Map();   // placeholder → value
  const counts = {};
  const placeholderOf = (kind, value) => {
    if (!names.has(value)) {
      counts[kind] = (counts[kind] ?? 0) + 1;
      const base = PRESEND_DEFAULT_CONFIG.placeholders[kind];
      const name = counts[kind] === 1 ? base : base.replace(']', ` ${counts[kind]}]`);
      names.set(value, name);
      values.set(name, value);
    }
    return names.get(value);
  };
  const shown = new Set((answer?.found ?? []).map((f) => f.value));
  const howFor = (kind, value) => unasked[kind] ?? (shown.has(value) ? answer.how : null);
  /** The text with each find replaced by what `say(kind, value)` answers. */
  const each = (text, say) => {
    const { text: marked, hits } = applyPresendFloor(text, MARKED);
    if (!hits.length) return text;
    const queue = {};
    for (const h of hits) (queue[h.type] ??= []).push(h.value);
    return marked.replace(ANY_MARK, (_m, kind) => say(kind, queue[kind].shift()));
  };
  const reveal = (v) => inStrings(v, (s) => [...values].reduce((out, [name, value]) => out.split(name).join(value), s));

  const check = {
    /** What stopped a call: `[{kind, value}]`, or null. Read after the turn: the dispatcher swallows some errors. */
    asked: null,
    conceal: (text) => each(String(text ?? ''), (kind, value) => (unasked[kind] === 'written' ? value : placeholderOf(kind, value))),
    /** The model client for this turn. */
    around: (llm) => ({
      ...llm,
      invoke: async (req) => {
        const found = [];
        const judged = (v) => inStrings(v, (s) => each(s, (kind, value) => {
          const how = howFor(kind, value);
          if (!how && !found.some((f) => f.value === value)) found.push({ kind, value });
          return how === 'without' ? placeholderOf(kind, value) : value;
        }));
        // the tools are the app's own words, the same for everyone, so they are not read
        const system = judged(req?.system);
        const messages = (req?.messages ?? []).map((m) => (m && typeof m === 'object' ? { ...m, content: judged(m.content) } : judged(m)));
        if (found.length) { check.asked = found; throw new Error('asked-before-sending'); }
        const last = messages.at(-1);
        if (values.size && last) {
          const content = Array.isArray(last.content) ? [...last.content, { type: 'text', text: PLACEHOLDER_LINE }] : `${last.content ?? ''}\n${PLACEHOLDER_LINE}`;
          messages[messages.length - 1] = { ...last, content };
        }
        const r = await llm.invoke({ ...req, ...(system === undefined ? {} : { system }), messages });
        return values.size && r ? reveal(r) : r;
      },
    }),
  };
  return check;
}
