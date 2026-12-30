/**
 * lint-pod-acp-default — every deploy file that gives the pod server a default configuration gives it ACP.
 *
 * docs/decisions.md (2026-08-27, Frits): pod access control is ACP and only ACP, with no WAC path. A circle grants a
 * member read by writing an Access Control Resource (`.acr`); on a WAC-served pod that write is stored as a plain file
 * and grants nothing, so members cannot read their own circle, and the owner-only deny on the circle's key folder is an
 * ACP deny too. The decision made ACP "a provisioning choice", yet the compose file, the box's pod role, the pod image
 * and its env example all defaulted to WAC (`@css:config/file.json`) and the runbook recommended it: a pod set up the
 * documented way served the one model the code does not speak.
 *
 * Checked: every file under deploy/ except Markdown (prose is not a default). A line that SETS `CSS_CONFIG`, as
 * `CSS_CONFIG=<v>`, `CSS_CONFIG: <v>`, `ENV CSS_CONFIG=<v>` or `${CSS_CONFIG:-<v>}`, must set it to the ACP config.
 * An empty value is allowed (it falls through to a default that is itself checked); comment lines are skipped.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACP_CONFIG = '@css:config/file-acp.json';

/**
 * The values a text sets CSS_CONFIG to that are not the ACP config.
 * @param {string} text
 * @returns {{line: number, value: string}[]}
 */
export function nonAcpDefaults(text) {
  const out = [];
  text.split('\n').forEach((raw, i) => {
    if (/^\s*#/.test(raw)) return;
    const found = [];
    for (const m of raw.matchAll(/\$\{CSS_CONFIG:-([^}]*)\}/g)) found.push(m[1]);
    const plain = raw.replace(/\$\{CSS_CONFIG[^}]*\}/g, '');
    for (const m of plain.matchAll(/(?:^|[\s{,])CSS_CONFIG\s*[=:]\s*("[^"]*"|'[^']*'|[^\s#]*)/g)) found.push(m[1]);
    for (const v of found) {
      const value = v.trim().replace(/^["']|["']$/g, '');
      if (value && value !== ACP_CONFIG) out.push({ line: i + 1, value });
    }
  });
  return out;
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (!name.endsWith('.md')) yield p;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const bad = [];
  for (const f of files(path.join(ROOT, 'deploy'))) {
    for (const b of nonAcpDefaults(readFileSync(f, 'utf8'))) bad.push(`${path.relative(ROOT, f)}:${b.line}  CSS_CONFIG ${b.value}`);
  }
  if (!bad.length) { console.log(`✓ pod-acp-default: every deploy default for CSS_CONFIG is ${ACP_CONFIG}.`); process.exit(0); }
  console.error(`✖ pod-acp-default: ${bad.length} deploy default(s) give the pod a configuration other than ACP:`);
  for (const b of bad) console.error(`    ${b}`);
  console.error(`  Pod access is ACP only (docs/decisions.md, 2026-08-27): a WAC pod stores a circle's grants as plain files`);
  console.error(`  and grants nothing. Set ${ACP_CONFIG}, or leave the value empty so the checked default applies.`);
  process.exit(1);
}
