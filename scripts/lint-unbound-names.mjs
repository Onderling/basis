#!/usr/bin/env node
/**
 * lint-unbound-names — a Node entry point uses no name that nothing defines.
 *
 * The box shell (`apps/basis/bin/device-runner.mjs`) called `shareDisclosureToCircle` without importing it. Nothing
 * failed: the call sat in a callback that runs only when a contact carries a persona, and the pair roster catches the
 * error and logs to a logger the box never passes. A ReferenceError waiting for the first contact with a persona,
 * found by reading (2026-09-28). The web and mobile shells run through a bundler that would have refused it; the
 * Node entry points run as-is, so nothing did.
 *
 * Scope analysis (Babel's): every identifier a file REFERENCES that no import, declaration or parameter BINDS, minus
 * the names Node itself defines. Red on any. Checks every `apps/<app>/bin/*` and `packages/<pkg>/bin/*` entry point.
 *
 * …AND THE AGENT CORE (`apps/basis/src/core/agent/*.js`), which is being taken apart into modules: a body moved out of
 * the agent file keeps reading a name the agent file declared (an import the move left behind, a closure name such as
 * `bounded` or `keyRail`), and a catch around the call swallows the ReferenceError. On 2026-12-17 five restore relay
 * files went red for that and no check said why. The core runs on every shell, so its allowed globals are Node's plus
 * the runtime surface `lint-scope-leaks` lists for the phone (`RUNTIME_GLOBALS`), never the whole browser's.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNTIME_GLOBALS } from './lint-scope-leaks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;

/** Names Node defines without an import (the runtime's globals, and the CommonJS wrapper's). */
const NODE_GLOBALS = new Set([
  ...Object.getOwnPropertyNames(globalThis),
  'require', 'module', 'exports', '__filename', '__dirname',
]);

/** What the agent core may read without binding it: Node's globals and the phone runtime's. */
export const AGENT_CORE_GLOBALS = new Set([...NODE_GLOBALS, ...RUNTIME_GLOBALS]);
export const AGENT_CORE = 'apps/basis/src/core/agent';

/**
 * The names `source` references that nothing binds.
 * @param {string} source  an ES module's text
 * @param {Set<string>} [allowed]  the globals the file's runtime defines
 * @returns {string[]}
 */
export function unboundNames(source, allowed = NODE_GLOBALS) {
  const ast = parse(source, { sourceType: 'module', plugins: ['topLevelAwait'] });
  let globals = [];
  const readBare = new Set();     // read somewhere other than as `typeof <name>`
  const typeofOnly = new Set();   // seen as `typeof <name>`, which never throws on an unbound name
  traverse(ast, {
    Program(p) { globals = Object.keys(p.scope.globals); },
    ReferencedIdentifier(p) {
      const { name } = p.node;
      if (p.scope.hasBinding(name)) return;
      if (p.parentPath.isUnaryExpression({ operator: 'typeof' })) typeofOnly.add(name);
      else readBare.add(name);
    },
  });
  // a name only ever asked `typeof` is a feature test, not a use (`typeof window !== 'undefined'`)
  return globals.filter((g) => !allowed.has(g) && !(typeofOnly.has(g) && !readBare.has(g))).sort();
}

/** Every Node entry point: `apps/<app>/bin/*` and `packages/<pkg>/bin/*` (.mjs / .js). */
export function entryPoints(root = ROOT) {
  const out = [];
  for (const top of ['apps', 'packages']) {
    const base = path.join(root, top);
    if (!existsSync(base)) continue;
    for (const dir of readdirSync(base)) {
      const bin = path.join(base, dir, 'bin');
      if (!existsSync(bin)) continue;
      for (const f of readdirSync(bin)) if (/\.(mjs|js)$/.test(f)) out.push(path.join(top, dir, 'bin', f));
    }
  }
  return out.sort();
}

/** The agent core's modules: `apps/basis/src/core/agent/*.js`. */
export function agentCoreFiles(root = ROOT) {
  const dir = path.join(root, AGENT_CORE);
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => path.join(AGENT_CORE, f)).sort() : [];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const core = new Set(agentCoreFiles());
  const files = [...entryPoints(), ...core];
  const found = [];
  for (const rel of files) {
    let names = [];
    try { names = unboundNames(readFileSync(path.join(ROOT, rel), 'utf8'), core.has(rel) ? AGENT_CORE_GLOBALS : NODE_GLOBALS); }
    catch (err) { found.push({ rel, names: [`(did not parse: ${err.message})`] }); continue; }
    if (names.length) found.push({ rel, names });
  }
  if (found.length) {
    console.error(`\n✖ lint-unbound-names: ${found.length} file(s) use a name nothing defines — a ReferenceError waiting for the line to run:`);
    for (const f of found) {
      let text = ''; try { text = readFileSync(path.join(ROOT, f.rel), 'utf8'); } catch { /* reported as is */ }
      const lines = text.split('\n');
      for (const n of f.names) {
        const i = /^\w+$/.test(n) ? lines.findIndex((l) => !/^\s*(\/\/|\*)/.test(l) && new RegExp(`\\b${n}\\b`).test(l)) : -1;
        console.error(`  ${f.rel}:${i + 1 || 1}: ${n}`);
      }
    }
    console.error('\nFix: import it (or define it). A Node entry point is not bundled, so nothing else will refuse it; in an agent-core\n'
      + 'module, a closure name of the agent file is not in scope: hand it in to the module.\n');
    process.exit(1);
  }
  console.log(`✓ lint-unbound-names: ${files.length - core.size} Node entry points and ${core.size} agent-core modules, every name bound.`);
}
