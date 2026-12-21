import { describe, it, expect } from 'vitest';
import { renderAttachments } from '../src/renderAttachments.js';
import { validateManifest } from '../src/validate.js';

// ONE OP, SEVERAL ACTS A PERSON WOULD NAME APART: the noticeboard's post is an ask, an offer or a loan (its `intent`).
// The "+" offered none of them (ledger L1665): an op gave at most one entry, and the shared form shows an enum as a bare
// text box. A preset is one entry with its own label and the args it fixes; the form asks only its fields.
const manifest = {
  app: 'pinboard',
  operations: [{
    id: 'postRequest', verb: 'add',
    params: [{ name: 'text', kind: 'string', required: true }, { name: 'intent', kind: 'enum', of: ['ask', 'offer', 'lend'] }],
    surfaces: { attach: {
      group: 'create',
      fields: [{ name: 'text', kind: 'text', labelKey: 'k.text' }],
      presets: [
        { label: 'k.ask', args: { intent: 'ask' } },
        { label: 'k.offer', args: { intent: 'offer' } },
      ],
    } },
  }],
};

describe('an attach declaration with presets', () => {
  it('gives one entry per preset, each with its label and the args it fixes', () => {
    const menu = renderAttachments(manifest).attachMenu;
    expect(menu.map((e) => [e.label, e.opId, e.args])).toEqual([
      ['k.ask', 'postRequest', { intent: 'ask' }],
      ['k.offer', 'postRequest', { intent: 'offer' }],
    ]);
  });
  it('each keeps the declaration\'s fields and group', () => {
    for (const e of renderAttachments(manifest).attachMenu) {
      expect(e.fields).toEqual([{ name: 'text', kind: 'text', labelKey: 'k.text' }]);
      expect(e.group).toBe('create');
    }
  });
  it('an entry without presets is as before (no args)', () => {
    const plain = { app: 'x', operations: [{ id: 'a', verb: 'add', surfaces: { attach: { label: 'k.a' } } }] };
    expect(renderAttachments(plain).attachMenu[0]).not.toHaveProperty('args');
  });
});

describe('the validator reads presets', () => {
  const withPresets = (presets) => ({ ...manifest, operations: [{ ...manifest.operations[0], surfaces: { attach: { ...manifest.operations[0].surfaces.attach, presets } } }] });
  const codes = (m) => (validateManifest(m).errors ?? []).map((e) => e.code);
  it('a preset that fixes a param the op does not declare is refused (the args would go nowhere)', () => {
    expect(codes(withPresets([{ label: 'k.x', args: { mood: 'happy' } }]))).toContain('bad-attach-preset');
  });
  it('a preset needs a label key and an args object', () => {
    expect(codes(withPresets([{ args: { intent: 'ask' } }]))).toContain('bad-attach-preset');
    expect(codes(withPresets([{ label: 'k.x', args: 'ask' }]))).toContain('bad-attach-preset');
  });
  it('the declaration above passes', () => {
    expect(codes(manifest)).not.toContain('bad-attach-preset');
  });
});

describe('an op\'s role', () => {
  it('only admin is a role an op may declare', () => {
    const base = (role) => ({ app: 'x', version: '1', operations: [{ id: 'doIt', verb: 'add', params: [], role, surfaces: { ui: { control: 'button' } } }] });
    const errs = (m) => (validateManifest(m)?.errors ?? []).filter((e) => e.code === 'bad-op-role');
    expect(errs(base('admin'))).toEqual([]);
    expect(errs(base('owner')).length).toBeGreaterThan(0);
  });
});
