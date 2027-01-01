import { describe, it, expect } from 'vitest';
import { splitProblems } from './lint-basis-test-split.mjs';
import { relatedRunSkipsSerial } from '../apps/basis/vitest.config.js';

const serial = { name: 'boot-serial', include: ['test/**/*.relay.test.js', 'test/app*.test.js'], exclude: ['node_modules/**'] };
const parallel = { name: 'parallel', include: ['test/**/*.{test,spec}.?(c|m)[jt]s?(x)'], exclude: ['node_modules/**', 'test/**/*.relay.test.js', 'test/app*.test.js'] };
const suites = [
  { label: 'basis', dir: 'apps/basis', args: '-- --project parallel' },
  { label: 'basis serial 1/6', dir: 'apps/basis', args: '-- --project boot-serial --no-file-parallelism --shard=1/6' },
];
const files = ['test/a.test.js', 'test/v2/walk.relay.test.js', 'test/appBoot.test.js', 'test/v2/b.dom.test.js'];

describe('lint-basis-test-split', () => {
  it('every test file in exactly one project, and every project a CI job: no problem', () => {
    expect(splitProblems({ files, projects: [serial, parallel], suites })).toEqual([]);
  });

  it('a pattern excluded from the parallel project but not included in the serial one drops its files from CI', () => {
    const p = { ...parallel, exclude: parallel.exclude.concat('test/**/*RealReceive*.test.js') };
    const out = splitProblems({ files: files.concat('test/chatRealReceive.test.js'), projects: [serial, p], suites });
    expect(out).toEqual([expect.stringContaining('test/chatRealReceive.test.js is in no project')]);
  });

  it('a pattern included in the serial project but not excluded from the parallel one runs its files twice', () => {
    const s = { ...serial, include: serial.include.concat('test/x*.test.js') };
    const out = splitProblems({ files: files.concat('test/xSlow.test.js'), projects: [s, parallel], suites });
    expect(out).toEqual([expect.stringContaining('test/xSlow.test.js is in two projects')]);
  });

  it('a project no CI job names is dropped from CI', () => {
    const out = splitProblems({ files, projects: [serial, parallel], suites: suites.slice(0, 1) });
    expect(out).toEqual([expect.stringContaining('boot-serial')]);
  });

  it('a basis job with no --project runs everything, so it covers every project', () => {
    const out = splitProblems({ files, projects: [serial, parallel], suites: [{ label: 'basis', dir: 'apps/basis', args: '' }] });
    expect(out).toEqual([]);
  });
});

describe('rung 1 skips the serial walks, CI does not', () => {
  it('a related run skips them', () => {
    expect(relatedRunSkipsSerial(['related', 'src/core/agent/realAgent.js', '--run'], {})).toBe(true);
  });
  it('a plain run, a run with --project (the CI jobs), and BASIS_SERIAL=1 keep them', () => {
    expect(relatedRunSkipsSerial(['run', '--project', 'boot-serial', '--shard=1/2'], {})).toBe(false);
    expect(relatedRunSkipsSerial(['run'], {})).toBe(false);
    expect(relatedRunSkipsSerial([], {})).toBe(false);
    expect(relatedRunSkipsSerial(['related', 'x.js', '--project=boot-serial'], {})).toBe(false);
    expect(relatedRunSkipsSerial(['related', 'x.js'], { BASIS_SERIAL: '1' })).toBe(false);
  });
});
