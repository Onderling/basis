import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { findGaps, code, seamGroups, seamOrderProblems, sortSeamsSource, SEAMS, SHELLS, BASELINE } from './shell-seams.mjs';

const files = (map) => (rel) => { if (!(rel in map)) throw new Error(`no ${rel}`); return map[rel]; };
const seams = [
  { id: 'a', pattern: /composeA\(/, why: 'A' },
  { id: 'b', pattern: /composeB\(/, why: 'B' },
];
const shells = [
  { name: 'one', files: ['one.js'] },
  { name: 'two', files: ['two-a.js', 'two-b.js'] },
];

describe('lint-shell-seams — every shell composes every seam', () => {
  it('green when each shell composes every seam, across its file SET', () => {
    const r = findGaps(files({ 'one.js': 'composeA(); composeB();', 'two-a.js': 'composeA();', 'two-b.js': 'composeB();' }), { seams, shells, baseline: [] });
    expect(r.gaps).toEqual([]);
    expect(r.stale).toEqual([]);
  });

  it('a shell that forgot a seam is a gap, named with where the guard looked', () => {
    const r = findGaps(files({ 'one.js': 'composeA();', 'two-a.js': 'composeA(); composeB();', 'two-b.js': '' }), { seams, shells, baseline: [] });
    expect(r.gaps).toEqual([{ shell: 'one', seam: 'b', why: 'B', files: ['one.js'] }]);
  });

  it('a seam mentioned only in a COMMENT does not count — the box explained the pair roster and never composed it', () => {
    const r = findGaps(files({ 'one.js': '// composeB() is wired below\n/* composeB( */\ncomposeA();', 'two-a.js': 'composeA(); composeB();', 'two-b.js': '' }), { seams, shells, baseline: [] });
    expect(r.gaps.map((g) => `${g.shell}:${g.seam}`)).toEqual(['one:b']);
    // Full-line comments and block comments are stripped; a trailing `// …` is not, on purpose — stripping to
    // end-of-line would eat the `//` inside 'wss://…' strings and hide real composition after a URL.
    expect(code('  // composeB(\n/* composeB( */\nx')).not.toMatch(/composeB\(/);
  });

  it('a baselined gap is tolerated and reported; a baseline entry whose seam landed is stale', () => {
    const baseline = [{ shell: 'one', seam: 'b', closes: 'a brief' }];
    const open = findGaps(files({ 'one.js': 'composeA();', 'two-a.js': 'composeA(); composeB();', 'two-b.js': '' }), { seams, shells, baseline });
    expect(open.gaps).toEqual([]);
    expect(open.known).toEqual(baseline);
    const closed = findGaps(files({ 'one.js': 'composeA(); composeB();', 'two-a.js': 'composeA(); composeB();', 'two-b.js': '' }), { seams, shells, baseline });
    expect(closed.stale).toEqual(baseline);
  });

  it('a seam scoped to some shells is not asked of the others — and the scoping is written beside the seam', () => {
    const scoped = [{ id: 'view', pattern: /paint\(/, shells: ['one'], why: 'a view' }];
    const r = findGaps(files({ 'one.js': 'paint();', 'two-a.js': '', 'two-b.js': '' }), { seams: scoped, shells, baseline: [] });
    expect(r.gaps).toEqual([]);
    const missing = findGaps(files({ 'one.js': '', 'two-a.js': '', 'two-b.js': '' }), { seams: scoped, shells, baseline: [] });
    expect(missing.gaps.map((g) => g.shell)).toEqual(['one']);
  });

  it('a missing file is a gap for every seam, never a green by absence', () => {
    const r = findGaps(files({ 'one.js': 'composeA(); composeB();', 'two-a.js': 'composeA();' }), { seams, shells, baseline: [] });
    expect(r.gaps.map((g) => `${g.shell}:${g.seam}`)).toEqual(['two:b']);
  });

  it('an OPT-IN composition (the node harness) is held only to the seams that name it', () => {
    const optSeams = [
      { id: 'paint', pattern: /paint\(/, why: 'P' },
      { id: 'follow', pattern: /follow\(/, shells: ['one', 'h'], why: 'F' },
    ];
    const optShells = [{ name: 'one', files: ['one.js'] }, { name: 'h', files: ['h.js'], optIn: true }];
    const read = files({ 'one.js': 'paint(); follow();', 'h.js': '' });
    expect(findGaps(read, { seams: optSeams, shells: optShells, baseline: [] }).gaps.map((g) => `${g.shell}:${g.seam}`)).toEqual(['h:follow']);
    const held = files({ 'one.js': 'paint(); follow();', 'h.js': 'follow();' });
    expect(findGaps(held, { seams: optSeams, shells: optShells, baseline: [] }).gaps).toEqual([]);
  });

  it('the declared shells and seams are non-empty and every baseline entry names a real shell + seam', () => {
    expect(SHELLS.map((s) => s.name)).toEqual(['web', 'mobile', 'box', 'harness']);
    expect(SEAMS.length).toBeGreaterThan(5);
    for (const b of BASELINE) {
      expect(SHELLS.map((s) => s.name)).toContain(b.shell);
      expect(SEAMS.map((s) => s.id)).toContain(b.seam);
      expect(b.closes).toMatch(/plans\//);
    }
  });
});

describe('lint-shell-seams — SEAMS stays in id order, so two new seams touch different lines (L2093)', () => {
  const src = (...body) => ['head', 'export const SEAMS = Object.freeze([', ...body, ']);', 'tail'].join('\n');
  const e = (id) => `  { id: '${id}', pattern: /x/, why: 'w' },`;

  it('green on groups ordered by first id with entries in id order inside each', () => {
    expect(seamOrderProblems(src('  // A', e('a-1'), e('a-2'), '  // B one', '  // B two', e('b')), [])).toEqual([]);
  });

  it('red when a group comes before an earlier id, or entries inside a group are out of order', () => {
    expect(seamOrderProblems(src('  // B', e('b'), '  // A', e('a')), [])).toEqual(["the group of 'a' comes after the group of 'b'"]);
    expect(seamOrderProblems(src('  // A', e('a-2'), e('a-1')), [])).toEqual(["inside a group, 'a-1' comes after 'a-2'"]);
  });

  it('red on a line it cannot read (a multi-line entry, a blank) rather than guessing where it belongs', () => {
    expect(seamOrderProblems(src('  // A', e('a'), '', '  {', "    id: 'b',"), [])).toHaveLength(3);
  });

  it('BASELINE is held to (seam, shell) order', () => {
    expect(seamOrderProblems(src(e('a')), [{ seam: 'b', shell: 'web' }, { seam: 'a', shell: 'web' }])).toHaveLength(1);
    expect(seamOrderProblems(src(e('a')), [{ seam: 'a', shell: 'mobile' }, { seam: 'a', shell: 'web' }])).toEqual([]);
  });

  it('--fix is a pure reorder: same lines, each comment block above its own entries, and in order afterwards', () => {
    const before = src('  // C', e('c-2'), e('c-1'), '  // A', e('a'), '  // B', e('b'));
    const after = sortSeamsSource(before);
    expect(after.split('\n').sort()).toEqual(before.split('\n').sort());
    expect(after).toBe(src('  // A', e('a'), '  // B', e('b'), '  // C', e('c-1'), e('c-2')));
    expect(seamOrderProblems(after, [])).toEqual([]);
    expect(sortSeamsSource(after)).toBe(after);
  });

  it('the real list is in order and every declared seam is one read entry', () => {
    const real = readFileSync(new URL('./shell-seams.mjs', import.meta.url), 'utf8');
    expect(seamOrderProblems(real)).toEqual([]);
    expect(seamGroups(real).groups.flatMap((g) => g.entries.map((x) => x.id)).sort()).toEqual(SEAMS.map((s) => s.id).sort());
  });
});
