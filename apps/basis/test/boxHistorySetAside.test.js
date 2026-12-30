/**
 * THE BOX'S HISTORY FOLDER, WHEN IT CANNOT BE THIS BOX'S: set aside once, and the set-aside folders do not pile up.
 *
 *   1. A head that will not open (the folder was sealed by another box: another seed) cannot say its data version, so it
 *      counts as another one: the folder is set aside at the first start and a new one begun, so the next start reads
 *      only the new folder (before, no mark was read, nothing was set aside, and every start tried the old folder again).
 *   2. A head this box opens, under this box's mark, stays where it is.
 *   3. The folders set aside are kept, but only the newest few (`BOX_HISTORY_SET_ASIDE_KEPT`, a parameter): the shelf
 *      does not grow by one folder per data break.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { groupKeyStrategy, generateGroupKey } from '@onderling/pod-client';
import { boxHistoryComposition, BOX_HISTORY_DIR, BOX_HISTORY_SET_ASIDE_KEPT } from '../src/v2/boxHistory.js';

const quiet = { info: () => {}, warn: () => {} };
const strategy = () => groupKeyStrategy({ groupKey: generateGroupKey() });
const noThreads = async () => ({ list: async () => [], get: async () => null, put: async () => {} });

describe('the box history folder that is not this box\'s', () => {
  const dirs = [];
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = mkdtempSync(path.join(tmpdir(), 'box-aside-')); dirs.push(d); return d; };
  let tick = Date.parse('2026-12-29T10:00:00Z');
  const now = () => new Date((tick += 60_000));
  const compose = (dataDir) => boxHistoryComposition({ dataDir, threads: noThreads, mark: 'm1', now, logger: quiet });
  /** A folder written by a box with `key`, its head under `mark`. */
  const writeFolder = async (dataDir, key, mark = 'm1') => {
    const sealed = await compose(dataDir).agentOpts.provisionHistoryMirror(key);
    await sealed.write('basis/history/head.json', JSON.stringify({ v: 1, mark }));
  };
  const asideIn = (dataDir) => readdirSync(path.join(dataDir, 'exports')).filter((n) => n.startsWith('history-other-version-')).sort();

  it('1 · a head sealed by another box counts as another version: set aside at the first start, not tried again', async () => {
    const dataDir = tmp();
    await writeFolder(dataDir, strategy());           // another box's seed
    const mine = strategy();
    const first = compose(dataDir);
    await first.agentOpts.provisionHistoryMirror(mine);
    expect(first.outcome.setAside, 'a folder this box cannot open was left in place, to be tried at every start').toMatch(/history-other-version-/);
    expect(existsSync(first.outcome.setAside), 'the folder set aside is kept').toBe(true);
    expect(existsSync(path.join(dataDir, BOX_HISTORY_DIR)), 'the old folder still sits where the mirror writes').toBe(false);
    // the next start: the new folder (written by this box) is read, nothing more is set aside
    const sealed = await compose(dataDir).agentOpts.provisionHistoryMirror(mine);
    await sealed.write('basis/history/head.json', JSON.stringify({ v: 1, mark: 'm1' }));
    const second = compose(dataDir);
    await second.agentOpts.provisionHistoryMirror(mine);
    expect(second.outcome.setAside).toBeNull();
    expect(asideIn(dataDir).length).toBe(1);
  });

  it('2 · a head this box opens, under its own mark, stays', async () => {
    const dataDir = tmp();
    const mine = strategy();
    await writeFolder(dataDir, mine);
    const c = compose(dataDir);
    await c.agentOpts.provisionHistoryMirror(mine);
    expect(c.outcome.setAside).toBeNull();
    expect(existsSync(path.join(dataDir, BOX_HISTORY_DIR))).toBe(true);
  });

  it('3 · only the newest set-aside folders are kept', async () => {
    expect(BOX_HISTORY_SET_ASIDE_KEPT).toBeGreaterThan(0);
    const dataDir = tmp();
    const older = ['2026-01-01T00-00-00-000Z', '2026-02-01T00-00-00-000Z', '2026-03-01T00-00-00-000Z', '2026-04-01T00-00-00-000Z', '2026-05-01T00-00-00-000Z'];
    for (const w of older) mkdirSync(path.join(dataDir, 'exports', `history-other-version-${w}`), { recursive: true });
    const mine = strategy();
    await writeFolder(dataDir, mine, 'before-the-break');
    const c = compose(dataDir);
    await c.agentOpts.provisionHistoryMirror(mine);
    const left = asideIn(dataDir);
    expect(left.length, 'the set-aside folders piled up').toBe(BOX_HISTORY_SET_ASIDE_KEPT);
    expect(left).toContain(path.basename(c.outcome.setAside));
    expect(left, 'an older folder stayed while a newer one went').not.toContain(`history-other-version-${older[0]}`);
    expect(existsSync(path.join(dataDir, 'exports', 'history-other-version-2026-05-01T00-00-00-000Z'))).toBe(BOX_HISTORY_SET_ASIDE_KEPT >= 2);
  });
});
