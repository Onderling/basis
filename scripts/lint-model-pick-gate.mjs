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
 *   6. EVERY LISTED DOOR HANDS THE TURN'S CONTEXT ON: in a `door` or `composer` file each `runDispatch(` has a
 *      real context argument (a third one that is not `{}`, `undefined` or `null`), no engine hook takes the command
 *      and drops the turn (`dispatch: (cmd) =>`, `async (cmd) =>`, `(cmd, _ctx) =>`, `dispatch(cmd) {`), and a circle
 *      bot's door routes through the shared `createReadyDispatch` (the form, the confirm and the clarify keep the door).
 *      RULE 6 IS A TRIPWIRE, NOT THE GATE: the model label is still opt-in. A call that reaches the waist with no door
 *      is not known to be a model's and is not judged; rule 6 catches the common ways a door drops the label, not
 *      every way (a hook given by name, `dispatch: handle`, or a context built by hand is not read).
 *   7. The engine's files export only their pinned names (`ENGINE_EXPORTS`), no file imports another name from them,
 *      no file re-exports a part under another name (`export { createAssistantEngine as makeBot }`), and nothing but the
 *      fence's own module takes the fence whole (`import * as`): a new name for a way in would escape rule 3.
 * Scanned: every tracked source under apps/, packages/, scripts/, deploy/ and examples/ (tests skipped).
 *
 * What a regex cannot catch, said plainly: code that parses a call out of the reply's TEXT by itself
 * (`JSON.parse(result.replyText)`) and calls an op from it; a name built at run time (`ns['create' + 'PlusDoor']`,
 * `result[k]` with `k = 'toolCall'`); a helper the provider package exports under a name of its own that hands a
 * call out. The waist still refuses such a call when it carries the model door; a call made with no door at all is not
 * known to be a model's. Review is the check there. The limit overall: repo code can always be changed; this makes a
 * removal fail CI and show in review.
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
/** The names the engine's files export. A new export is added here on purpose (and is a part when it composes a door). */
const ENGINE_EXPORTS = {
  'apps/basis/src/v2/assistantEngine.js': ['ASSISTANT_MEMORY_TURNS', 'ASSISTANT_TEMPERATURE', 'createAssistantEngine', 'assistantReplyText', 'interpretSystemFor', 'replyInHint', 'interpretHintsFor', 'loadAssistantItems'],
  'apps/basis/src/v2/circleDispatch.js': ['createCircleDispatch', 'claimsResult', 'addressesBot', 'stripBotTag'],
  'apps/basis/src/v2/interpretCommand.js': ['MAX_CALLS_PER_TURN', 'CONTEXT_MAX_CHARS', 'TURN_MARKER', 'DEFAULT_INTERPRET_SYSTEM', 'buildToolDescriptors', 'interpretToCommand', 'personsWords', 'looksLikeConfirmation', 'localNow'],
  'apps/basis/src/v2/circleTurn.js': ['createCircleTurn'],
};
// the singular call destructured from a value, over one line or several (`const {\n toolCall,\n} = result`)
const DESTRUCTURES_CALL = /\{[^{}]*\btoolCall\b[^{}]*\}\s*=(?!\s*[{=>])/g;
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
    const text = code.slice(m.index + m[0].length, i);
    out.push({ line: code.slice(0, m.index).split('\n').length, count: any ? args + 1 : 0, text, args: splitArgs(text) });
  }
  return out;
}

/** A call's argument text split at its top-level commas (strings and brackets kept whole), each trimmed. */
function splitArgs(text) {
  const out = []; let depth = 0; let quote = null; let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(from, i).trim()); from = i + 1; }
  }
  const last = text.slice(from).trim();
  if (last || out.length) out.push(last);
  return out.filter((a, i, all) => a !== '' || i < all.length - 1);
}

/** The names a file exports (declarations, `export { a, b as c }` as the outside sees them, `export *` as '*'). */
export function exportedNames(code) {
  const names = [];
  for (const m of code.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class)\s+([\w$]+)/g)) names.push(m[1]);
  for (const m of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',').map((x) => x.trim()).filter(Boolean)) names.push(part.split(/\s+as\s+/).pop().trim());
  }
  if (/\bexport\s*\*/.test(code)) names.push('*');
  if (/\bexport\s+default\s+(?!(?:async\s+)?(?:function|class)\b)/.test(code)) names.push('default');
  return names;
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
      for (const m of code.matchAll(DESTRUCTURES_CALL)) {
        if (m[0].includes('\n')) out.push(`${file}:${code.slice(0, m.index).split('\n').length}: reads a provider's tool call (destructured over several lines). Only modelPickFence.js reads them (modelCalls).`);
      }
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
      for (const { line, count, text, args } of callArgCounts(code, 'runDispatch')) {
        const bound = count === 2 && /^[^,]*,\s*callFor\s*\(\s*[\w$]+\s*,\s*[\w$.?]+\s*\)\s*$/.test(text);
        const empty = count >= 3 && /^(\{\s*\}|undefined|null|void 0)$/.test(args[2] ?? '');
        if ((count < 3 && !bound) || empty) out.push(`${file}:${line}: runDispatch without the call's context${empty ? ` (${args[2]})` : ''}. Hand the turn's door down (doorOnly(ctx)), so the waist can judge a model's pick.`);
      }
      const HOOK = '(?:dispatch|dispatchCommand|dispatchReady|peek)';
      const ONE_PARAM = '\\(\\s*[\\w$]*\\s*(?:,\\s*_[\\w$]*\\s*)?\\)';   // (cmd), (), (cmd, _ctx)
      const arrowHook = new RegExp(`\\b${HOOK}\\s*:\\s*(?:async\\s+)?(?:${ONE_PARAM}|[\\w$]+)\\s*=>`);
      const methodHook = new RegExp(`(?:^|[{,;]\\s*|\\basync\\s+)${HOOK}\\s*${ONE_PARAM}\\s*\\{`);
      lines.forEach((l, i) => {
        if (arrowHook.test(l) || methodHook.test(l)) out.push(`${file}:${i + 1}: an engine hook that takes the command and drops the turn (${l.trim().slice(0, 80)}). Take (cmd, ctx) and hand the door on.`);
        if (/\bdoorOnly\s*\(\s*(undefined|null)?\s*\)/.test(l)) out.push(`${file}:${i + 1}: doorOnly of nothing: the call goes down with no door. Hand the turn's context.`);
      });
      if (doors.find((d) => d.file === file)?.door === 'circle-bot' && !/\bcreateReadyDispatch\s*\(/.test(code)) out.push(`${file}: a circle bot that does not route through createReadyDispatch (src/v2/readyDispatch.js), which keeps the door through the form, the confirm and the clarify.`);
    }
  }
  // 7. the engine's exports pinned; no part under a new name
  for (const [file, pinned] of Object.entries(ENGINE_EXPORTS)) {
    const t = byFile.get(file);
    if (t === undefined) continue;
    const extra = exportedNames(codeOnly(t)).filter((n) => !pinned.includes(n));
    if (extra.length) out.push(`${file}: exports ${extra.join(', ')}, not in the pinned list (ENGINE_EXPORTS, ${SELF}). A new export of the engine is added there on purpose; one that composes a door is also a part (MODEL_DOOR_PARTS).`);
  }
  const engineModule = (spec) => Object.keys(ENGINE_EXPORTS).find((f) => new RegExp(`/${path.posix.basename(f, '.js')}(\\.js)?$`).test(spec));
  for (const { file, text } of files) {
    if (TEST.some((re) => re.test(file)) || DECLARES.has(file)) continue;
    const code = codeOnly(text);
    // a name taken from an engine file that the engine does not export by its pinned names (a wrapper under a new name)
    for (const m of code.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
      const mod = engineModule(m[2]);
      if (!mod) continue;
      const unknown = m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0].trim()).filter((n) => n && !ENGINE_EXPORTS[mod].includes(n));
      if (unknown.length) out.push(`${file}: imports ${unknown.join(', ')} from ${mod}, not one of its pinned exports (ENGINE_EXPORTS). A new way into the engine is a part, named there and in MODEL_DOOR_PARTS.`);
    }
    // the fence taken whole: its mark maker could be reached by a name built at run time
    if (file !== FENCE && /\bimport\s*\*\s*as\s+[\w$]+\s+from\s*['"][^'"]*\/modelPickFence(\.js)?['"]/.test(code)) out.push(`${file}: imports modelPickFence whole (import * as). Import the names it needs; the door op's mark is made only in assistantOps.js.`);
    for (const m of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
      const renamed = parts.find((p) => new RegExp(`(^|[^\\w$])${p}\\s+as\\s+(?!${p}\\b)[\\w$]+`).test(m[1]));
      if (renamed) out.push(`${file}: re-exports ${renamed} under another name. A part keeps its name, so the guard sees every file that composes it.`);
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
