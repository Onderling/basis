#!/usr/bin/env node
/**
 * lint-log-no-content — no log call is handed an opened message.
 *
 * A console line stands in the device's system log, where other tools on that device and every copied log can read it.
 * The peer router once logged each received message whole: texts, names and signed statements. A log line says the KIND
 * of a thing (its subtype, a code, a count), never the thing.
 *
 * Red: a call on `console`, or on something called log or logger, with one of the CARRIERS below (a payload, an
 * envelope, a statement, a message's parts or text…) as a whole argument, spread, inside an object or array literal, in
 * a template, or through JSON.stringify or String. A field that names a kind (`payload.subtype`) is fine. A carrier
 * under another name is not seen. A text that is the app's own says so on its line: `// log-content-ok: <why>`. This catches the habit, it does not prove a log clean.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const CARRIERS = new Set([
  'payload', 'rawPayload', 'envelope', 'rawEnvelope', 'env', 'statement', 'parts', 'plaintext', 'decrypted', 'opened',
  'message', 'bubble', 'body', 'text', 'dataArgs',
]);
const METHODS = new Set(['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir']);
/** An error's own `message` or `body` says what went wrong, not what somebody wrote. */
const ERRORS = /^(e|err|error|ex|cause|reason|lastErr)$/;

const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'ThisExpression' ? 'this' : null);
const isMember = (n) => n?.type === 'MemberExpression' || n?.type === 'OptionalMemberExpression';
const isCall = (n) => n?.type === 'CallExpression' || n?.type === 'OptionalCallExpression';

function isLogCall(n) {
  if (!isCall(n) || !isMember(n.callee) || !METHODS.has(n.callee.property?.name)) return false;
  const o = n.callee.object;
  const who = nameOf(o) ?? (isMember(o) ? o.property?.name : null);
  return /^(console|_?log|_?logger)$/.test(String(who ?? ''));
}

/** The carrier an argument hands over whole, or null. */
function carried(n) {
  if (!n) return null;
  if (n.type === 'Identifier') return CARRIERS.has(n.name) ? n.name : null;
  if (isMember(n)) {
    const p = n.computed ? null : n.property?.name;
    if (!CARRIERS.has(p)) return null;
    let o = n.object;
    while (isMember(o)) o = o.object;
    return ERRORS.test(nameOf(o) ?? '') ? null : p;
  }
  const any = (list) => { for (const x of list) { const c = carried(x); if (c) return c; } return null; };
  if (n.type === 'SpreadElement') return carried(n.argument);
  if (n.type === 'ObjectExpression') return any(n.properties.map((p) => (p.type === 'SpreadElement' ? p : p.value)));
  if (n.type === 'ArrayExpression') return any(n.elements);
  if (n.type === 'TemplateLiteral') return any(n.expressions);
  if (n.type === 'LogicalExpression' || n.type === 'BinaryExpression') return /^([!=]==?|[<>]=?|in|instanceof)$/.test(n.operator) ? null : any([n.left, n.right]);
  if (n.type === 'ConditionalExpression') return any([n.consequent, n.alternate]);
  if (isCall(n)) {
    if (nameOf(n.callee) === 'String' || (isMember(n.callee) && nameOf(n.callee.object) === 'JSON')) return any(n.arguments);
    if (isMember(n.callee) && /^(slice|substring|trim|toString)$/.test(n.callee.property?.name ?? '')) return carried(n.callee.object);
  }
  return null;
}

/** Every log call of one source that hands over a carrier: `[{ line, what }]`. */
export function contentInLogs(src) {
  const lines = String(src).split('\n');
  const excused = (n) => lines.slice(n.loc.start.line - 1, n.loc.end.line).some((l) => /\/\/ log-content-ok: \S/.test(l));
  const ast = parse(String(src), { sourceType: 'unambiguous', errorRecovery: true, plugins: ['jsx', 'importAttributes'] });
  const found = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (isLogCall(n) && !excused(n)) for (const a of n.arguments) { const what = carried(a); if (what) found.push({ line: n.loc.start.line, what }); }
    for (const [k, v] of Object.entries(n)) if (k !== 'loc' && k !== 'errors' && !/omments$/.test(k) && v && typeof v === 'object') walk(v);
  };
  walk(ast.program);
  return found;
}

export function redMessage(hits) {
  return [
    `\n✖ lint-log-no-content: ${hits.length} log call(s) are handed an opened message:`,
    ...hits.map((h) => `  ${h.file}:${h.line}  ${h.what}`),
    '  A log line is readable outside the app. Log the kind (subtype, code, count), not the thing.',
  ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', 'apps', 'packages'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n')
    .filter((f) => /\.(js|jsx|mjs|cjs)$/.test(f) && !/(^|\/)(test|tests|__tests__|test-browser|e2e|e2e-journeys|sdk-journeys|dist|build|node_modules|scripts|examples?)\//.test(f) && !/\.(test|spec|config)\./.test(f));
  const hits = files.flatMap((file) => contentInLogs(readFileSync(path.join(ROOT, file), 'utf8')).map((h) => ({ file, ...h })));
  if (hits.length) { console.error(redMessage(hits)); process.exit(1); }
  console.log(`lint-log-no-content: no log call is handed an opened message (${files.length} files).`);
}
