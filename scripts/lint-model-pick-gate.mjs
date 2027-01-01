#!/usr/bin/env node
/**
 * lint-model-pick-gate — a model's pick is judged AT THE WAIST, and no code can route around that judgement unseen.
 * A call a model made runs only when its line offered that op (`modelCallRefusal`, apps/basis/src/v2/modelPickFence.js,
 * asked by the outer `callSkill` and the door-op waist). This keeps the way there single:
 *   1. ONE READER of provider tool calls: outside the provider package (`packages/llm-client/src/`) only
 *      `modelPickFence.js` reads a result's `toolCalls` / `toolCall` / `tool_calls` or calls `parseLooseToolCalls`;
 *      `packages/chat-agent`'s `ChatAgent` is the one declared other reader (a generic package that runs only its own
 *      handlers, never a Basis waist; rule 4 keeps it out of Basis).
 *   2. Only the interpreter (`interpretCommand.js`) calls that reader (`modelCalls`).
 *   3. EVERY DOOR IS DECLARED: a file that composes a model door (imports one of `MODEL_DOOR_PARTS`) is listed in
 *      `MODEL_PICK_DOORS`, and every listed file exists. `modelPickGate.test.js` drives each listed door.
 *   4. No Basis source constructs a `ChatAgent` (a model door outside the gate).
 *   5. Both waists ask the check (`modelCallRefusal(` in realAgent.js and assistantOps.js), and the turn engine hands a
 *      model's pick on through `modelCtx` (never a bare `'model'` door without the offered set).
 * The limit: repo code can always be changed; this makes a removal fail CI and show in review.
 *
 *   node scripts/lint-model-pick-gate.mjs
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const FENCE = 'apps/basis/src/v2/modelPickFence.js';
const INTERPRETER = 'apps/basis/src/v2/interpretCommand.js';
const ENGINE = 'apps/basis/src/v2/circleDispatch.js';
const WAISTS = ['apps/basis/src/core/agent/realAgent.js', 'apps/basis/src/v2/assistantOps.js'];
/** The readers of provider tool calls allowed besides the fence, each with its reason. */
const READERS = [
  { re: /^packages\/llm-client\/src\//, why: 'the provider package: it makes the calls, and its client counts them' },
  { re: /^packages\/chat-agent\/src\/ChatAgent\.js$/, why: 'a generic package door: it runs only its own handlers, never a Basis waist' },
];
const TEST = [/(^|\/)(test|tests|e2e|test-browser|__tests__)\//, /\.(test|spec)\.[cm]?[jt]sx?$/];
const READS_CALLS = /\.toolCalls?\b|\btool_calls\b|\bparseLooseToolCalls\b/;

/** The code of a file without its comments (block comments, and line comments not inside a URL or a string start). */
export function codeOnly(text) {
  return String(text)
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Does this code import `name` (a named import, over one or several lines)? */
export function importsName(code, name) {
  return new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(code);
}

/**
 * The problems, as messages naming file:line and what to do.
 * @param {Array<{file: string, text: string}>} files   the tracked sources (tests are skipped here)
 * @param {{doors: Array<{file: string}>, parts: string[]}} declared   `MODEL_PICK_DOORS` and `MODEL_DOOR_PARTS`
 */
export function modelPickGateProblems(files, { doors, parts }) {
  const out = [];
  const listed = new Set(doors.map((d) => d.file));
  const byFile = new Map(files.map((f) => [f.file, f.text]));
  for (const { file, text } of files) {
    if (TEST.some((re) => re.test(file))) continue;
    const code = codeOnly(text);
    const lines = code.split('\n');
    // 1. one reader of provider tool calls
    if (file !== FENCE && !READERS.some((r) => r.re.test(file))) {
      lines.forEach((l, i) => {
        if (READS_CALLS.test(l)) out.push(`${file}:${i + 1}: reads a provider's tool calls (${l.trim().slice(0, 100)}). Only modelPickFence.js reads them (modelCalls), and only the interpreter calls it: take the model's picks from interpretToCommand through the turn engine, so the waist can judge them.`);
      });
    }
    // 2. only the interpreter calls the reader
    if (file !== FENCE && file !== INTERPRETER) {
      lines.forEach((l, i) => {
        if (/\bmodelCalls\s*\(/.test(l)) out.push(`${file}:${i + 1}: calls modelCalls. Only interpretCommand.js turns provider output into picks (it stamps what the line was offered).`);
      });
    }
    // 3. every model door declared
    const part = parts.find((p) => importsName(code, p));
    if (part && !listed.has(file)) out.push(`${file}: composes a model door (imports ${part}) but is not in MODEL_PICK_DOORS (${FENCE}). Add it there with its role, and a case for its door in apps/basis/test/v2/modelPickGate.test.js.`);
    // 4. no ChatAgent in Basis
    if (/^apps\/basis(-mobile)?\//.test(file) && importsName(code, 'ChatAgent')) out.push(`${file}: imports ChatAgent, a model door outside the gate. Compose the assistant engine (assistantEngine.js) instead.`);
  }
  for (const d of doors) if (!byFile.has(d.file)) out.push(`${FENCE}: MODEL_PICK_DOORS lists ${d.file}, which does not exist. Remove or correct the entry.`);
  // 5. the waists ask, the engine carries the set
  for (const w of WAISTS) {
    const t = byFile.get(w);
    if (t !== undefined && !/\bmodelCallRefusal\s*\(/.test(codeOnly(t))) out.push(`${w}: no longer asks modelCallRefusal. This waist must refuse a model's call its line did not offer (deny by default).`);
  }
  const engine = byFile.get(ENGINE);
  if (engine !== undefined) {
    const code = codeOnly(engine);
    if (!/\bmodelCtx\s*\(/.test(code)) out.push(`${ENGINE}: hands no model pick on through modelCtx. The offered set must ride with every pick to the waist.`);
    if (/['"]model['"]\s*\)/.test(code) || /door:\s*['"]model['"]/.test(code)) out.push(`${ENGINE}: names the model door by hand. Use modelCtx(ctx, cmd), which carries the set the line was offered.`);
  }
  return out;
}

async function main() {
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n')
    .filter((f) => /^(apps|packages)\/.*\.(m|c)?[jt]sx?$/.test(f) && !f.includes('/node_modules/'));
  const files = [];
  for (const file of tracked) {
    try { files.push({ file, text: readFileSync(path.join(ROOT, file), 'utf8') }); } catch { /* deleted in the tree */ }
  }
  const { MODEL_PICK_DOORS, MODEL_DOOR_PARTS } = await import(pathToFileURL(path.join(ROOT, FENCE)).href);
  const problems = modelPickGateProblems(files, { doors: MODEL_PICK_DOORS, parts: MODEL_DOOR_PARTS });
  if (problems.length) {
    console.error('✗ lint-model-pick-gate — a way around the gate on a model\'s pick:');
    for (const p of problems) console.error(`   ${p}`);
    process.exit(1);
  }
  console.log(`model-pick-gate: one reader of provider tool calls, ${MODEL_PICK_DOORS.length} declared door files, both waists ask the check`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
