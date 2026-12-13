/**
 * FITNESS FUNCTION — our pair circle with a contact is a LOOKUP (`findPairCircle`): a pair circle this device holds that
 * names them. Nothing outside the founder's own mint sums an id from the two persons, because the id is the founder's
 * to mint: a reader that summed it would find nothing once the founder mints another way, and a door that compared
 * with a sum would refuse the real circle. The one call of the two-person sum in app code is the founder's mint in
 * `pairRoster.js`.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import path from 'node:path';

const repo = path.resolve(__dirname, '../../../..');

describe('our pair circle is a lookup', () => {
  it('no app code sums a pair circle id from two persons, outside the founder\'s mint', () => {
    let hits = '';
    try {
      hits = execSync(
        "git grep -n -E 'pairCircleIdFor\\([^)]*,' -- 'apps/basis/src' 'apps/basis/web' 'apps/basis/bin' 'apps/basis-mobile/src' 'apps/pinboard/src' 'packages/*/src'",
        { cwd: repo, encoding: 'utf8' },
      );
    } catch (err) {
      if (err.status !== 1) throw err;   // 1 = no match
    }
    const lines = hits.split('\n').filter(Boolean)
      .filter((l) => !l.startsWith('apps/basis/src/v2/pairCircleId.js:'))   // the sum's own definition
      .filter((l) => !/^apps\/basis\/src\/v2\/pairRoster\.js:\d+:\s+const circleId = pairCircleIdFor\(me, contactWebid\);/.test(l));   // the mint
    expect(lines, 'a pair circle id summed from two persons: find it instead (findPairCircle)').toEqual([]);
  });
});
