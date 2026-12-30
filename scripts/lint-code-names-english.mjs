#!/usr/bin/env node
/**
 * CODE NAMES ARE ENGLISH: no new file name or exported name with a Dutch product word in it (Frits, 2026-11-18, on
 * `vandaag`: "why is it called 'vandaag' in the code instead of 'today'?"). What a person reads is Dutch or English
 * through `t()`; what a developer reads is English.
 *
 * Read: the file names under `apps/`, `packages/` and `scripts/`, and the names those files export (a function, a
 * const, a class, an `export { a as b }`). A name is split into its words (`vandaagPlus` is vandaag and plus), so a word
 * inside another word is not a hit. Not read: locale files and their keys, words in a text, names that are not exported.
 *
 * Today's hits are a BASELINE (`code-names-english.baseline.json`): they may only shrink. A file is renamed when it is
 * touched anyway (`--write` rewrites the baseline to today's hits; review it as a list that got SHORTER).
 *
 * Found first: lint-codenames (planning codes in comments and docs) and the naming convention (no "canopy"). Neither
 * reads the language of a name.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Dutch words the product uses, and the English name for each. Left out on purpose: a Dutch word that is an English
 *  or a technical one too (`map`, `maker`, `taken`, `stem`, `lid`, `dag`: a graph). */
export const DUTCH_WORDS = Object.freeze({
  vandaag: 'today', morgen: 'tomorrow', gisteren: 'yesterday', mij: 'me', mijn: 'my', jij: 'you', jouw: 'your',
  kring: 'circle', kringen: 'circles', buurt: 'neighbourhood', leden: 'members', huishouden: 'household',
  lijst: 'list', lijstje: 'list', taak: 'task', klus: 'chore', klussen: 'chores', boodschappen: 'groceries',
  gesprek: 'conversation', gesprekken: 'conversations', bericht: 'message', berichten: 'messages', contacten: 'contacts',
  verbinding: 'connection', sleutel: 'key', toestel: 'device', toestellen: 'devices', herstel: 'restore',
  uitnodiging: 'invite', voorstel: 'proposal', afspraak: 'appointment', notitie: 'note', weetje: 'fact',
  prikbord: 'noticeboard', vraag: 'ask', aanbod: 'offer', instellingen: 'settings', naam: 'name', twee: 'two', drie: 'three',
});

/** A name's words, lower-cased: `vandaagPlus.relay` → vandaag, plus, relay. */
export function wordsOf(name) {
  return String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z]+/).filter(Boolean).map((w) => w.toLowerCase());
}

/** The Dutch words in a name. */
export function dutchIn(name) {
  return [...new Set(wordsOf(name))].filter((w) => Object.hasOwn(DUTCH_WORDS, w));
}

/** The names a source text exports. */
export function exportedNames(text) {
  const names = new Set();
  for (const m of String(text).matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of String(text).matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].replace(/\/\/.*$/gm, '').split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop().trim();
      if (n) names.add(n);
    }
  }
  return [...names];
}

/**
 * Every Dutch name: `path` for a file's own name, `path#name` for a name it exports.
 * @param {string[]} files
 * @param {(file: string) => string} read
 * @returns {string[]} sorted
 */
export function dutchNames(files, read) {
  const hits = [];
  for (const f of files) {
    if (dutchIn(path.posix.basename(f)).length) hits.push(f);
    if (!f.endsWith('.css')) for (const n of exportedNames(read(f))) if (dutchIn(n).length) hits.push(`${f}#${n}`);
  }
  return hits.sort();
}

const BASELINE_FILE = 'scripts/code-names-english.baseline.json';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** What the guard says when it is red: each name, and the English word to use. */
export function redMessage(added, gone) {
  const out = [];
  if (added.length) {
    out.push(`✖ lint-code-names-english: ${added.length} new name(s) with a Dutch word:`);
    for (const h of added) {
      const name = h.includes('#') ? h.slice(h.indexOf('#') + 1) : path.posix.basename(h);
      out.push(`  ${h}   (${dutchIn(name).map((w) => `${w} → ${DUTCH_WORDS[w]}`).join(', ')})`);
    }
    out.push('  Give it an English name. The word a person sees stays in the locale file.');
  }
  if (gone.length) {
    out.push(`✖ lint-code-names-english: ${gone.length} baseline entr${gone.length === 1 ? 'y is' : 'ies are'} gone (renamed: good). Run: node scripts/lint-code-names-english.mjs --write`);
    for (const h of gone) out.push(`  ${h}`);
  }
  return out.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', 'apps', 'packages', 'scripts'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n').filter((f) => /\.(m?js|cjs|jsx|ts|tsx|css)$/.test(f) && !/(^|\/)(node_modules|dist)\//.test(f));
  // a file deleted but not committed yet is still listed
  const now = dutchNames(files, (f) => { try { return readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } });
  if (process.argv.includes('--write')) {
    writeFileSync(path.join(ROOT, BASELINE_FILE), `${JSON.stringify(now, null, 2)}\n`);
    console.log(`✓ lint-code-names-english: baseline written (${now.length} entries).`);
    process.exit(0);
  }
  let baseline = [];
  try { baseline = JSON.parse(readFileSync(path.join(ROOT, BASELINE_FILE), 'utf8')); } catch { baseline = []; }
  const added = now.filter((h) => !baseline.includes(h));
  const gone = baseline.filter((h) => !now.includes(h));
  if (added.length || gone.length) {
    console.error(redMessage(added, gone));
    process.exit(1);
  }
  console.log(`✓ lint-code-names-english: ${files.length} files, no new Dutch name (${baseline.length} in the baseline, to shrink).`);
}
