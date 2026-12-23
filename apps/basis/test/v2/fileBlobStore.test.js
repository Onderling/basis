/**
 * THE BOX'S FILE STORE (2026-12-23, Frits: the box keeps a circle's files before the alpha). The node twin of the web's
 * IndexedDB store and the phone's filesystem store: one file per key under the data dir, written to a neighbour and
 * renamed over (a process killed mid-write leaves the old file or none), and a key that is not a plain name is refused
 * (a member names the key: it must not reach outside the folder).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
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
