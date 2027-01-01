#!/usr/bin/env node
/**
 * lint-model-pick-gate — a model's pick is judged AT THE WAIST, and no code can route around that judgement unseen.
 * A call a model made runs only when its line offered that op (`modelCallRefusal`, apps/basis/src/v2/modelPickFence.js,
 * asked by the outer `callSkill` and the door-op waist). This keeps the way there single:
 *   1. ONE READER of provider tool calls: outside the provider package (`packages/llm-client/src/`) only
 *      `modelPickFence.js` names a result's `toolCalls` / `toolCall` / `tool_calls` or `parseLooseToolCalls` at all
 *      (a member read, a destructuring, a bracket read with the name in a string); `packages/chat-agent`'s `ChatAgent`
 *      is the one declared other reader (a generic package that runs only its own handlers, never a Basis waist).
 *   2. Only the interpreter (`interpretCommand.js`) names that reader (`modelCalls`), under any alias; only the door-op
 *      waist (`assistantOps.js`) marks a call as a door op's own (`doorOpOwnCtx`).
 *   3. EVERY DOOR IS DECLARED: a file that names one of `MODEL_DOOR_PARTS` (a named, aliased, namespace or dynamic
 *      import), imports a part's module whole (`import * as`), or imports `ChatAgent` is listed in `MODEL_PICK_DOORS`,
 *      and every listed file exists. `modelPickGate.test.js` drives each listed door.
 *   4. No Basis source constructs a `ChatAgent` (a model door outside the gate).
 *   5. Both waists ask the check (`modelCallRefusal(` in realAgent.js and assistantOps.js), and the turn engine hands a
 *      model's pick on through `modelCtx` (never a bare `'model'` door without the offered set).
 *   6. EVERY LISTED DOOR HANDS THE TURN'S CONTEXT ON: in a `door` or `composer` file each `runDispatch(` has its
 *      context argument (three), no engine hook takes the turn and drops it (`dispatch: (cmd) =>`), and a circle
 *      bot's door routes through the shared `createReadyDispatch` (the form, the confirm and the clarify keep the door).
 * Scanned: every tracked source under apps/, packages/, scripts/, deploy/ and examples/ (tests skipped).
 *
 * What a regex cannot catch, said plainly: code that parses a call out of the reply's TEXT by itself
 * (`JSON.parse(result.replyText)`) and calls an op from it, or that builds a name at run time
 * (`ns['create' + 'PlusDoor']`). The waist still refuses such a call when it carries the model door; a call made
 * with no door at all is not known to be a model's. Review is the check there. The limit overall: repo code can always
 * be changed; this makes a removal fail CI and show in review.
 *
 *   node scripts/lint-model-pick-gate.mjs
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const FENCE = 'apps/basis/src/v2/modelPickFence.js';
const SELF = 'scripts/lint-model-pick-gate.mjs';
// files that name the parts only to declare them (this guard, the shell-seam patterns)
const DECLARES = new Set([SELF, 'scripts/shell-seams.mjs']);
const INTERPRETER = 'apps/basis/src/v2/interpretCommand.js';
const DOOR_OP_WAIST = 'apps/basis/src/v2/assistantOps.js';
const ENGINE = 'apps/basis/src/v2/circleDispatch.js';
const WAISTS = ['apps/basis/src/core/agent/realAgent.js', 'apps/basis/src/v2/assistantOps.js'];
/** The readers of provider tool calls allowed besides the fence, each with its reason. */
const READERS = [
  { re: /^packages\/llm-client\/src\//, why: 'the provider package: it makes the calls, and its client counts them' },
  { re: /^packages\/chat-agent\/src\/ChatAgent\.js$/, why: 'a generic package door: it runs only its own handlers, never a Basis waist' },
];
const TEST = [/(^|\/)(test|tests|e2e|test-browser|__tests__)\//, /\.(test|spec)\.[cm]?[jt]sx?$/];
// a member read (`.toolCall`, `.toolCalls`), the plural anywhere, a bracket read with the name in a string, or the
// singular destructured from a value (`const { toolCall } = result`; a parameter's `= {}` default is not a read)
const READS_CALLS = /\.toolCalls?\b|\btoolCalls\b|\btool_calls\b|\bparseLooseToolCalls\b|\[\s*['"`]toolCalls?['"`]\s*\]|\{[^{}]*\btoolCall\b[^{}]*\}\s*=(?!\s*[{=>])/;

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

/** Does this code name `name` at all (a named or aliased import, a destructured dynamic import, a namespace member)? */
export function namesIdentifier(code, name) {
  return new RegExp(`(^|[^\\w$])${name}(?![\\w$])`).test(code);
}

/** The module paths a part lives in, as an import names them (`./assistantEngine.js`, `../src/v2/circleTurn`). */
function partModules(doors) {
  return doors.map((d) => path.posix.basename(d.file).replace(/\.[cm]?[jt]sx?$/, ''));
}

/** The calls `name(` in this code, each with its top-level argument count (strings and nested brackets skipped). */
export function callArgCounts(code, name) {
  const out = [];
  const re = new RegExp(`(^|[^\\w$.])${name}\\s*\\(`, 'g');
  let m;
  while ((m = re.exec(code))) {
    let i = m.index + m[0].length;
    let depth = 0; let args = 0; let any = false; let quote = null;
    for (; i < code.length; i++) {
      const c = code[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
      if (c === '"' || c === "'" || c === '`') { quote = c; any = true; continue; }
      if (c === '(' || c === '[' || c === '{') { depth++; any = true; continue; }
      if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth--; continue; }
      if (c === ',' && depth === 0) { args++; continue; }
      if (!/\s/.test(c)) any = true;
    }
    out.push({ line: code.slice(0, m.index).split('\n').length, count: any ? args + 1 : 0, text: code.slice(m.index + m[0].length, i) });
  }
  return out;
}

/**
 * The problems, as messages naming file:line and what to do.
 * @param {Array<{file: string, text: string}>} files   the tracked sources (tests are skipped here)
 * @param {{doors: Array<{file: string}>, parts: string[]}} declared   `MODEL_PICK_DOORS` and `MODEL_DOOR_PARTS`
 */
export function modelPickGateProblems(files, { doors, parts }) {
  const out = [];
  const listed = new Set(doors.map((d) => d.file));
  const modules = partModules(doors.filter((d) => d.role === 'engine' || d.role === 'door'));
  const namespaceOfPart = new RegExp(`import\\s*\\*\\s*as\\s+[\\w$]+\\s+from\\s*['"][^'"]*\\/(${modules.join('|')})(\\.[cm]?[jt]sx?)?['"]`);
  const byFile = new Map(files.map((f) => [f.file, f.text]));
  for (const { file, text } of files) {
    if (TEST.some((re) => re.test(file))) continue;
    const code = codeOnly(text);
    const lines = code.split('\n');
    // 1. one reader of provider tool calls
    if (file !== FENCE && !DECLARES.has(file) && !READERS.some((r) => r.re.test(file))) {
      lines.forEach((l, i) => {
        if (READS_CALLS.test(l)) out.push(`${file}:${i + 1}: reads a provider's tool calls (${l.trim().slice(0, 100)}). Only modelPickFence.js reads them (modelCalls), and only the interpreter calls it: take the model's picks from interpretToCommand through the turn engine, so the waist can judge them.`);
      });
    }
    // 2. only the interpreter calls the reader
    if (file !== FENCE && file !== INTERPRETER && !DECLARES.has(file)) {
      lines.forEach((l, i) => {
        if (namesIdentifier(l, 'modelCalls')) out.push(`${file}:${i + 1}: names modelCalls. Only interpretCommand.js turns provider output into picks (it stamps what the line was offered).`);
      });
    }
    if (file !== FENCE && file !== DOOR_OP_WAIST && !DECLARES.has(file)) {
      lines.forEach((l, i) => {
        if (namesIdentifier(l, 'doorOpOwnCtx')) out.push(`${file}:${i + 1}: names doorOpOwnCtx. Only the door-op waist (assistantOps.js) marks a call as a door op's own, after it judged the op itself.`);
      });
    }
    // 3. every model door declared (a part by any name or import form, a part's module whole, a ChatAgent)
    if (file !== FENCE && !DECLARES.has(file) && !listed.has(file)) {
      const part = parts.find((p) => namesIdentifier(code, p));
      if (part) out.push(`${file}: composes a model door (names ${part}) but is not in MODEL_PICK_DOORS (${FENCE}). Add it there with its role, and a case for its door in apps/basis/test/v2/modelPickGate.test.js.`);
      else if (namespaceOfPart.test(code)) out.push(`${file}: imports a model door's module whole (import * as). Import the part by name and list this file in MODEL_PICK_DOORS (${FENCE}).`);
      else if (!/^packages\/chat-agent\//.test(file) && namesIdentifier(code, 'ChatAgent') && /\bimport\b|\brequire\s*\(/.test(code)) out.push(`${file}: uses ChatAgent, a model door whose calls go to its own handlers, not to a waist. List it in MODEL_PICK_DOORS with its role, or compose the assistant engine.`);
    }
    // 4. no ChatAgent in Basis
    if (/^apps\/basis(-mobile)?\//.test(file) && namesIdentifier(code, 'ChatAgent')) out.push(`${file}: names ChatAgent, a model door outside the gate. Compose the assistant engine (assistantEngine.js) instead.`);
    // 6. a listed door hands the turn's context on
    const role = doors.find((d) => d.file === file)?.role;
    if (role === 'door' || role === 'composer') {
      // three arguments, or the box's call bound to the turn's door (`callFor(chat, door)`, telegram/runner.js)
      for (const { line, count, text } of callArgCounts(code, 'runDispatch')) {
        if (count < 3 && !/^[^,]*,\s*callFor\s*\(\s*[\w$]+\s*,\s*[\w$.?]+\s*\)\s*$/.test(text)) out.push(`${file}:${line}: runDispatch without the call's context. Hand the turn's door down (doorOnly(ctx)), so the waist can judge a model's pick.`);
      }
      lines.forEach((l, i) => {
        if (/\b(dispatch|dispatchCommand|dispatchReady|peek)\s*:\s*(\(\s*[\w$]+\s*\)|[\w$]+)\s*=>/.test(l)) out.push(`${file}:${i + 1}: an engine hook that takes the command and drops the turn (${l.trim().slice(0, 80)}). Take (cmd, ctx) and hand the door on.`);
        if (/\bdoorOnly\s*\(\s*(undefined|null)?\s*\)/.test(l)) out.push(`${file}:${i + 1}: doorOnly of nothing: the call goes down with no door. Hand the turn's context.`);
      });
      if (doors.find((d) => d.file === file)?.door === 'circle-bot' && !/\bcreateReadyDispatch\s*\(/.test(code)) out.push(`${file}: a circle bot that does not route through createReadyDispatch (src/v2/readyDispatch.js), which keeps the door through the form, the confirm and the clarify.`);
    }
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
    .filter((f) => /^(apps|packages|scripts|deploy|examples)\/.*\.(m|c)?[jt]sx?$/.test(f) && !f.includes('/node_modules/'));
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
