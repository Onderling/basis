/**
 * A store's file is saved by one save at a time, and a flush waits for the save that is already running.
 *
 * A save writes a temporary neighbour and renames it over the store's file. Two saves of one store at once shared that
 * neighbour: the file came out damaged (read at the next start as an empty store, and no save was made over it), or the
 * newer save's rename found nothing and its change was lost. And a save whose timer had fired was no longer counted as
 * waiting, so the flush a shell makes when it goes away returned before it was done. Either way a device that started
 * next on the same disk missed rows: a circle's member was refused as "not on its roster".
 *
 * Every file store of the box goes through one of these three adapters.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flushPendingSaves } from '@onderling/local-store';
import { buildHouseholdDataSource } from '../src/household/persist.js';
import { FilePersist as PostsFile } from '../../pinboard/src/lib/FilePersist.js';
import { FilePersist as TasksFile } from '../../tasks-v0/src/storage/persist/FilePersist.js';

const BIG = 'x'.repeat(2_000_000);   // long enough in the writing that a second save starts meanwhile
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-saves-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const keysOf = (file) => Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).data).sort();

/** Each adapter as `change(key, value)`, the way the cache above it calls it: the map changes, a save is scheduled. */
const stores = {
  'the lists, settings and held messages': async (file, saveDelayMs) => {
    const ds = await buildHouseholdDataSource({ path: file, saveDelayMs });
    return (k, v) => ds.write(k, v);
  },
  'the posts and members': async (file, saveDelayMs) => {
    const p = new PostsFile({ path: file, saveDelayMs }); const m = await p.load();
    return async (k, v) => { m.set(k, v); p.scheduleSave(m); };
  },
  'the tasks': async (file, saveDelayMs) => {
    const p = new TasksFile({ path: file, saveDelayMs }); const m = await p.load();
    return async (k, v) => { m.set(k, v); p.scheduleSave(m); };
  },
};

describe.each(Object.entries(stores))('a store saved to a file: %s', (_name, open) => {
  it('a change still waiting on its timer is on disk after the flush', async () => {
    const file = path.join(dir, 's.json');
    const change = await open(file, 60_000);
    await change('mem://a', 'A');
    await flushPendingSaves();
    expect(keysOf(file)).toEqual(['mem://a']);
  });

  it('a save already running when the flush is made is on disk after it', async () => {
    const file = path.join(dir, 's.json');
    const change = await open(file, 1);
    await change('mem://big', BIG);
    const start = Date.now();
    while (!fs.existsSync(`${file}.tmp`) && !fs.existsSync(file) && Date.now() - start < 5000) await new Promise(setImmediate);
    await flushPendingSaves();
    expect(fs.existsSync(file) ? keysOf(file) : 'no file').toEqual(['mem://big']);
  });

  it('a change made while a save is running: both are on disk after the flush, and the file reads', async () => {
    for (let i = 0; i < 8; i++) {
      const file = path.join(dir, `s${i}.json`);
      const change = await open(file, 1);
      await change('mem://big', BIG);
      await wait(1 + i);
      await change('mem://late', 'late');
      await flushPendingSaves();
      await wait(30);   // whatever the flush left running has run
      expect(keysOf(file)).toEqual(['mem://big', 'mem://late']);
    }
  });
});
