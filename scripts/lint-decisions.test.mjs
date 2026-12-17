import { describe, it, expect } from 'vitest';
import { entries, citedDecisions, decisionsProblems, limitsProblems, pageHeadings } from './lint-decisions.mjs';

const DEC = ['# Decisions', '', '## 2026-07-31 — A', 'x', '## B (2026-08-19, Frits)', 'y', '## 2026-08-27 — C', 'z'].join('\n');

describe('lint-decisions', () => {
  it('reads each heading\'s date, in either heading form', () => {
    expect(entries(DEC).map((e) => e.date)).toEqual(['2026-07-31', '2026-08-19', '2026-08-27']);
  });
  it('reads the decisions architecture.md cites', () => {
    expect(citedDecisions('ACP (decided 2026-08-27). Also decided on 2026-08-19, and decided 2026-08-27 again.')).toEqual(['2026-08-19', '2026-08-27']);
  });
  it('is quiet when entries are in order and every citation is backed', () => {
    expect(decisionsProblems(DEC, '(decided 2026-08-27)')).toEqual([]);
  });
  it('is red for an entry out of date order', () => {
    const out = DEC.replace('## 2026-08-27 — C', '## 2026-08-01 — C');
    expect(decisionsProblems(out, '').join('\n')).toMatch(/\(2026-08-01\) comes after 2026-08-19/);
  });
  it('is red for a cited decision with no entry, and for an undated heading', () => {
    expect(decisionsProblems(DEC, '(decided 2026-08-26)').join('\n')).toMatch(/cites a decision of 2026-08-26/);
    expect(decisionsProblems(`${DEC}\n## No date here`, '').join('\n')).toMatch(/has no date in its heading/);
  });
  it('every red message names a file:line and says what to do instead', () => {
    const all = [
      ...decisionsProblems(DEC, 'line one\n(decided 2026-08-26)'),
      ...decisionsProblems(`${DEC}\n## No date here`, ''),
    ];
    expect(all.length).toBe(2);
    for (const p of all) { expect(p).toMatch(/\.md:\d+/); expect(p).toMatch(/\n\s*Fix: /); }
    expect(all[0]).toMatch(/docs\/architecture\.md:2/);
  });
});

// A fixture of the public limits page: its start date in a comment, its headings as a person reads them.
const PAGE = ['# The limits of your account', '<!-- limits-line-after: 2026-12-14 -->', '', '## A found paper is your account', 'x', '## A removed device', 'y'].join('\n');
const LATER = (line) => ['# Decisions', '', '## 2026-12-13 — Before the page', 'old, says nothing', '## 2026-12-15 — After the page', 'what was decided', line, '## 2026-12-16 — Also after', 'Limits for a person: unchanged'].join('\n');

describe('lint-decisions: the limits line', () => {
  it('checks nothing while the page does not exist, and says so through checked = 0', () => {
    expect(limitsProblems(LATER(''), null)).toEqual({ after: null, checked: 0, problems: [] });
  });
  it('reads the page headings without their #s', () => {
    expect(pageHeadings(PAGE)).toEqual(['The limits of your account', 'A found paper is your account', 'A removed device']);
  });
  it('is quiet when every entry after the start date says unchanged, or changed with a heading the page has', () => {
    expect(limitsProblems(LATER('Limits for a person: unchanged'), PAGE)).toMatchObject({ after: '2026-12-14', checked: 2, problems: [] });
    expect(limitsProblems(LATER('- Limits for a person: changed, A removed device'), PAGE).problems).toEqual([]);
    expect(limitsProblems(LATER('**Limits for a person:** changed, A found paper is your account'), PAGE).problems).toEqual([]);
  });
  it('leaves entries on or before the start date alone', () => {
    const r = limitsProblems(LATER('Limits for a person: unchanged'), PAGE.replace('2026-12-14', '2026-12-15'));
    expect(r).toMatchObject({ checked: 1, problems: [] });
  });
  it('is red for a missing line, for a heading the page lacks, for a third form, and for a page without a start date', () => {
    expect(limitsProblems(LATER(''), PAGE).problems.join('\n')).toMatch(/:5 \(2026-12-15\) does not say whether it changes the limits/);
    expect(limitsProblems(LATER('Limits for a person: changed, A lost phone'), PAGE).problems.join('\n')).toMatch(/names "A lost phone", and docs\/limits-for-a-person\.md has no heading of that name/);
    expect(limitsProblems(LATER('Limits for a person: maybe'), PAGE).problems.join('\n')).toMatch(/which is neither form/);
    expect(limitsProblems(LATER('Limits for a person: unchanged'), PAGE.replace(/<!--.*-->/, '')).problems.join('\n')).toMatch(/has no start date for the limits line/);
  });
  it('every limits message names a file:line and says what to do instead', () => {
    const all = [
      ...limitsProblems(LATER(''), PAGE).problems,
      ...limitsProblems(LATER('Limits for a person: changed, Nope'), PAGE).problems,
      ...limitsProblems(LATER('x'), '# no date').problems,
    ];
    expect(all.length).toBe(3);
    for (const p of all) { expect(p).toMatch(/\.md:\d+/); expect(p).toMatch(/\n\s*Fix: /); }
  });
});
