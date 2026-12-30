#!/usr/bin/env node
/**
 * browser-skip — may a pull request skip the eight browser shards?
 *
 * Why: GitHub's free plan runs 20 jobs at once for the whole organisation and one pull-request run is about 30 of
 * them, eight of which are the browser shards (the longest by far). A pull request that changes only docs, the phone
 * shell or unit tests cannot change what those shards test: the web shell, the box and the relay in a browser. So it
 * skips them, and the merge queue's runs stop waiting behind them.
 *
 * The rule is a SKIP list, never a run list: a path not named here runs the shards. A new kind of file therefore
 * runs them until someone adds it here, with the reason the browser suite cannot reach it. The browser suite also
 * runs after every merge (the tail a release reads), so a wrong entry here costs one red tail, not a broken release.
 *
 *   gh api --paginate repos/<o>/<r>/pulls/<n>/files --jq '.[].filename' | node scripts/browser-skip.mjs
 *   prints `skip=true` or `skip=false` (a GITHUB_OUTPUT line) and the files that make it run on stderr.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SKIP_PATHS = [
  { re: /\.md$/, why: 'prose: no build, test or shell reads a markdown file' },
  { re: /^docs\//, why: 'the public docs folder: read by people and by guards, never by a shell' },
  { re: /^\.changeset\//, why: 'release notes for the published packages, read by the release tooling only' },
  { re: /^apps\/basis-mobile\//, why: 'the phone shell: the browser suite drives the web shell, and nothing on the web side or the box imports the phone app (only unit tests do, and they run in the gate)' },
  { re: /\.test\.(js|mjs|cjs|ts|tsx|jsx)$/, why: 'a unit or integration test runs in the gate jobs; the browser specs are *.spec.js and import only test/support helpers, which stay off this list' },
];

/** GitHub's files list stops at 3000: a list that long may be cut, so it cannot prove anything. */
const FILES_CAP = 3000;

export function browserSkip(files) {
  if (!files.length || files.length >= FILES_CAP) return { skip: false, runsFor: [], why: 'cannot tell from the file list' };
  const runsFor = files.filter((f) => !SKIP_PATHS.some((p) => p.re.test(f)));
  return { skip: runsFor.length === 0, runsFor };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  const v = browserSkip(files);
  process.stdout.write(`skip=${v.skip}\n`);
  if (v.skip) process.stderr.write(`browser shards skipped: all ${files.length} changed files are on the skip list\n`);
  else process.stderr.write(`browser shards run: ${v.why || `${v.runsFor.length} changed file(s) off the skip list, first ${v.runsFor.slice(0, 5).join(', ')}`}\n`);
}
