import { describe, it, expect } from 'vitest';
import { findings, scanned, bridgeNamesIn, MCP_BRIDGE_MOUNTS } from './lint-mcp-bridge-mounts.mjs';

const yes = () => true;

describe('lint-mcp-bridge-mounts', () => {
  it('is red for a shell file that mounts the bridge undeclared', () => {
    const files = [{ file: 'apps/companion-node/src/mcp.js', text: "import { createStdioMcpServer } from '@onderling/mcp-bridge';" }];
    expect(findings(files, [], yes)).toEqual(['undeclared mount: apps/companion-node/src/mcp.js:1: @onderling/mcp-bridge (list it in MCP_BRIDGE_MOUNTS with a reason)']);
  });
  it('catches a bare name and a path import', () => {
    expect(bridgeNamesIn('deploy/x.mjs', 'const r = await handleMcpToolCall(agent, call);')).toEqual(['deploy/x.mjs:1: handleMcpToolCall']);
    expect(bridgeNamesIn('scripts/y.mjs', "import m from '../packages/mcp-bridge/src/index.js';")).toHaveLength(1);
    expect(bridgeNamesIn('apps/z.js', 'const createMcpServerLike = 1;')).toEqual([]);
  });
  it('is green for a declared mount with a reason, red without one, red when stale', () => {
    const files = [{ file: 'apps/a/mcp.js', text: 'createMcpServer({ agent, manifest, transport });' }];
    expect(findings(files, [{ file: 'apps/a/mcp.js', reason: 'the feedback bot, own agent, cut manifest' }], yes)).toEqual([]);
    expect(findings(files, [{ file: 'apps/a/mcp.js', reason: ' ' }], yes)).toEqual(['declared mount without a reason: apps/a/mcp.js']);
    expect(findings([], [{ file: 'apps/a/mcp.js', reason: 'r' }], yes)).toEqual(['declared mount no longer names the bridge: apps/a/mcp.js (drop the entry)']);
    expect(findings([], [{ file: 'apps/gone.js', reason: 'r' }], () => false)).toEqual(['declared mount does not exist: apps/gone.js']);
  });
  it('scans shells and other packages, not tests, the bridge itself or this guard', () => {
    expect(scanned('apps/basis/src/x.js')).toBe(true);
    expect(scanned('packages/companion/src/x.js')).toBe(true);
    expect(scanned('examples/demo/run.mjs')).toBe(true);
    expect(scanned('packages/mcp-bridge/src/createMcpServer.js')).toBe(false);
    expect(scanned('apps/basis/test/mcp.test.js')).toBe(false);
    expect(scanned('scripts/lint-mcp-bridge-mounts.mjs')).toBe(false);
    expect(scanned('scripts/unreached-exports-baseline.json')).toBe(false);
  });
  it('declares nothing today: no shell mounts the bridge', () => {
    expect(MCP_BRIDGE_MOUNTS).toEqual([]);
  });
});
