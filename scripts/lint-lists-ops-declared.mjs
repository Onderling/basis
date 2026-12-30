#!/usr/bin/env node
/**
 * lint-lists-ops-declared — every lists op is declared in the lists manifest.
 *
 * The lists ops open the circle an op writes into before it writes (`makeListsOps` `openForWrite`), and which circle an
 * op writes into is read from the op's declaration in `apps/lists/manifest.js` (`circleWriteTarget`). An op that is
 * handled but not declared is never opened for: its write lands in a store whose sync may not run, and stays on the
 * device with nothing saying so. The waist also refuses an undeclared op (`unknown-op`), so such a handler is dead or,
 * worse, reached some other way. So every handler `makeListsOps` returns has a declaration, and every declaration a
 * handler (a declared op with none answers `not-mounted` on every shell).
 *
 *   node scripts/lint-lists-ops-declared.mjs
 */
import { execSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = execSync('git rev-parse --show-toplevel', { encoding: 'utf8' }).trim();
const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

/** Keys `makeListsOps` returns that are not ops: a screen's handle on the service (a read, no write path). */
const NOT_OPS = new Set(['_service']);

const { makeListsOps } = await load('apps/basis/src/v2/listsOps.js');
const { listsManifest } = await load('apps/lists/manifest.js');

const handled = Object.keys(makeListsOps({ storeFor: () => null, t: (k) => k, activeCircle: () => null })).filter((k) => !NOT_OPS.has(k));
const declared = (listsManifest.operations ?? []).map((o) => o?.id).filter(Boolean);
const undeclared = handled.filter((id) => !declared.includes(id));
const unhandled = declared.filter((id) => !handled.includes(id));

if (undeclared.length || unhandled.length) {
  if (undeclared.length) console.error(`✗ lint-lists-ops-declared: handled in listsOps.js but not declared in apps/lists/manifest.js (never opened before a write): ${undeclared.join(', ')}`);
  if (unhandled.length) console.error(`✗ lint-lists-ops-declared: declared in apps/lists/manifest.js but no handler in listsOps.js: ${unhandled.join(', ')}`);
  process.exit(1);
}
console.log(`✓ lint-lists-ops-declared: ${handled.length} lists ops, each declared and handled`);
