/**
 * FITNESS FUNCTION — our pair circle with a contact is a LOOKUP (`findPairCircle`): a pair circle this device holds whose
 * members are the two of us. Its id is minted by its founder's create from the facts of that creation, so nothing sums
 * one from the two persons: a reader that summed it would find nothing, and a door that compared with a sum would refuse
 * the real circle. No two-argument `pairCircleIdFor` exists anywhere, tests included (the roster's own
 * `pairCircleIdFor(contact)` is the lookup, one argument).
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import path from 'node:path';

const repo = path.resolve(__dirname, '../../../..');

describe('our pair circle is a lookup', () => {
  it('nothing sums a pair circle id from two persons', () => {
    let hits = '';
    try {
      hits = execSync(
        "git grep -n -E 'pairCircleIdFor\\([^)]*,' -- 'apps/basis/src' 'apps/basis/web' 'apps/basis/bin' 'apps/basis/test' 'apps/basis-mobile/src' 'apps/basis-mobile/test' 'apps/pinboard/src' 'apps/e2e-journeys' 'packages/*/src'",
        { cwd: repo, encoding: 'utf8' },
      );
    } catch (err) {
      if (err.status !== 1) throw err;   // 1 = no match
    }
    const lines = hits.split('\n').filter(Boolean)
      .filter((l) => !l.startsWith('apps/basis/test/fitness/pairCircleIsALookup.test.js:'));   // this file's own pattern
    expect(lines, 'a pair circle id summed from two persons: find it instead (findPairCircle)').toEqual([]);
  });
});
