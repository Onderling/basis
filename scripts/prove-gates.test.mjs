import { describe, it, expect } from 'vitest';
import { gateProblems, listProblems, withGateOut, verdictOf, proveGate, resultOf } from './prove-gates.mjs';

// A tree in memory: the helpers take their file access as arguments, so nothing is written to the real one.
const tree = (files) => {
  const disk = new Map(Object.entries(files));
  return {
    disk,
    root: '/r',
    read: (f) => { if (!disk.has(f)) throw new Error(`no file ${f}`); return disk.get(f); },
    write: (f, text) => { disk.set(f, text); },
    exists: (f) => disk.has(f),
  };
};
const GATE = {
  id: 'door', promise: 'a stranger stays out',
  sites: [{ file: 'src/door.js', find: 'if (!invited) return false;', replace: '' }],
  journey: 'test/door.test.js', mustFail: ['a stranger is refused'],
};
const SRC = 'function enter(invited) {\n  if (!invited) return false;\n  return true;\n}\n';
const sound = () => tree({ '/r/src/door.js': SRC, '/r/test/door.test.js': '' });

describe('prove-gates: an entry is checked before anything is taken out', () => {
  it('a sound entry has no problems', () => {
    expect(gateProblems(GATE, sound())).toEqual([]);
  });
  it('is red when the gate\'s text is gone from its file (the gate moved)', () => {
    const t = tree({ '/r/src/door.js': 'function enter() { return true; }', '/r/test/door.test.js': '' });
    expect(gateProblems(GATE, t).join('\n')).toMatch(/stands 0 times/);
  });
  it('is red when the gate\'s text stands twice', () => {
    const t = tree({ '/r/src/door.js': SRC + SRC, '/r/test/door.test.js': '' });
    expect(gateProblems(GATE, t).join('\n')).toMatch(/stands 2 times/);
  });
  it('is red without a journey file, without named tests, and for a replacement that changes nothing', () => {
    const t = tree({ '/r/src/door.js': SRC });
    expect(gateProblems(GATE, t).join('\n')).toMatch(/journey test\/door\.test\.js does not exist/);
    expect(gateProblems({ ...GATE, mustFail: [] }, sound()).join('\n')).toMatch(/names no test/);
    expect(gateProblems({ ...GATE, sites: [{ file: 'src/door.js', find: 'x', replace: 'x' }] }, sound()).join('\n')).toMatch(/would stay in/);
  });
  it('is red for an id used twice', () => {
    expect(listProblems([GATE, GATE], sound()).join('\n')).toMatch(/used twice/);
  });
});

describe('prove-gates: the gate is out during the run and back after it', () => {
  it('the journey sees the file without the gate; afterwards the file is as it was', async () => {
    const t = sound();
    let during = null;
    await withGateOut(GATE, () => { during = t.disk.get('/r/src/door.js'); }, t);
    expect(during).not.toContain('if (!invited)');
    expect(t.disk.get('/r/src/door.js')).toBe(SRC);
  });
  it('the file is put back when the run throws', async () => {
    const t = sound();
    await expect(withGateOut(GATE, () => { throw new Error('the runner died'); }, t)).rejects.toThrow('the runner died');
    expect(t.disk.get('/r/src/door.js')).toBe(SRC);
  });
  it('two sites in one file are both out, and both back', async () => {
    const t = tree({ '/r/src/door.js': 'a();\nb();\n', '/r/test/door.test.js': '' });
    const two = { ...GATE, sites: [{ file: 'src/door.js', find: 'a();', replace: '' }, { file: 'src/door.js', find: 'b();', replace: '' }] };
    let during = null;
    await withGateOut(two, () => { during = t.disk.get('/r/src/door.js'); }, t);
    expect(during).toBe('\n\n');
    expect(t.disk.get('/r/src/door.js')).toBe('a();\nb();\n');
  });
  it('a replacement text with a dollar sign lands as written', async () => {
    const t = sound();
    const g = { ...GATE, sites: [{ file: 'src/door.js', find: 'if (!invited) return false;', replace: 'const s = `$&`;' }] };
    let during = null;
    await withGateOut(g, () => { during = t.disk.get('/r/src/door.js'); }, t);
    expect(during).toContain('const s = `$&`;');
  });
});

describe('prove-gates: only the named tests going red proves a gate', () => {
  it('proven when every named test failed', () => {
    expect(verdictOf(GATE, { failed: ['the door > a stranger is refused'], ran: 3 }).proven).toBe(true);
  });
  it('NOT proven when every test stayed green: nothing pins the gate', () => {
    const v = verdictOf(GATE, { failed: [], ran: 3 });
    expect(v.proven).toBe(false);
    expect(v.why).toMatch(/STAYED GREEN/);
  });
  it('NOT proven when other tests failed but not the named one', () => {
    const v = verdictOf(GATE, { failed: ['the door > it opens for a guest'], ran: 3 });
    expect(v.proven).toBe(false);
    expect(v.why).toMatch(/not the named: "a stranger is refused"/);
  });
  it('NOT proven when the journey did not load (a replacement that breaks the file is not a proof)', () => {
    const v = verdictOf(GATE, { failed: [], ran: 0 });
    expect(v.proven).toBe(false);
    expect(v.why).toMatch(/did not load/);
  });
  it('a skipped or todo test does not count as run: every RUN test red is still all red', () => {
    const json = { testResults: [{ assertionResults: [
      { fullName: 'the door > a stranger is refused', status: 'failed' },
      { fullName: 'the door > it opens for a guest', status: 'failed' },
      { fullName: 'the door > later', status: 'skipped' },
      { fullName: 'the door > someday', status: 'todo' },
    ] }] };
    const r = resultOf(json);
    expect(r.ran).toBe(2);
    expect(verdictOf(GATE, r).proven).toBe(false);
  });

  it('NOT proven when EVERY test went red: a replacement that loads and throws is not a gate seen missing', () => {
    const v = verdictOf(GATE, { failed: ['the door > a stranger is refused', 'the door > it opens for a guest'], ran: 2 });
    expect(v.proven).toBe(false);
    expect(v.why).toMatch(/ALL 2 test\(s\) went red/);
  });
  // the journey as a real run reports it: the stranger test passes with the gate in and fails with it out
  const journeyOver = (t, runs = { n: 0 }) => () => {
    runs.n += 1;
    const gateIn = t.disk.get('/r/src/door.js').includes('if (!invited)');
    return gateIn
      ? { failed: [], passed: ['the door > a stranger is refused', 'the door > it opens for a guest'], ran: 2 }
      : { failed: ['the door > a stranger is refused'], passed: ['the door > it opens for a guest'], ran: 2 };
  };
  it('NOT proven when a named test is red with the gate IN, and the gate is then never taken out', async () => {
    const t = sound();
    let sawGateOut = false;
    const runJourney = () => { if (!t.disk.get('/r/src/door.js').includes('if (!invited)')) sawGateOut = true; return { failed: ['the door > a stranger is refused'], passed: [], ran: 2 }; };
    const r = await proveGate(GATE, { runJourney, ...t });
    expect(r.proven).toBe(false);
    expect(r.why).toMatch(/with the gate IN the named test\(s\) did not pass/);
    expect(sawGateOut).toBe(false);
  });
  it('the green run is made once per journey file, however many gates share it', async () => {
    const t = sound();
    const runs = { n: 0 };
    const greenRuns = new Map();
    const second = { ...GATE, id: 'door-again' };
    expect((await proveGate(GATE, { runJourney: journeyOver(t, runs), greenRuns, ...t })).proven).toBe(true);
    expect((await proveGate(second, { runJourney: journeyOver(t, runs), greenRuns, ...t })).proven).toBe(true);
    expect(runs.n).toBe(3);   // one green run, then one run per gate with it out
  });
  it('proveGate: runs the journey with the gate out and reports; a broken entry is never run', async () => {
    const t = sound();
    const runJourney = journeyOver(t);
    expect((await proveGate(GATE, { runJourney, ...t })).proven).toBe(true);
    let ran = false;
    const moved = tree({ '/r/src/door.js': 'nothing here', '/r/test/door.test.js': '' });
    const r = await proveGate(GATE, { runJourney: () => { ran = true; return { failed: [], ran: 1 }; }, ...moved });
    expect(r.proven).toBe(false);
    expect(ran).toBe(false);
  });
});
