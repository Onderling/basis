#!/usr/bin/env node
/**
 * lint-html-sinks — a string handed to the page AS HTML is checked against what a peer can send.
 *
 * A message can be signed by a real member and still carry `<img src=x onerror=…>`: authenticity says who sent it,
 * not that it is safe to parse as markup. So every place that turns a string into DOM — `.innerHTML =` / `+=`,
 * `.outerHTML =`, `insertAdjacentHTML(…)`, `document.write(…)`, `dangerouslySetInnerHTML`, `srcdoc`,
 * `createContextualFragment(…)`, `setHTMLUnsafe(…)` — is one of:
 *   • a LITERAL: only string literals (no `${…}`), e.g. `el.innerHTML = ''` or a fixed hint. Always fine.
 *   • LISTED in `HTML_SINKS` below, per file: how many non-literal sinks the file has, and WHY its values are safe
 *     (where they come from). Inside a listed file, unless the entry says `holes: false`, every hole in the value —
 *     a `${…}` part or a `+` operand — must be one of: an escape call (`escapeHtml(…)`, `esc(…)`, `safe(…)`,
 *     `encodeURIComponent(…)`), `Number(…)` (optionally `.toFixed(n)`), a ternary whose branches pass, or a name the
 *     entry declares in `markup` (local markup built from literals and escaped parts, with its reason).
 * A NEW non-literal sink — in an unlisted file, or one more in a listed file — is red. One fewer is red too (update
 * the count), so the list never outlives its places. Prefer `textContent` and DOM building to any of this.
 *
 * Server side: a file that answers with `text/html` is listed in `SERVES_HTML` with what it puts in the page. A new
 * one is red; the guard does not read its holes (said plainly: it checks that the place is known, not its escaping).
 *
 * Object URLs: a blob URL lives in this page's origin, so a blob made with a sender's type (`text/html`, an svg with
 * a script) runs as a page of the app when it is opened in a tab of its own. Every `URL.createObjectURL(…)` therefore
 * takes `new Blob([…], { type: … })` whose type is a string literal or `pictureBlobType(…)` (apps/basis/src/v2/mediaType.js:
 * the type from the bytes), or its file is in `OBJECT_URLS` with why. A `data:` URL is not checked: it has an opaque
 * origin (it cannot reach the app's storage) and browsers refuse to open it as a top-level page.
 *
 * WHAT IT MISSES: a sink reached through an alias (`el['inner' + 'HTML']`), a URL sink (`a.href = peerValue` with a
 * `javascript:` scheme), and an object URL whose Blob was built elsewhere and passed in under a listed file.
 *
 * Scope: tracked files under apps/ and packages/ (js, mjs, cjs, jsx, ts, tsx, html); tests, fixtures, vendored and
 * built files are skipped as not code that runs in a page.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lineAt } from './guard-where.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

const DEMO = 'a developer demo page in packages/core, opened from disk: not in the package `files`, not served by anything';

/** Per file: the count of non-literal sinks, why they are safe, and the local markup names its holes may use. */
export const HTML_SINKS = Object.freeze({
  'apps/companion-node/src/manageServer.js': {
    sinks: 2,
    why: "the node's own /manage page: the pairing code (node-made, escaped) and node.status (tenant ids and relay URL, escaped); class names and labels are literals",
    markup: { tn: 'the tenant rows: literals around esc(t.id)' },
  },
  'apps/tasks-v0/src/ui/i18nBootstrap.js': {
    sinks: 1,
    why: 'the locale value is ours (tasks-v0 locale files); params never enter the markup, they are set as text into slots after the parse',
    markup: { "_withSlots(key, params)": 'the locale value with each {{param}} replaced by an empty slot span' },
  },
  'apps/tasks-v0/web/app.js': {
    sinks: 6,
    why: 'task rows of the tasks-v0 dev UI: every task field (a peer can write tasks) goes through escapeHtml',
    markup: {
      subHint: 'literal span around escaped parent text and id', subCount: 'literal span around counts of a local array',
      skills: 'literal spans around escaped skills', assignee: 'literal span around an escaped short id',
      masterChip: 'literal span around an escaped id', due: 'literal span around a locale date string of Number dueAt',
      refHtml: 'a link or code element around the escaped deliverable ref', byTxt: 'an escaped short id',
    },
  },
  'apps/tasks-v0/web/circle.html': {
    sinks: 6,
    why: 'the circle page of the tasks-v0 dev UI: member, request, role, binding and pay fields go through escapeHtml or Number',
    markup: {
      compChip: 'a literal chip', youChip: 'a literal chip', removeBtn: 'a literal chip or button with an escaped id',
      modeChip: 'one of three literal chips', actions: 'literal buttons with escaped chat ids',
    },
  },
  'apps/tasks-v0/web/circles.html': {
    sinks: 4,
    why: 'the circles list of the tasks-v0 dev UI: names, ids and URIs escaped, counts through Number',
    markup: { podSuffix: 'a literal arrow around an escaped pod URI' },
  },
  'apps/tasks-v0/web/dag.html': { sinks: 1, why: 'task text and status escaped' },
  'apps/tasks-v0/web/inbox.html': { sinks: 1, why: 'inbox text, event label and time escaped' },
  'apps/tasks-v0/web/mine.html': {
    sinks: 2,
    why: 'cadence rows (event names from a literal list in the page) and planner suggestions (escaped)',
    markup: { ev: 'one of the literal event names in the page', span: 'a literal arrow between escaped dates, or a literal' },
  },
  'apps/tasks-v0/web/task.html': {
    sinks: 4,
    why: 'task detail of the tasks-v0 dev UI: chips, deliverable and history escaped',
    markup: { "parts.join('')": 'literal chips around escaped values', refHtml: 'a link or code element around the escaped ref' },
  },
  'packages/core/demo-dot.html': { sinks: 2, holes: false, why: DEMO },
  'packages/core/demo-full.html': { sinks: 16, holes: false, why: DEMO },
  'packages/core/demo.html': { sinks: 4, holes: false, why: `${DEMO}; in-process agents only, no network` },
  'packages/core/mesh-chat.html': { sinks: 3, holes: false, why: `${DEMO}; peer text goes through esc()` },
  'packages/core/transport-demo.html': { sinks: 8, holes: false, why: DEMO },
  'packages/core/tunnel-test.html': { sinks: 1, holes: false, why: DEMO },
});

/** Per file: the count of object URLs not made from a typed Blob of a literal or sniffed type, and why each is safe. */
export const OBJECT_URLS = Object.freeze({
  'apps/basis/src/v2/attachmentEncoder.js': { urls: 1, why: 'a File the person picked on this device, read to resize it before it is sealed; never bytes from someone else' },
});

/** Files that answer an HTTP request with `text/html`, and what they put in the page. */
export const SERVES_HTML = Object.freeze({
  'apps/basis/src/v2/toolboxPages.js': "a toolbox's static page files, and a refusal page whose title and body are escaped t() output",
  'apps/companion-node/src/manageServer.js': 'the fixed /manage page (no value in it; the page fills itself from the API)',
  'apps/folio/src/auth/authRoutes.js': "a sign-in error page: the provider's code and message escaped",
  'apps/folio/src/server/static/markdownView.js': "not a server: parses marked's output with DOMParser to scrub it (no consumer yet)",
  'packages/core/src/a2a/A2ATransport.js': 'the MIME table of its static file server',
  'packages/relay/src/server.js': 'the MIME table of its static file server (with nosniff and a script policy)',
  'packages/sync-engine/src/SyncEngine.js': 'a content-type guess for a file it uploads to a pod; nothing rendered',
});

const SINK = /\.(?:innerHTML|outerHTML)\s*\+?=(?!=)|\binsertAdjacentHTML\s*\(|\bdocument\.write(?:ln)?\s*\(|\bdangerouslySetInnerHTML\b|\bsrcdoc\b|\bcreateContextualFragment\s*\(|\bsetHTMLUnsafe\s*\(/g;
const SOURCE = /\.(m?js|cjs|jsx|ts|tsx|html)$/;
const SKIP = /(^|\/)(node_modules|test|tests|__tests__|test-browser|e2e|fixtures|__fixtures__|dist|build|coverage|vendor|archive)\//;
const SKIP_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|\.min\.js$/;
const ESCAPES = ['escapeHtml', 'esc', 'safe', 'encodeURIComponent'];

/** The end of a quoted string or template literal starting at `i` (index just past its closing quote). */
function skipQuoted(s, i) {
  const q = s[i];
  let j = i + 1;
  while (j < s.length && s[j] !== q) {
    if (s[j] === '\\') { j += 2; continue; }
    if (q === '`' && s[j] === '$' && s[j + 1] === '{') { j = skipBalanced(s, j + 1); continue; }
    if (q !== '`' && s[j] === '\n') return j;
    j += 1;
  }
  return j + 1;
}

/** From an opening bracket at `i`, the index just past its partner (quotes respected). */
function skipBalanced(s, i) {
  const open = s[i];
  const close = { '(': ')', '[': ']', '{': '}' }[open];
  let depth = 0;
  let j = i;
  while (j < s.length) {
    const c = s[j];
    if (c === '\'' || c === '"' || c === '`') { j = skipQuoted(s, j); continue; }
    if (c === open) depth += 1;
    else if (c === close) { depth -= 1; if (depth === 0) return j + 1; }
    j += 1;
  }
  return j;
}

const CONTINUES = /^[+?:.|&]/;
const ENDS_OPEN = /[+?:(,=|&]\s*$/;

/**
 * The value expression of a sink: after `=` for an assignment, the HTML argument for a call. A small scanner, not a
 * parser: it stops at `;`, at a closing bracket of an outer level, at a top-level `,` in a call, or at a line break
 * the next line does not continue.
 */
export function valueAt(s, start, { call = false } = {}) {
  let j = start;
  let out = '';
  while (j < s.length) {
    const c = s[j];
    if (c === '\'' || c === '"' || c === '`') { const e = skipQuoted(s, j); out += s.slice(j, e); j = e; continue; }
    if (c === '(' || c === '[' || c === '{') { const e = skipBalanced(s, j); out += s.slice(j, e); j = e; continue; }
    if (c === ';' || c === ')' || c === ']' || c === '}' || (call && c === ',')) break;
    if (c === '\n') {
      const rest = s.slice(j + 1).trimStart();
      if (!ENDS_OPEN.test(out) && !CONTINUES.test(rest) && out.trim()) break;
    }
    out += c;
    j += 1;
  }
  return out.trim();
}

/** Split `expr` at a top-level operator character (quotes and brackets respected). */
function splitTop(expr, chars) {
  const parts = [];
  let cur = '';
  let j = 0;
  while (j < expr.length) {
    const c = expr[j];
    if (c === '\'' || c === '"' || c === '`') { const e = skipQuoted(expr, j); cur += expr.slice(j, e); j = e; continue; }
    if (c === '(' || c === '[' || c === '{') { const e = skipBalanced(expr, j); cur += expr.slice(j, e); j = e; continue; }
    if (chars.includes(c)) { parts.push({ text: cur, op: c }); cur = ''; j += 1; continue; }
    cur += c;
    j += 1;
  }
  parts.push({ text: cur, op: null });
  return parts;
}

const isPlainString = (e) => /^(['"])(?:\\.|(?!\1)[^\\\n])*\1$/.test(e) || (/^`[^`]*`$/.test(e) && !e.includes('${'));
const stripParens = (e) => { let x = e.trim(); while (x.startsWith('(') && skipBalanced(x, 0) === x.length) x = x.slice(1, -1).trim(); return x; };
const wholeCall = (e, name) => e.startsWith(`${name}(`) && skipBalanced(e, name.length) === e.length;

/** The `${…}` holes of one template literal (the text between its backticks). */
function templateHoles(tpl) {
  const holes = [];
  let j = 1;
  while (j < tpl.length - 1) {
    if (tpl[j] === '\\') { j += 2; continue; }
    if (tpl[j] === '$' && tpl[j + 1] === '{') { const e = skipBalanced(tpl, j + 1); holes.push(tpl.slice(j + 2, e - 1).trim()); j = e; continue; }
    j += 1;
  }
  return holes;
}

/** The holes of a value: each `+` operand that is not a plain string, and each `${…}` of each template operand. */
export function holesOf(value) {
  const holes = [];
  for (const { text } of splitTop(value, ['+'])) {
    const e = stripParens(text.trim());
    if (!e || isPlainString(e)) continue;
    if (/^`[\s\S]*`$/.test(e) && skipQuoted(e, 0) === e.length) holes.push(...templateHoles(e));
    else holes.push(e);
  }
  return holes;
}

/** Is a value only string literals? */
export function isLiteral(value) {
  return holesOf(value).length === 0;
}

/** Does a hole pass: an escape, a Number, a ternary of passing branches, a declared markup name, or a plain string? */
export function holeOk(hole, markup = {}) {
  const e = stripParens(hole);
  if (!e || isPlainString(e)) return true;
  if (Object.hasOwn(markup, e)) return true;
  if (ESCAPES.some((n) => wholeCall(e, n))) return true;
  if (/^Number\(/.test(e)) {
    const end = skipBalanced(e, 6);
    if (end === e.length || /^\.toFixed\(\d\)$/.test(e.slice(end))) return true;
  }
  const q = splitTop(e, ['?']);
  if (q.length >= 2) {
    const branches = splitTop(q.slice(1).map((p) => p.text).join('?'), [':']);
    if (branches.length === 2) return holeOk(branches[0].text, markup) && holeOk(branches[1].text, markup);
  }
  if (/^`[\s\S]*`$/.test(e) && skipQuoted(e, 0) === e.length) return templateHoles(e).every((h) => holeOk(h, markup));
  return false;
}

/** Every sink in a source: `{ line, value, literal }`. */
export function sinksIn(src) {
  const out = [];
  for (const m of src.matchAll(SINK)) {
    const line = lineAt(src, m.index);
    const text = src.split('\n')[line - 1].trim();
    if (text.startsWith('//') || text.startsWith('*') || text.startsWith('/*')) continue;
    const tok = m[0];
    let value;
    if (/=$/.test(tok)) value = valueAt(src, m.index + tok.length);
    else if (/insertAdjacentHTML/.test(tok)) {
      const afterComma = src.indexOf(',', m.index);
      value = valueAt(src, afterComma + 1, { call: true });
    } else if (/\($/.test(tok)) value = valueAt(src, m.index + tok.length, { call: true });
    else value = tok; // a JSX prop or attribute name: always counted, never literal
    out.push({ line, value, literal: /\($|=$/.test(tok) ? isLiteral(value) : false });
  }
  return out;
}

/** The findings for one file's source against its entry. */
export function checkFile(rel, src, entry) {
  const problems = [];
  const open = sinksIn(src).filter((s) => !s.literal);
  if (!entry) {
    for (const s of open) problems.push(`  ${rel}:${s.line}: a string is put into the page as HTML from a value, not a literal.\n    Fix: build the DOM (createElement + textContent), or escape every hole and list the file in HTML_SINKS with where its values come from.`);
    return problems;
  }
  if (open.length !== entry.sinks) {
    problems.push(`  ${rel}: ${open.length} non-literal HTML sink(s), HTML_SINKS says ${entry.sinks} (lines ${open.map((s) => s.line).join(', ')}).\n    Fix: a new sink is checked against what a peer can send first; then set the count. One fewer: lower the count.`);
  }
  if (entry.holes !== false) {
    for (const s of open) {
      for (const h of holesOf(s.value)) {
        if (!holeOk(h, entry.markup)) problems.push(`  ${rel}:${s.line}: \`${h.replace(/\s+/g, ' ').slice(0, 90)}\` goes into the HTML unescaped.\n    Fix: escapeHtml(…) / Number(…), or textContent; a local markup variable goes in the entry's \`markup\` with its reason.`);
      }
    }
  }
  return problems;
}

const OBJECT_URL = /\bURL\.createObjectURL\s*\(/g;
const SAFE_BLOB_TYPE = /^(['"])[\w.+/-]+\1$|^pictureBlobType\(/;

/** The object URLs in a source whose Blob type is not a literal or the sniffed picture type: `{ line, arg }`. */
export function looseObjectUrls(src) {
  const out = [];
  for (const m of src.matchAll(OBJECT_URL)) {
    const line = lineAt(src, m.index);
    const text = src.split('\n')[line - 1].trim();
    if (text.startsWith('//') || text.startsWith('*') || text.startsWith('/*')) continue;
    const open = m.index + m[0].length - 1;
    const arg = src.slice(open + 1, skipBalanced(src, open) - 1).trim();
    const blob = /^new Blob\(/.exec(arg) ? arg.slice('new Blob('.length, skipBalanced(arg, 'new Blob'.length) - 1) : null;
    const typeAt = blob ? blob.search(/\btype\s*:/) : -1;
    const type = typeAt >= 0 ? valueAt(blob, blob.indexOf(':', typeAt) + 1, { call: true }) : null;
    if (type && SAFE_BLOB_TYPE.test(type)) continue;
    out.push({ line, arg: arg.replace(/\s+/g, ' ').slice(0, 90) });
  }
  return out;
}

function trackedSources(root) {
  return execSync('git ls-files apps packages', { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter((f) => SOURCE.test(f) && !SKIP.test(f) && !SKIP_FILE.test(f));
}

const SERVES = /['"`]text\/html/;

function main() {
  const problems = [];
  const seenSink = new Set();
  const seenServe = new Set();
  const seenUrl = new Set();
  const files = trackedSources(ROOT);
  for (const rel of files) {
    let src;
    try { src = readFileSync(path.join(ROOT, rel), 'utf8'); } catch { continue; }
    if (src.search(SINK) >= 0) { seenSink.add(rel); problems.push(...checkFile(rel, src, HTML_SINKS[rel])); }
    const loose = looseObjectUrls(src);
    if (loose.length) {
      seenUrl.add(rel);
      const want = OBJECT_URLS[rel]?.urls ?? 0;
      if (loose.length !== want) {
        for (const u of loose) problems.push(`  ${rel}:${u.line}: an object URL from \`${u.arg}\`, its type not from the bytes (${loose.length} here, OBJECT_URLS says ${want}).\n    Fix: new Blob([bytes], { type: pictureBlobType(bytes) }) (apps/basis/src/v2/mediaType.js) or a literal type; a URL of the person's own file goes in OBJECT_URLS with why.`);
      }
    }
    if (SERVES.test(src)) {
      seenServe.add(rel);
      if (!SERVES_HTML[rel]) problems.push(`  ${rel}:${lineAt(src, src.search(SERVES))}: answers with text/html and is not in SERVES_HTML.\n    Fix: escape every value it puts in the page, then list it with what that is.`);
    }
  }
  for (const rel of Object.keys(OBJECT_URLS)) {
    if (!seenUrl.has(rel)) problems.push(`  scripts/lint-html-sinks.mjs: OBJECT_URLS '${rel}' makes no such object URL any more.\n    Fix: remove the entry.`);
  }
  for (const rel of Object.keys(HTML_SINKS)) if (!seenSink.has(rel)) problems.push(`  scripts/lint-html-sinks.mjs: HTML_SINKS '${rel}' has no sink any more.\n    Fix: remove the entry.`);
  for (const rel of Object.keys(SERVES_HTML)) if (!seenServe.has(rel)) problems.push(`  scripts/lint-html-sinks.mjs: SERVES_HTML '${rel}' serves no HTML any more.\n    Fix: remove the entry.`);
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`✖ lint-html-sinks: ${problems.length} problem(s) — a value reaches the page as HTML unchecked, or the list is stale`);
    process.exit(1);
  }
  console.log(`lint-html-sinks: ${files.length} files — every HTML sink is a literal or listed with its source, every listed hole escaped, every object URL typed from its bytes or a literal`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
