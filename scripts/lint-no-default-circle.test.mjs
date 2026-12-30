/**
 * Self-tests for lint-no-default-circle: red on 'household' as a circle id and on any 'cc-default' literal, green on
 * the other words that share the spelling (the app origin, a circle kind, a visibility) and on comments. The tree walk
 * is checked against the real repo so it cannot go blind silently.
 */
import { describe, it, expect } from 'vitest';
import { defaultCircleSites, withoutComments, scannedRoots, scan, ALLOWED } from './lint-no-default-circle.mjs';

const lines = (src) => defaultCircleSites(src).map((s) => s.line);

describe('lint-no-default-circle', () => {
  it("'household' as a circle id is red: compared, keyed, defaulted, assigned, or handed to a store call", () => {
    const src = [
      "if (circleId === 'household') return;",
      "callSkill('lists', 'addItem', { circleId: 'household' });",
      "const groupId = opts.groupId ?? 'household';",
      "const HOME_CIRCLE_ID = 'household';",
      "stores.getStore('household');",
      "await ensureCircleSync('household');",
      "if ('household' === scope) return;",
    ].join('\n');
    expect(lines(src)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("any 'cc-default' literal is red, the pinboard group included", () => {
    expect(lines("const c = 'cc-default';\nconst g = `cc-default-circle`;")).toEqual([1, 2]);
  });

  it("'household' as the app origin, a circle kind, a visibility or a layer is green", () => {
    const src = [
      "await callSkill('household', 'addItem', { circleId });",
      "if (appOrigin === 'household') {}",
      "const k = circle.kind ?? 'household';",
      "const item = { visibility: 'household', app: 'household' };",
      "quickCreateCircle({ kind = 'household' } = {}) {}",
      "if (layer === 'household') {}",
    ].join('\n');
    expect(lines(src)).toEqual([]);
  });

  it('a comment is prose: the history may be told', () => {
    const src = "// the old circleId === 'household' bucket\n/* 'cc-default' was the tasks circle */\nconst x = 1; // getStore('household')";
    expect(lines(src)).toEqual([]);
    expect(withoutComments(src).split('\n')).toHaveLength(3);
  });

  it('a string that holds comment marks stays a string', () => {
    expect(lines("const u = 'http://x'; if (circleId === 'household') {}")).toEqual([1]);
  });

  it('the walk reads basis, the phone, pinboard and the packages, and the real tree is clean', () => {
    const roots = scannedRoots();
    expect(roots).toEqual(expect.arrayContaining(['apps/basis/src', 'apps/basis/bin', 'apps/basis-mobile/src', 'apps/pinboard/src', 'packages/core/src']));
    const { sites, stale, files } = scan();
    expect(files).toBeGreaterThan(500);
    expect(sites).toEqual([]);
    expect(stale).toEqual([]);
    expect(ALLOWED.every((a) => a.why && a.count > 0)).toBe(true);
  });
});
