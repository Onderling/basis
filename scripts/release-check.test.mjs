/**
 * The release check, run whole in a throwaway clone with a stand-in for `gh`: it refuses and passes as it says, and it
 * READS only — a full clone is still full after it (a `fetch --depth` cuts the history of every worktree of the clone).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cpSync, chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let root; let work; let head;
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'release-check-'));
  const remote = join(root, 'remote.git'); work = join(root, 'work');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'live', remote]);
  execFileSync('git', ['init', '-q', '-b', 'live', work]);
  mkdirSync(join(work, 'scripts'));
  for (const f of ['release-check.mjs', 'release-verdict.mjs', 'release-data-breaks.mjs']) cpSync(join(import.meta.dirname, f), join(work, 'scripts', f));
  git(work, 'add', '-A'); git(work, 'commit', '-qm', 'one');
  git(work, 'commit', '-q', '--allow-empty', '-m', 'two');
  git(work, 'remote', 'add', 'origin', `file://${remote}`); git(work, 'push', '-q', 'origin', 'live');
  git(work, 'checkout', '-q', '-b', 'development');
  writeFileSync(join(work, 'thing.data-break.json'), '{"what":"the old lists are not read","since":"2026-12-13","wayBack":"the export"}');
  git(work, 'add', '-A'); git(work, 'commit', '-qm', 'three'); git(work, 'push', '-q', 'origin', 'development');
  head = git(work, 'rev-parse', 'HEAD');
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin/gh'), `#!/usr/bin/env bash
case "$*" in
  "run list"*) echo '[{"databaseId":1,"status":"completed","conclusion":"success","event":"push","createdAt":"2026-12-20T10:00:00Z"}]';;
  "run view"*) echo '[{"name":"basis","conclusion":"success"},{"name":"browser (shard 1/8)","conclusion":"success"}]';;
  "api "*"git/trees/live"*) echo "{\\"truncated\\":\${FAKE_CUT:-false},\\"tree\\":[{\\"path\\":\\"scripts/release-check.mjs\\"}]}";;
  "pr list"*) echo '[]';;
  "pr view"*) printf '%s\\n' "$FAKE_BODY";;
  *) echo "the stand-in does not know: $*" >&2; exit 1;;
esac
`);
  chmodSync(join(root, 'bin/gh'), 0o755);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const check = (env = {}) => spawnSync(process.execPath, ['scripts/release-check.mjs', head], { cwd: work, encoding: 'utf8', env: { ...process.env, RELEASE_PR: '', ...env, PATH: `${join(root, 'bin')}:${process.env.PATH}` } });
const state = () => [git(work, 'rev-parse', '--is-shallow-repository'), git(work, 'rev-list', '--count', 'HEAD'), git(work, 'for-each-ref')];

describe('release-check over a declared data break', () => {
  it('leaves the clone as it was: full, with the same refs', () => {
    const before = state();
    expect(before.slice(0, 2)).toEqual(['false', '3']);
    check();
    expect(state()).toEqual(before);
  });

  it('says it before there is a pull request; refuses one that lacks a line; passes one that names both', () => {
    const none = check();
    expect(none.stdout).toContain('the old lists are not read');
    expect(none.status, none.stdout).toBe(0);
    expect(check({ RELEASE_PR: '9', FAKE_BODY: 'Tag: v1 RESET: x' }).status).toBe(1);
    expect(check({ RELEASE_PR: '9', FAKE_BODY: 'Box: HOLD before the merge\nTag: v1 RESET: x' }).status).toBe(0);
  });

  it('a list of live that GitHub cut short is no answer', () => {
    expect(check({ FAKE_CUT: 'true' }).status).toBe(2);
  });
});
