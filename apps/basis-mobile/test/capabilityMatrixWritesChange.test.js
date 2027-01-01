// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The phone's per-act matrix in Circle settings writes only the field the admin changed, over the template's own
 * entry, through the shared `capabilityTemplatePatch` (as the web does). Writing the resolved row instead turned the
 * default freedom into an explicit 'required' on any toggle, which ends a member's held opt-out of that act.
 * `src/screens/**` cannot be rendered under vitest, so the write is pinned as source text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { capabilityTemplatePatch, effectiveCapabilityKeys } from '@onderling/app-manifest';

const src = readFileSync(fileURLToPath(new URL('../src/screens/v2/CircleSettingsScreen.js', import.meta.url)), 'utf8');

describe('the admin matrix in Circle settings', () => {
  it('writes every change through the shared patch, never a resolved row', () => {
    const writes = src.split('\n').filter((l) => /capabilities: \{ \[row\.key\]/.test(l));
    expect(writes, 'a hand-built capability entry').toEqual([]);
    expect(src).toMatch(/capabilityTemplatePatch\(working\.capabilities, row\.key, change\)/);
    expect(src.match(/\bwrite\(\{ (enabled|freedom|consequence):/g)?.length ?? 0).toBe(3);   // enabled, freedom, consequence
  });

  it('the shared patch keeps a held opt-out at the default in force across a toggle', () => {
    const sources = [{ manifest: { app: 'demo', itemTypes: ['task'], nouns: { task: { atoms: ['add'] } }, operations: [{ id: 'addTask', verb: 'add', appliesTo: { type: 'task' } }] } }];
    const off = capabilityTemplatePatch({}, 'demo add task', { enabled: false }).capabilities;
    const on = capabilityTemplatePatch(off, 'demo add task', { enabled: true }).capabilities;
    expect(on).toEqual({ 'demo add task': { enabled: true } });
    expect(effectiveCapabilityKeys(sources, { template: on, optOuts: ['demo add task'] }).has('demo add task')).toBe(false);
  });
});
