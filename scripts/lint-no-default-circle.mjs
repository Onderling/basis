#!/usr/bin/env node
/**
 * lint-no-default-circle — no code names a circle nobody joined: not 'household' as a circle id, not 'cc-default'.
 *
 * A person's node once had two stores that belonged to no circle: the 'household' bucket (where a household op went
 * when it named no circle) and the tasks engine's own circle 'cc-default' ("Onderling tasks"). Both are gone: an act
 * that names no circle while none is open is refused (`circle-required`), and a household bot's things live in its own
 * minted circle (`house-<hex>`, `householdBotStore.js`). What they cost while they lived was a filter at every reader
 * of "my circles" that left them out by name. This guard keeps either name from coming back as a circle id.
 *
 * What it reads, in the code with its comments dropped (a comment telling the history is prose, not an id):
 *   • any string literal that starts with `cc-default` (also pinboard's single group `cc-default-circle`);
 *   • `'household'` in a circle-id position: compared with, assigned to, defaulted into or keyed as a name that ends
 *     in circle / group / scope / Id / ID (`circleId === 'household'`, `groupId: 'household'`, `x ?? 'household'`
 *     after such a name), or as the first argument of a call that takes a circle id (`getStore('household')`,
 *     `ensureCircleSync('household')`, …).
 * What it does not read: `'household'` as the app origin (`callSkill('household', …)`, `app === 'household'`), as a
 * circle KIND, as a visibility or a reminder layer. Those are other words that share the spelling.
 *
 * Scope: apps/basis/{src,web,bin}, apps/basis-mobile/src, apps/pinboard/src and packages/<pkg>/src; tests, fixtures and
 * docs are skipped. Not read yet: apps/tasks-v0/src, whose standalone zero-config path (`createTasksAgent` with no
 * circle, `createCircleAgent({})`) still makes an implicit circle 'household'; basis always hands it a circle. `ALLOWED` names each site that may keep a name, with its reason; an entry that
 * matches nothing (or a different count) is red, so the list cannot outlive its reasons. No baseline.
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

/**
 * The sites that may keep a name: `{file, text, count, why}`. `text` is a piece of the code line, `count` how many
 * found lines in that file hold it.
 */
export const ALLOWED = Object.freeze([
  {
    file: 'apps/basis/src/v2/householdBucketGone.js', text: "LEGACY_BUCKET_ID = 'household'", count: 1,
    why: "the one-time move of what an older version left in the bucket into the person's own store (Frits 2026-12-27, \"ok yes move\"); the only reader of the old id",
  },
  // pinboard's single group is retired next, in its own PR (L1937 PR 5): until then these are its default group
  { file: 'apps/basis/src/core/agent/realAgent.js', text: "opts.pinboardGroup ?? 'cc-default-circle'", count: 4, why: "pinboard's single group, retired next (L1937 PR 5)" },
  { file: 'apps/basis/src/core/agent/chatReplyAdapters.js', text: "pinboardGroup ?? 'cc-default-circle'", count: 1, why: "pinboard's single group, retired next (L1937 PR 5)" },
  { file: 'apps/pinboard/src/browser.js', text: "group = 'cc-default-circle'", count: 1, why: "pinboard's single group, retired next (L1937 PR 5)" },
]);

const SKIP_DIRS = new Set(['node_modules', 'test', 'tests', '__tests__', 'test-browser', 'e2e', 'fixtures', '__fixtures__', 'docs', 'dist', 'build', 'coverage', 'tmp', '.expo', 'vendor']);
const SOURCE_FILE = /\.(m?js|cjs|jsx|ts|tsx)$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

const Q = '[\'"`]';
/** A string literal that starts with `cc-default`. */
const CC_DEFAULT = new RegExp(`${Q}cc-default`);
/** `'household'` after (or before) a name ending in circle/group/scope/Id/ID, joined by a compare, an assignment, a key or a default. */
const ID_NAME = '\\b\\w*(?:[cC]ircle|[gG]roup|[sS]cope|Id|ID)';
const OP = '\\s*(?:===|!==|==|!=|\\?\\?|\\|\\||:|=)\\s*';
const HOUSEHOLD_AS_ID = new RegExp(`${ID_NAME}${OP}${Q}household${Q}|${Q}household${Q}${OP}${ID_NAME}\\b`);
/** The calls whose first argument is a circle id. */
const CIRCLE_ID_CALLS = ['getStore', 'peek', 'rename', 'count', 'forget', 'forgetCircle', 'ensureCircleSync', 'ensureCircleMirror', 'getCircleScope', 'storeFor', 'circlePeersKey', 'circleSelf', 'rowAuthor'];
const HOUSEHOLD_IN_CALL = new RegExp(`\\b(?:${CIRCLE_ID_CALLS.join('|')})\\(\\s*${Q}household${Q}`);

/**
 * A source text with its comments blanked out (string literals kept, every newline kept, so lines stay where they
 * are). A small scanner, not a parser: line comments, block comments and the three quote kinds.
 * @param {string} src
 */
export function withoutComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '/' && next === '/') { let j = i; while (j < n && src[j] !== '\n') j += 1; out += blank(src.slice(i, j)); i = j; continue; }
    if (c === '/' && next === '*') { const end = src.indexOf('*/', i + 2); const j = end < 0 ? n : end + 2; out += blank(src.slice(i, j)); i = j; continue; }
    if (c === '\'' || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') { j += 2; continue; }
        if (c !== '`' && src[j] === '\n') break;
        j += 1;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/**
 * The lines of one source text that name a default circle: `[{line, text, what}]`.
 * @param {string} src
 */
export function defaultCircleSites(src) {
  const out = [];
  withoutComments(String(src)).split('\n').forEach((l, i) => {
    const what = CC_DEFAULT.test(l) ? 'cc-default' : (HOUSEHOLD_AS_ID.test(l) || HOUSEHOLD_IN_CALL.test(l)) ? 'household' : null;
    if (what) out.push({ line: i + 1, text: l.trim(), what });
  });
  return out;
}

/** The directories scanned, repo-relative. */
export function scannedRoots(root = ROOT) {
  const roots = ['apps/basis/src', 'apps/basis/web', 'apps/basis/bin', 'apps/basis-mobile/src', 'apps/pinboard/src'];
  for (const pkg of readdirSync(path.join(root, 'packages')).sort()) {
    if (existsSync(path.join(root, 'packages', pkg, 'src'))) roots.push(`packages/${pkg}/src`);
  }
  return roots;
}

function* sourceFiles(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* sourceFiles(p);
    else if (SOURCE_FILE.test(name) && !TEST_FILE.test(name)) yield p;
  }
}

/**
 * Every finding over the tree: sites no entry allows, and entries whose count does not match.
 * @returns {{sites: Array<{file: string, line: number, text: string, what: string}>, stale: Array<object>, files: number}}
 */
export function scan(root = ROOT) {
  const sites = [];
  const seen = new Map(ALLOWED.map((a) => [a, 0]));
  let files = 0;
  for (const rel of scannedRoots(root)) {
    for (const f of sourceFiles(path.join(root, rel))) {
      files += 1;
      const file = path.relative(root, f).split(path.sep).join('/');
      for (const s of defaultCircleSites(readFileSync(f, 'utf8'))) {
        const entry = ALLOWED.find((a) => a.file === file && s.text.includes(a.text));
        if (entry) seen.set(entry, seen.get(entry) + 1);
        else sites.push({ file, ...s });
      }
    }
  }
  const stale = ALLOWED.filter((a) => seen.get(a) !== a.count).map((a) => ({ ...a, found: seen.get(a) }));
  return { sites, stale, files };
}

function main() {
  const { sites, stale, files } = scan();
  const out = [];
  for (const s of sites) {
    out.push(`  ${s.file}:${s.line}: ${s.text}`);
    out.push(s.what === 'cc-default'
      ? "    Fix: 'cc-default' was the tasks engine's own circle on a person's node; name the circle the act is in, or refuse with `circle-required`."
      : "    Fix: 'household' as a circle id was the bucket that belonged to no circle; name the circle (a bot's is its minted `house-<hex>`), the own scope, or refuse with `circle-required`.");
  }
  for (const a of stale) out.push(`  scripts/lint-no-default-circle.mjs: ALLOWED ${a.file} "${a.text}" expects ${a.count}, found ${a.found}.\n    Fix: set its count, or remove the entry when the site is gone.`);
  if (out.length) {
    console.error(out.join('\n'));
    console.error(`✖ lint-no-default-circle: ${sites.length} site(s) name a default circle, ${stale.length} allow-list entr${stale.length === 1 ? 'y' : 'ies'} stale`);
    process.exit(1);
  }
  console.log(`lint-no-default-circle: ${files} files — no 'household' circle id and no 'cc-default' outside the ${ALLOWED.length} allowed sites`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
