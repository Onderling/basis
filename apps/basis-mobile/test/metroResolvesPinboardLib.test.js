/**
 * The phone's bundler resolves every `@onderling-app/pinboard/lib/*` subpath to the file pinboard's package.json
 * `exports` names for it. Metro runs with package exports off, so the config resolves these itself; it used to
 * build the path from the subpath's spelling, and `lib/attachments` (exported as `src/lib/Attachments.js`) then
 * named a file that does not exist on a case-sensitive disk: the phone build failed while every node test passed,
 * because node reads the exports map.
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname);
const repoRoot = path.resolve(here, '../../..');
const cfg = require('../metro.config.js');
const pinboardPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps/pinboard/package.json'), 'utf8'));

describe('metro: pinboard /lib subpaths follow the exports map', () => {
  const libExports = Object.entries(pinboardPkg.exports ?? {}).filter(([k]) => k.startsWith('./lib/'));
  it('there are lib exports to check', () => { expect(libExports.length).toBeGreaterThan(0); });
  for (const [sub, target] of libExports) {
    it(`${sub} resolves to ${target}`, () => {
      const name = `@onderling-app/pinboard${sub.slice(1)}`;
      const r = cfg.resolver.resolveRequest({ resolveRequest: () => ({ type: 'empty' }) }, name, 'android');
      expect(r?.filePath).toBe(path.resolve(repoRoot, 'apps/pinboard', target));
      expect(fs.existsSync(r.filePath)).toBe(true);
    });
  }
});
