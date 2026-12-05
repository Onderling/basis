// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * FITNESS — every Alert the phone opens holds at most three buttons, because Android paints no more.
 *
 * Android's alert dialog has three button slots (positive, negative, neutral); React Native drops every button past
 * the third without a word. The thread's ⋯ menu (Hide, NKN for this person, Delete, Cancel) and the NKN period picker
 * (off, an hour, a day, a week, always, Cancel) were built with Alert.alert, so on an Android phone the NKN choice
 * could not be reached (phone walk 2026-12-05). A list of choices is a sheet (ChoiceSheet), never an alert.
 *
 * Counted per call: the button objects in the literal array (a conditional spread counts at its largest), and a
 * button list that is not a literal array is refused too, since nothing can count it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', 'src');
const MAX = 3;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(js|jsx|ts|tsx)$/.test(name)) yield p;
  }
}

/**
 * Past a string, template literal (its `${…}` parts included) or comment starting at `i`: the index of its last
 * character. `i` itself when nothing starts there.
 */
function skip(src, i) {
  const c = src[i];
  if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); return e < 0 ? src.length - 1 : e; }
  if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); return e < 0 ? src.length - 1 : e + 1; }
  if (c === '"' || c === "'") { for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++; return i; }
  if (c === '`') {
    for (i++; i < src.length && src[i] !== '`'; i++) {
      if (src[i] === '\\') { i++; continue; }
      if (src[i] === '$' && src[i + 1] === '{') i = closing(src, i + 1);
    }
    return i;
  }
  return i;
}

/** The index of the bracket that closes the one at `open`. */
function closing(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const j = skip(src, i);
    if (j !== i) { i = j; continue; }
    const c = src[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && --depth === 0) return i;
  }
  return src.length - 1;
}

const balanced = (src, open) => src.slice(open, closing(src, open) + 1);

/** The call's top-level arguments, as source text. */
function args(call) {
  const out = []; let depth = 0; let from = 1;
  for (let i = 1; i < call.length - 1; i++) {
    const j = skip(call, i);
    if (j !== i) { i = j; continue; }
    const c = call[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) { out.push(call.slice(from, i).trim()); from = i + 1; }
  }
  out.push(call.slice(from, call.length - 1).trim());
  return out.filter(Boolean);
}

/** Objects at the top level of a literal array's text. */
function objectsIn(list) {
  let n = 0; let depth = 0;
  for (let i = 1; i < list.length - 1; i++) {
    const j = skip(list, i);
    if (j !== i) { i = j; continue; }
    const c = list[i];
    if ('([{'.includes(c)) { if (c === '{' && depth === 0) n++; depth++; }
    else if (')]}'.includes(c)) depth--;
  }
  return n;
}

/**
 * Buttons in a literal array, or null when they cannot be counted: a conditional spread of literal arrays
 * (`...(x ? [..] : [])`) counts at its largest arm; any other spread (`...list.map(…)`) cannot be counted.
 */
export function buttonCount(list) {
  if (!list.startsWith('[')) return null;
  let n = 0; let depth = 0;
  for (let i = 1; i < list.length - 1; i++) {
    const j = skip(list, i);
    if (j !== i) { i = j; continue; }
    const c = list[i];
    if (depth === 0 && list.startsWith('...', i)) {
      let k = i + 3; while (/\s/.test(list[k])) k++;
      if (list[k] !== '(') return null;
      const spread = balanced(list, k);
      const arms = spread.slice(1, -1).split(/[?:]/).map((a) => a.trim()).filter((a) => a.startsWith('['));
      if (!arms.length || arms.some((a) => closing(a, 0) !== a.length - 1)) return null;
      n += Math.max(...arms.map(objectsIn));
      i = k + spread.length - 1;
      continue;
    }
    if ('([{'.includes(c)) { if (c === '{' && depth === 0) n++; depth++; }
    else if (')]}'.includes(c)) depth--;
  }
  return n;
}

function alertCalls() {
  const found = [];
  for (const file of files(SRC)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/Alert\.alert\s*\(/g)) {
      const call = balanced(src, m.index + m[0].length - 1);
      if (!call) continue;
      const line = src.slice(0, m.index).split('\n').length;
      found.push({ where: `${path.relative(SRC, file)}:${line}`, args: args(call) });
    }
  }
  return found;
}

describe('every Alert on the phone fits Android\'s three buttons', () => {
  it('counts a conditional spread at its largest', () => {
    expect(buttonCount("[{ text: 'a' }, ...(x ? [{ text: 'b' }] : []), { text: 'c' }]")).toBe(3);
    expect(buttonCount("[{ text: 'a', onPress: () => { go(); } }, { text: 'b' }]")).toBe(2);
    expect(buttonCount('buttons')).toBe(null);
    expect(buttonCount("[...xs.map((x) => ({ text: x })), { text: 'c' }]"), 'a mapped list cannot be counted').toBe(null);
    expect(buttonCount("[{ text: 'a' }, // the menu's own note\n { text: `${n ? `x${n}` : ''}` }]")).toBe(2);
  });

  it('finds the alerts, and none holds more than three buttons or an uncountable list', () => {
    const calls = alertCalls();
    expect(calls.length, 'the scan reaches the screens').toBeGreaterThan(10);
    const over = calls
      .filter((c) => c.args.length >= 3)
      .map((c) => ({ where: c.where, n: buttonCount(c.args[2]) }))
      .filter((c) => c.n === null || c.n > MAX);
    expect(over, 'a list of choices is a ChoiceSheet, never an Alert').toEqual([]);
  });
});
