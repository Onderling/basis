#!/usr/bin/env node
/**
 * lint-ui-parts — screens are painted from the shared parts (src/v2/uiParts.js): one window per shell, and web's
 * buttons from the one family. Counts what a screen paints of its own, with today's count as a baseline that only
 * goes down (`scripts/ui-parts.baseline.json`).
 *
 * The all-tabs pass (2026-12-24) found the look unfinished because the parts were not shared: about 25 one-off
 * `Modal`s on the phone and no shared window on web, and buttons each screen styled anew. Counted here:
 *   - window   a phone `<Modal` outside the part (PartWindow.js); a web layer of its own: a JS overlay
 *              (`inset: '0'`, or `inset:0` in a cssText) outside web/v2/uiParts.js, or a circle.css rule with `position: fixed` and `inset: 0`
 *              other than `.cc-window` (and the layers in NOT_WINDOWS, each with why).
 *   - button   a web `createElement('button')` whose class (set in the lines after it) is none of the family's
 *              (`cc-btn`, `cc-wizard-btn`) or the parts' (`cc-row`, `cc-header__*`, `cc-window__close`).
 * The phone's buttons are counted by lint-mobile-buttons (hand-styled Pressables), not again here.
 * Red when a file holds more of a kind than its baseline; `--update` writes the current counts and refuses a larger one.
 *
 *   node scripts/lint-ui-parts.mjs            # check
 *   node scripts/lint-ui-parts.mjs --update   # shrink the baseline to the current counts
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = 'scripts/ui-parts.baseline.json';
const PHONE = /^apps\/basis-mobile\/src\/.*\.js$/;
const WEB_JS = /^apps\/basis\/(?:web|src\/web)\/.*\.js$/;
const CSS = 'apps/basis/web/v2/circle.css';
const PARTS = new Set(['apps/basis-mobile/src/screens/v2/PartWindow.js', 'apps/basis/web/v2/uiParts.js']);
/** How far after the create a button's class may be set. */
const CLASS_WINDOW = 25;
const FAMILY = /\b(?:cc-btn|cc-wizard-btn|cc-row|cc-header__[\w-]+|cc-window__close)\b/;

const strip = (line) => line.replace(/\/\/.*$/, '');
const isComment = (line) => /^\s*(\*|\/\*)/.test(line);

/** The phone's one-off windows in one source: the lines of each `<Modal`. */
export function phoneWindows(src) {
  const out = [];
  String(src).split('\n').forEach((l, i) => { if (!isComment(l) && /<Modal\b/.test(strip(l))) out.push(i + 1); });
  return out;
}

/** Web's own overlay layers in one JS source: the lines of each `inset: '0'`, `inset = '0'` or a cssText `inset:0`. */
export function webWindows(src) {
  const out = [];
  String(src).split('\n').forEach((l, i) => { if (!isComment(l) && /\binset\s*[:=]\s*['"]?0(?:px)?\b/.test(strip(l))) out.push(i + 1); });
  return out;
}

/** Fixed layers over the whole page that are not windows, each with why: nothing in them is read or pressed. */
const NOT_WINDOWS = new Map([
  ['.start-line', 'the start: the logo over the page until the first screen is there (web/v2/startScreen.js); no content, no close, clicks pass through'],
]);

/** circle.css's overlay rules other than the part: the selector of each rule with `position: fixed` and `inset: 0`. */
export function cssWindows(css) {
  const out = [];
  for (const m of String(css).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const sel = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (/position:\s*fixed/.test(m[2]) && /inset:\s*0\b/.test(m[2]) && sel !== '.cc-window' && !NOT_WINDOWS.has(sel)) out.push(sel);
  }
  return out;
}

/** Web buttons outside the family in one JS source: the lines of each create whose class is not the family's. */
export function webButtons(src) {
  const lines = String(src).split('\n');
  const out = [];
  lines.forEach((l, i) => {
    const m = strip(l).match(/(?:const|let|var)\s+(\w+)\s*=\s*\w+\.createElement\(['"]button['"]\)/);
    if (!m) return;
    const v = m[1];
    const after = lines.slice(i, i + CLASS_WINDOW).join('\n');
    const set = new RegExp(`\\b${v}\\.(?:className\\s*=\\s*([^;\\n]+)|classList\\.add\\(([^)]*)\\))`, 'g');
    let ok = false;
    for (const s of after.matchAll(set)) if (FAMILY.test(s[1] ?? s[2] ?? '')) ok = true;
    if (!ok) out.push(i + 1);
  });
  return out;
}

/** The counts per file and kind: { "<file>": { window?: n, button?: n } }. */
export function countAll(files, read) {
  const counts = {};
  const add = (f, kind, n) => { if (n > 0) (counts[f] ??= {})[kind] = n; };
  for (const f of files) {
    if (PARTS.has(f)) continue;
    if (PHONE.test(f)) add(f, 'window', phoneWindows(read(f)).length);
    else if (WEB_JS.test(f)) {
      const src = read(f);
      add(f, 'window', webWindows(src).length);
      add(f, 'button', webButtons(src).length);
    } else if (f === CSS) add(f, 'window', cssWindows(read(f)).length);
  }
  return counts;
}

/** What grew past the baseline, and what fell below it (for the baseline to follow). */
export function compare(now, base) {
  const grew = []; const fell = [];
  for (const f of new Set([...Object.keys(now), ...Object.keys(base)])) {
    for (const k of ['window', 'button']) {
      const n = now[f]?.[k] ?? 0; const b = base[f]?.[k] ?? 0;
      if (n > b) grew.push({ file: f, kind: k, now: n, base: b });
      else if (n < b) fell.push({ file: f, kind: k, now: n, base: b });
    }
  }
  return { grew, fell };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execSync('git ls-files apps/basis-mobile/src apps/basis/web apps/basis/src/web', { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const now = countAll(files, (f) => readFileSync(path.join(ROOT, f), 'utf8'));
  const base = existsSync(path.join(ROOT, BASELINE)) ? JSON.parse(readFileSync(path.join(ROOT, BASELINE), 'utf8')) : {};
  const { grew, fell } = compare(now, base);
  const total = (c, k) => Object.values(c).reduce((s, x) => s + (x[k] ?? 0), 0);
  if (process.argv.includes('--update')) {
    // the first write sets today's count; after that, only down
    if (grew.length && existsSync(path.join(ROOT, BASELINE))) {
      console.error(`lint-ui-parts: refused, the baseline only shrinks:\n${grew.map((g) => `  • ${g.file}: ${g.kind} ${g.base} → ${g.now}`).join('\n')}`);
      process.exit(1);
    }
    const sorted = Object.fromEntries(Object.keys(now).sort().map((f) => [f, now[f]]));
    writeFileSync(path.join(ROOT, BASELINE), `${JSON.stringify(sorted, null, 2)}\n`);
    console.log(`lint-ui-parts: baseline written, ${total(now, 'window')} windows · ${total(now, 'button')} buttons of their own`);
    process.exit(0);
  }
  if (grew.length || fell.length) {
    for (const g of grew) {
      console.error(`  • ${g.file}: ${g.now} ${g.kind}${g.now === 1 ? '' : 's'} of its own, the baseline allows ${g.base}.`);
      console.error(g.kind === 'window'
        ? '    Fix: open it in the shared window (web: web/v2/uiParts.js openWindow/paintWindow; phone: PartWindow).'
        : '    Fix: give it the family\'s class (`cc-btn cc-btn--<kind>`), or paint it as the part it is (openRow, paintHeader).');
    }
    for (const f of fell) console.error(`  • ${f.file}: ${f.kind} ${f.base} → ${f.now}, better.\n    Fix: node scripts/lint-ui-parts.mjs --update (the baseline follows it down).`);
    process.exit(1);
  }
  console.log(`✓ lint-ui-parts: ${total(now, 'window')} windows · ${total(now, 'button')} web buttons of their own, baselined (only down)`);
}
