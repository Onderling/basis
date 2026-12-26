/**
 * Self-tests for run-suites: the CI `suites` job runs the suites one matrix entry names, one after another; a red
 * suite does not stop the ones after it, the job names every red suite and fails; a label the suite list does not
 * hold, or no label at all, fails the job instead of passing it with nothing run.
 */
import { describe, it, expect } from 'vitest';
import { runSuites } from './run-suites.mjs';
import { SUITES } from './ci-affected.mjs';

const spawnOf = (redDirs = []) => {
  const calls = [];
  const spawn = (cmd, args) => { calls.push([cmd, ...args]); return { status: redDirs.includes(args[2]) ? 1 : 0 }; };
  return { calls, spawn };
};
const quiet = () => {};

describe('run-suites', () => {
  it('runs each named suite with its own dir and args, in the order given', () => {
    const { calls, spawn } = spawnOf();
    const r = runSuites('core,qr', { spawn, log: quiet });
    expect(r).toEqual({ code: 0, red: [] });
    expect(calls).toEqual([
      ['npm', 'test', '--prefix', 'packages/core', '--', '--retry=2'],
      ['npm', 'test', '--prefix', 'packages/qr'],
    ]);
  });

  it('a red suite does not stop the next; the result names every red one and fails', () => {
    const { calls, spawn } = spawnOf(['packages/core', 'apps/folio']);
    const r = runSuites('core,qr,folio', { spawn, log: quiet });
    expect(calls).toHaveLength(3);
    expect(r).toEqual({ code: 1, red: ['core', 'folio'] });
  });

  it('a suite that could not start counts as red', () => {
    const r = runSuites('qr', { spawn: () => ({ status: null, error: new Error('ENOENT') }), log: quiet });
    expect(r).toEqual({ code: 1, red: ['qr'] });
  });

  it('a label the suite list does not hold, or none at all, fails before anything runs', () => {
    const { calls, spawn } = spawnOf();
    expect(runSuites('qr,nope', { spawn, log: quiet }).code).toBe(2);
    expect(runSuites('', { spawn, log: quiet }).code).toBe(2);
    expect(calls).toHaveLength(0);
  });

  it('a label with a space in it (basis serial 1/2) is one suite', () => {
    const { calls, spawn } = spawnOf();
    runSuites('basis serial 1/2', { spawn, log: quiet });
    const s = SUITES.find((x) => x.label === 'basis serial 1/2');
    expect(calls).toEqual([['npm', 'test', '--prefix', s.dir, ...s.args.split(/\s+/).filter(Boolean)]]);
  });
});
