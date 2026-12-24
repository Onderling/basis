import { describe, it, expect } from 'vitest';
import { lastUpdated, architectureDateProblems, changedOnDay } from './lint-architecture-date.mjs';

const doc = (d, body = 'body') => `# Architecture\n\n> **Last updated: ${d}** — note\n\n${body}\n`;

describe('lint-architecture-date', () => {
  it('reads the date, and refuses a line that is missing or not a real date', () => {
    expect(lastUpdated(doc('2026-11-12'))).toBe('2026-11-12');
    expect(lastUpdated('# Architecture\n')).toBeNull();
    expect(lastUpdated(doc('2026-02-30'))).toBeNull();
  });
  it('is quiet when the file is unchanged, or changed with a later date', () => {
    expect(architectureDateProblems(doc('2026-11-12'), doc('2026-11-12'), '2026-11-12')).toEqual([]);
    expect(architectureDateProblems(doc('2026-11-12', 'new'), doc('2026-11-05', 'old'), '2026-11-12')).toEqual([]);
  });
  it('is quiet for a second change on the day the base is dated', () => {
    expect(architectureDateProblems(doc('2026-11-12', 'new'), doc('2026-11-12', 'old'), '2026-11-12')).toEqual([]);
  });
  it('is quiet for a change still in the merge queue after midnight: dated the day it was made, the base dated the same', () => {
    // written and committed on the 23rd, dated the 23rd; the base moved to the 23rd meanwhile; the queue runs on the 24th
    expect(architectureDateProblems(doc('2026-12-23', 'new'), doc('2026-12-23', 'old'), '2026-12-24', { changedOn: '2026-12-23' })).toEqual([]);
  });
  it('is red for a change dated before the day it was made, even when the base carries the same old date', () => {
    expect(architectureDateProblems(doc('2026-12-01', 'new'), doc('2026-12-01', 'old'), '2026-12-24', { changedOn: '2026-12-23' }).join('\n')).toMatch(/did not move/);
  });
  it('is red for a date older than the base\'s, whenever the change was made', () => {
    expect(architectureDateProblems(doc('2026-12-20', 'new'), doc('2026-12-22', 'old'), '2026-12-24', { changedOn: '2026-12-20' }).join('\n')).toMatch(/older than/);
  });
  it('the day a change was made: the last commit that touched the file, or today while the edit is not committed', () => {
    expect(changedOnDay({ uncommitted: true, lastCommitEpoch: 1766448000, today: '2026-12-24' })).toBe('2026-12-24');
    expect(changedOnDay({ uncommitted: false, lastCommitEpoch: Date.UTC(2026, 11, 23, 22, 30) / 1000, today: '2026-12-24' })).toBe('2026-12-23');
    expect(changedOnDay({ uncommitted: false, lastCommitEpoch: null, today: '2026-12-24' })).toBe('2026-12-24');
  });
  it('is red when the file changed and the date did not move', () => {
    expect(architectureDateProblems(doc('2026-11-05', 'new'), doc('2026-11-05', 'old'), '2026-11-12').join('\n')).toMatch(/did not move/);
  });
  it('is red without the line, and for a date in the future', () => {
    expect(architectureDateProblems('# Architecture\n', null, '2026-11-12').join('\n')).toMatch(/no valid/);
    expect(architectureDateProblems(doc('2026-12-01'), null, '2026-11-12').join('\n')).toMatch(/future/);
  });
  it('skips the "moved" check when there is no base to compare with', () => {
    expect(architectureDateProblems(doc('2026-11-05', 'new'), null, '2026-11-12')).toEqual([]);
  });
  it('every red message names the file:line and says what to do instead', () => {
    const cases = [
      architectureDateProblems('# Architecture\n', null, '2026-11-12'),
      architectureDateProblems(doc('2026-12-01'), null, '2026-11-12'),
      architectureDateProblems(doc('2026-11-05', 'new'), doc('2026-11-05', 'old'), '2026-11-12'),
    ];
    for (const ps of cases) {
      expect(ps.length).toBe(1);
      expect(ps[0]).toMatch(/docs\/architecture\.md:\d+/);
      expect(ps[0]).toMatch(/Fix: /);
    }
    expect(cases[1][0]).toMatch(/docs\/architecture\.md:3\b/);
  });
});
