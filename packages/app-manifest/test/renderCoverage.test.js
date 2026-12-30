import { describe, it, expect } from 'vitest';
import { renderCoverage, coverageGaps, formatCoverageMarkdown, opsWithoutControl, controlOf, opReads } from '../src/index.js';

const manifest = {
  appId: 'demo',
  operations: [
    { id: 'addThing', verb: 'add', surfaces: {
        chat: { hint: 'add' },
        slash: { command: '/add', match: { verbs: ['add', 'voeg'], body: 'text-only' } },
        ui: { control: 'button', label: 'Add' } } },
    { id: 'listThings', verb: 'list', surfaces: { chat: { hint: 'list' }, slash: { command: '/list' } } },
    { id: 'pokeThing', verb: 'poke', surfaces: { ui: { control: 'button', label: 'Poke' } } },
    { id: 'newThing', verb: 'add', surfaces: {} },     // creative verb → web/mobile even w/o surfaces.ui
    { id: 'ghost', verb: 'noop', surfaces: {} },        // no surface at all
  ],
};

describe('renderCoverage', () => {
  const cov = renderCoverage(manifest);
  const byId = Object.fromEntries(cov.rows.map((r) => [r.op, r]));

  it('detects each surface from the op declarations', () => {
    expect(byId.addThing).toMatchObject({ chat: true, slash: true, gate: true, screen: true, inline: true });
    expect(byId.addThing.gateVerbs).toEqual(['add', 'voeg']);
    expect(byId.listThings).toMatchObject({ chat: true, slash: true, gate: false, screen: false, inline: false });
    expect(byId.pokeThing).toMatchObject({ chat: false, slash: false, gate: false, screen: true, inline: true });
  });

  it('a creative verb (add/register) surfaces on web/mobile even without surfaces.ui', () => {
    expect(byId.newThing.screen).toBe(true);
    expect(byId.newThing.inline).toBe(false);
  });

  it('an op with no surfaces is all-false', () => {
    expect(byId.ghost).toMatchObject({ chat: false, slash: false, gate: false, screen: false, inline: false });
  });

  // a `surfaces.page` op (side-panel / modal / screen) is a
  // web/mobile surface (projects to NavModel.pages[]), but NOT an inline
  // button.  Before this slice the coverage matrix was blind to it.
  it('an op with surfaces.page (no surfaces.ui) counts as web/mobile, not inline', () => {
    const cov = renderCoverage({
      appId: 'pagey',
      operations: [
        { id: 'settings', verb: 'list', surfaces: { slash: { command: '/settings' }, page: { kind: 'side-panel', title: 'Settings' } } },
      ],
    });
    const row = cov.rows.find((r) => r.op === 'settings');
    expect(row).toMatchObject({ chat: false, slash: true, screen: true, inline: false });
  });

  it('totals count present cells', () => {
    expect(cov.totals.ops).toBe(5);
    expect(cov.totals.chat).toBe(2);
    expect(cov.totals.gate).toBe(1);
    expect(cov.totals.screen).toBe(3);   // addThing(ui) + pokeThing(ui) + newThing(creative)
    expect(cov.totals.inline).toBe(2);
  });

  it('coverageGaps lists the ops missing a surface', () => {
    expect(coverageGaps(cov, 'gate').map((g) => g.op)).toEqual(['listThings', 'pokeThing', 'newThing', 'ghost']);
  });

  it('several manifests merge, each row tagged with its app', () => {
    const cov2 = renderCoverage([manifest, { appId: 'other', operations: [{ id: 'x', verb: 'list', surfaces: { chat: {} } }] }]);
    expect(cov2.rows.at(-1)).toMatchObject({ app: 'other', op: 'x', chat: true });
  });

  it('formatCoverageMarkdown renders a table with header + totals row', () => {
    const md = formatCoverageMarkdown(cov);
    expect(md).toContain('| app | op | verb | reads | chat | slash | gate | attach | web/mobile | inline | control | gate verbs |');
    expect(md).toContain('`addThing`');
    expect(md).toContain('**totals**');
  });
});

describe('the ops without a control', () => {
  const m = {
    appId: 'demo',
    domainVerbs: { peek: 'read', nudge: 'write' },
    operations: [
      { id: 'listThings', verb: 'list', surfaces: { slash: { command: '/list' } } },                       // an atom that reads
      { id: 'peekThing', verb: 'peek', surfaces: { slash: { command: '/peek' } } },                        // a domain verb classified read
      { id: 'nudgeThing', verb: 'nudge', writes: { scope: 'device', what: 'control' }, surfaces: { slash: { command: '/nudge' } } },
      { id: 'listButWrites', verb: 'list', writes: { scope: 'device', what: 'control' }, surfaces: { slash: { command: '/lw' } } },
      { id: 'unclassified', verb: 'wobble', surfaces: { slash: { command: '/wobble' } } },                 // nobody said it reads
      { id: 'handBuilt', verb: 'remove', control: { handBuilt: 'a screen of its own' }, surfaces: { slash: { command: '/hb' } } },
      { id: 'onPurpose', verb: 'remove', control: { none: 'an operator command' }, surfaces: { slash: { command: '/op' } } },
      { id: 'emptyDeclaration', verb: 'remove', control: { handBuilt: '  ' }, surfaces: { slash: { command: '/e' } } },
      { id: 'generated', verb: 'remove', surfaces: { slash: { command: '/g' }, ui: { control: 'button', label: 'G' } } },
      { id: 'noCommand', verb: 'remove', surfaces: {} },                                                   // nothing to be locked out of
    ],
  };
  const cov = renderCoverage(m);
  const byId = Object.fromEntries(cov.rows.map((r) => [r.op, r]));

  it('a read is what the manifest declares: no `writes`, and a verb the atoms or `domainVerbs` call a read', () => {
    expect(byId.listThings.reads).toBe(true);
    expect(byId.peekThing.reads).toBe(true);
    expect(byId.nudgeThing.reads).toBe(false);
    expect(byId.listButWrites.reads, 'a declared write wins over a reading verb').toBe(false);
    expect(byId.unclassified.reads, 'an unclassified verb is never a silent read').toBe(false);
    expect(opReads(m, { verb: 'list', appends: { lane: 'x' } }), 'an op that appends to a lane writes').toBe(false);
  });

  it('a control is generated, declared hand-built, declared absent with a reason, or unknown', () => {
    expect(byId.generated.control).toBe('generated');
    expect(byId.handBuilt.control).toBe('hand-built');
    expect(byId.onPurpose.control).toBe('none-declared');
    expect(byId.emptyDeclaration.control, 'an empty declaration declares nothing').toBeNull();
    expect(byId.nudgeThing.control).toBeNull();
    expect(controlOf({ control: { handBuilt: 'x' } }, true), 'a generated control is said first').toBe('generated');
  });

  it('lists a writing op with a slash command and no control anyone declared; never a read', () => {
    expect(opsWithoutControl(cov).map((g) => g.op)).toEqual(['nudgeThing', 'listButWrites', 'unclassified', 'emptyDeclaration']);
    expect(cov.totals).toMatchObject({ reads: 2, handBuilt: 1 });
    const md = formatCoverageMarkdown(cov);
    expect(md).toContain('| reads |');
    expect(md).toMatch(/`handBuilt` \| remove \| · \|.*\| hand-built \|/);
  });
});
