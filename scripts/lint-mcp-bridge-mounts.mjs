#!/usr/bin/env node
/**
 * lint-mcp-bridge-mounts — every place that mounts the MCP bridge is declared, with a reason.
 *
 * `@onderling/mcp-bridge` lets an outside MCP client (Claude Desktop, any LLM tool) call an app's ops. No shell mounts
 * it today (2027-01-01). The model-pick gate (`modelCallRefusal`, apps/basis/src/v2/modelPickFence.js) does NOT judge such a
 * call: `isModelCall` counts as a model's only a call that carries the model door (`door: 'model'` or an `offered` set), and
 * `handleMcpToolCall` sends none. So a mount is a new way for a model to reach ops, and it must be chosen on purpose.
 *
 * The rule: a tracked source under apps/, packages/ (the bridge's own package excepted), deploy/, scripts/ or
 * examples/ that imports `@onderling/mcp-bridge` or names one of `MOUNT_NAMES` is listed in `MCP_BRIDGE_MOUNTS` below
 * with a non-empty `reason`; every listed file exists and still names the bridge. Tests are not scanned.
 *
 * THE CONDITIONS FOR DECLARING A MOUNT (what the reviewer of the PR that adds an entry checks; the bridge's README says
 * the same). Read from the bridge on 2027-01-01:
 *   1. THE AGENT IS THE CLIENT'S AUTHORITY. Whatever `agent` the mount passes, the client acts with its tokens
 *      (handleMcpToolCall.js:66 via dispatchRemoteOp, :78 `agent.invoke(target, …)`). Never the person's own agent
 *      with `target` its own address: that is the self tier (PolicyEngine `#selfIds`), every private skill included.
 *      Give the client its own agent that holds only grants for the ops the person allowed (grantRemoteCapability),
 *      revocable by the person.
 *   2. THE MANIFEST IS THE OFFERED SET. `tools/list` projects EVERY op of the manifest passed (manifestToMcpTools.js:38),
 *      with no chat-surface filter and no never-op filter. Pass a manifest cut to the ops the person allowed, with
 *      `offerableToModel` applied (no `NEVER_MODEL_PICKS`: a model never answers a held request or pairs a screen).
 *   3. ALWAYS A MANIFEST, ENFORCED IN CODE: createMcpServer, createMcpSession and createStdioMcpServer throw without
 *      one, and handleMcpToolCall refuses every call as an unknown tool when none is passed (deny by default).
 *   4. INTO A BASIS WAIST ONLY WITH THE MODEL DOOR. If a mount routes calls into a Basis `callSkill`, it stamps
 *      `door: 'model'` and the offered set (`modelCtx`), or the waist reads the call as a person's tap.
 *   5. WHO MAY CONNECT. There is no handshake yet: whoever holds the transport is the client
 *      (createMcpServer.js:4-13). A mount names how the client is authenticated before it is declared.
 *   6. EGRESS. Results go back to the client whole (mcpShapes.js `mcpResult`); the egress gate goes on this path in
 *      the same slice (README, "Before it goes live").
 *
 * What a regex cannot catch: a name built at run time, or a re-export of the bridge under another name from a file
 * this guard does not scan. Review is the check there.
 *
 *   node scripts/lint-mcp-bridge-mounts.mjs
 */
import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SELF = 'scripts/lint-mcp-bridge-mounts.mjs';

/** The bridge's ways in: building a server or session over a transport, or handing it one tool call. */
export const MOUNT_NAMES = Object.freeze(['createMcpServer', 'createStdioMcpServer', 'createMcpSession', 'handleMcpToolCall']);

/**
 * EVERY FILE THAT MOUNTS THE MCP BRIDGE, as `{file, reason}`. Empty: nothing mounts it. An entry is added in the PR
 * that adds the mount, with the six conditions in this file's header answered in its body.
 */
export const MCP_BRIDGE_MOUNTS = Object.freeze([]);

const NAMES = new RegExp(`\\b(${MOUNT_NAMES.join('|')})\\b`);
const SPECIFIER = /['"`](@onderling\/mcp-bridge(?:\/[^'"`]*)?|[^'"`]*packages\/mcp-bridge\/[^'"`]*)['"`]/;
const SCANNED = /^(apps|packages|deploy|scripts|examples)\//;
const IS_TEST = /(^|\/)(test|tests|test-browser|__tests__)\/|\.test\.|\.spec\./;
const SOURCE = /\.(m?js|cjs|jsx|ts|tsx)$/;

/** Does this file take part in the scan? */
export function scanned(file) {
  return SCANNED.test(file) && SOURCE.test(file) && !IS_TEST.test(file)
    && !file.startsWith('packages/mcp-bridge/') && file !== SELF && !file.includes('/node_modules/');
}

/** The lines of a file that name the bridge, as `<file>:<line>: <what>`. */
export function bridgeNamesIn(file, text) {
  const out = [];
  text.split('\n').forEach((line, i) => {
    const m = line.match(SPECIFIER) ?? line.match(NAMES);
    if (m) out.push(`${file}:${i + 1}: ${m[1]}`);
  });
  return out;
}

/**
 * The findings for a set of files against a declared list.
 * @param {Array<{file: string, text: string}>} files   the scanned files (already filtered by `scanned`)
 * @param {ReadonlyArray<{file: string, reason?: string}>} declared
 * @param {(file: string) => boolean} exists
 * @returns {string[]}
 */
export function findings(files, declared, exists) {
  const out = [];
  const byFile = new Map(declared.map((d) => [d?.file, d]));
  const naming = new Set();
  for (const { file, text } of files) {
    const hits = bridgeNamesIn(file, text);
    if (!hits.length) continue;
    naming.add(file);
    if (!byFile.has(file)) out.push(`undeclared mount: ${hits[0]} (list it in MCP_BRIDGE_MOUNTS with a reason)`);
  }
  for (const d of declared) {
    if (!d || typeof d.file !== 'string' || !d.file) { out.push('a declared mount without a file'); continue; }
    if (typeof d.reason !== 'string' || !d.reason.trim()) out.push(`declared mount without a reason: ${d.file}`);
    if (!exists(d.file)) out.push(`declared mount does not exist: ${d.file}`);
    else if (!naming.has(d.file)) out.push(`declared mount no longer names the bridge: ${d.file} (drop the entry)`);
  }
  return out;
}

const run = () => {
  const files = execSync('git ls-files -- apps packages deploy scripts examples', { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean).filter(scanned)
    .map((file) => { try { return { file, text: readFileSync(path.join(ROOT, file), 'utf8') }; } catch { return null; } })
    .filter(Boolean);
  const out = findings(files, MCP_BRIDGE_MOUNTS, (f) => existsSync(path.join(ROOT, f)));
  if (out.length) {
    console.error(`\n✗ lint-mcp-bridge-mounts — ${out.length} finding(s):\n`);
    for (const f of out) console.error(`  ${f}`);
    console.error(`\nA mount of the MCP bridge lets an outside model call ops; declare it in ${SELF} after the six conditions in its header hold.`);
    process.exit(1);
  }
  console.log(`✓ lint-mcp-bridge-mounts: ${MCP_BRIDGE_MOUNTS.length} declared mount(s), no undeclared one (${files.length} files scanned).`);
};
if (import.meta.url === `file://${process.argv[1]}`) run();
