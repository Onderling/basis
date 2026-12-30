/**
 * THE BOX'S FILE STORE (2026-12-23, Frits: the box keeps a circle's files before the alpha). The node twin of the web's
 * IndexedDB store and the phone's filesystem store: one file per key under the data dir, written to a neighbour and
 * renamed over (a process killed mid-write leaves the old file or none), and a key that is not a plain name is refused
 * (a member names the key: it must not reach outside the folder).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readdirSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFileBlobStore } from '../../src/v2/attachmentBlobStore.js';

const dirs = [];
const fresh = () => { const d = mkdtempSync(path.join(tmpdir(), 'blobs-')); dirs.push(d); return path.join(d, 'circle-files'); };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

describe('the box keeps a file per key on disk', () => {
  it('what is put is there after a new store over the same folder (a restart)', async () => {
    const dir = fresh();
    await createFileBlobStore({ dir }).put('k1abcdefgh', 'fp1:sealed');
    expect(await createFileBlobStore({ dir }).get('k1abcdefgh')).toBe('fp1:sealed');
    expect(readdirSync(dir)).toEqual(['k1abcdefgh']);
  });

  it('a key never written reads as missing, and so does a folder that does not exist yet', async () => {
    const s = createFileBlobStore({ dir: fresh() });
    expect(await s.get('k2abcdefgh')).toBe(null);
  });

  it('a key that is not a plain name is refused: nothing written outside, nothing read', async () => {
    const dir = fresh();
    const s = createFileBlobStore({ dir });
    await s.put('../escape', 'x');
    await s.put('a/b', 'x');
    expect(existsSync(path.join(dir, '..', 'escape'))).toBe(false);
    expect(await s.get('../escape')).toBe(null);
  });

  it('delete takes the file away (a post deleted on this device)', async () => {
    const dir = fresh();
    const s = createFileBlobStore({ dir });
    await s.put('k3abcdefgh', 'v');
    await s.delete('k3abcdefgh');
    expect(await s.get('k3abcdefgh')).toBe(null);
  });
});

describe('the box keeps its circle files within a total on its disk', () => {
  // each value is put, then dated so the order is plain (a put dates its file now)
  const putAt = async (s, dir, id, value, secondsAgo) => {
    await s.put(id, value);
    const t = Date.now() / 1000 - secondsAgo;
    utimesSync(path.join(dir, id), t, t);
  };

  it('over the total, the oldest kept copy goes first, and the one just kept stays', async () => {
    const dir = fresh();
    const s = createFileBlobStore({ dir, maxTotalBytes: 25 });
    await putAt(s, dir, 'oldestabcd', 'x'.repeat(10), 300);
    await putAt(s, dir, 'middleabcd', 'y'.repeat(10), 200);
    await s.put('newestabcd', 'z'.repeat(10));
    expect(await s.get('oldestabcd')).toBe(null);
    expect(await s.get('middleabcd')).toBe('y'.repeat(10));
    expect(await s.get('newestabcd')).toBe('z'.repeat(10));
    expect(readdirSync(dir).sort()).toEqual(['middleabcd', 'newestabcd']);
  });

  it('as many old copies go as it takes, and a file over the total alone is still kept', async () => {
    const dir = fresh();
    const s = createFileBlobStore({ dir, maxTotalBytes: 25 });
    await putAt(s, dir, 'firstabcde', 'a'.repeat(10), 300);
    await putAt(s, dir, 'secondabcd', 'b'.repeat(10), 200);
    await s.put('bigoneabcd', 'c'.repeat(40));
    expect(readdirSync(dir)).toEqual(['bigoneabcd']);
  });

  it('under the total nothing goes, and without a total nothing is counted', async () => {
    const dir = fresh();
    const s = createFileBlobStore({ dir, maxTotalBytes: 100 });
    await s.put('oneabcdefg', 'a'.repeat(10));
    await s.put('twoabcdefg', 'b'.repeat(10));
    expect(readdirSync(dir).sort()).toEqual(['oneabcdefg', 'twoabcdefg']);
    const open = createFileBlobStore({ dir: fresh() });
    await open.put('k1abcdefgh', 'a'.repeat(1000));
    expect(await open.get('k1abcdefgh')).toBe('a'.repeat(1000));
  });
});
