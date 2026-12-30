/**
 * A removal of everything empties the phone's own folders: the documents folder (a circle file saved from the app lands
 * at its root, beside `attachments/`) and the cache folder (picked and resized photos). A start-over still removes only
 * the attachments. A folder that cannot be emptied fails the clear, so the mark stays and the next start goes on.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('react-native', () => ({ Alert: { alert: () => {} } }));
const { wipePhone } = await import('../src/core/startOverPhone.js');
const { withdrawNativePush } = await import('../src/v2/nativePush.js');
const { CIRCLE_FILE_COPIES_DIR } = await import('../src/core/fileSave.js');

const DOC = 'file:///data/app/files/';
const CACHE = 'file:///data/app/cache/';
const fakeFs = (tree) => {
  const left = new Map(Object.entries(tree).map(([d, names]) => [d, new Set(names)]));
  return {
    documentDirectory: DOC, cacheDirectory: CACHE, left,
    readDirectoryAsync: async (dir) => [...(left.get(dir) ?? [])],
    deleteAsync: async (path) => {
      for (const [d, names] of left) if (path.startsWith(d)) names.delete(path.slice(d.length));
    },
  };
};
const storage = () => ({ getAllKeys: async () => [], multiRemove: async () => {}, removeItem: async () => {} });
const secure = { deleteItemAsync: async () => {}, getItemAsync: async () => null, setItemAsync: async () => {} };

describe('the phone clear of a removal of everything', () => {
  it('empties the documents folder (a saved circle file at its root) and the cache folder (picked photos)', async () => {
    const fs = fakeFs({ [DOC]: ['attachments', 'Boodschappen.pdf'], [CACHE]: ['ImagePicker', 'resized-1.jpg'] });
    await wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fs, beforeAnyBoot: true, allFiles: true });
    expect([...fs.left.get(DOC)], 'documents folder').toEqual([]);
    expect([...fs.left.get(CACHE)], 'cache folder').toEqual([]);
  });

  it('a start-over still removes only the attachments', async () => {
    const fs = fakeFs({ [DOC]: ['attachments', 'Boodschappen.pdf'], [CACHE]: ['resized-1.jpg'] });
    await wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fs });
    expect([...fs.left.get(DOC)]).toEqual(['Boodschappen.pdf']);
    expect([...fs.left.get(CACHE)]).toEqual(['resized-1.jpg']);
  });

  it('a folder that cannot be read fails the clear (the mark stays)', async () => {
    const fs = { ...fakeFs({}), readDirectoryAsync: async () => { throw new Error('no access'); } };
    await expect(wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fs, beforeAnyBoot: true, allFiles: true })).rejects.toThrow('no access');
  });

  // iOS keeps system entries in the app's Library/Caches (a snapshot folder, the URL cache) that the app may not delete:
  // one of them made the removal fail at every start. Basis's own entries are deleted strictly, the rest best-effort.
  it('a cache entry that is not Basis\'s and cannot be deleted does not fail the clear; everything else goes', async () => {
    const fs = fakeFs({ [DOC]: ['attachments'], [CACHE]: ['Snapshots', CIRCLE_FILE_COPIES_DIR, 'ImagePicker'] });
    const del = fs.deleteAsync;
    fs.deleteAsync = async (path, o) => { if (path === `${CACHE}Snapshots`) throw new Error('not permitted'); return del(path, o); };
    await wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fs, beforeAnyBoot: true, allFiles: true, withdrawPush: async () => ({ withdrawn: false }) });
    expect([...fs.left.get(DOC)]).toEqual([]);
    expect([...fs.left.get(CACHE)]).toEqual(['Snapshots']);
  });

  it('Basis\'s own cache entry (the opened circle-file copies) that cannot be deleted fails the clear: the mark stays', async () => {
    const fs = fakeFs({ [DOC]: [], [CACHE]: [CIRCLE_FILE_COPIES_DIR] });
    const del = fs.deleteAsync;
    fs.deleteAsync = async (path, o) => { if (path.startsWith(`${CACHE}${CIRCLE_FILE_COPIES_DIR}`)) throw new Error('busy'); return del(path, o); };
    await expect(wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fs, beforeAnyBoot: true, allFiles: true, withdrawPush: async () => ({ withdrawn: false }) })).rejects.toThrow('busy');
  });

  it('a cache folder that cannot be listed still takes Basis\'s own entry, and does not fail the clear', async () => {
    const deleted = [];
    const fs = { documentDirectory: DOC, cacheDirectory: CACHE,
      readDirectoryAsync: async (dir) => { if (dir === CACHE) throw new Error('no access'); return []; },
      deleteAsync: async (path) => { deleted.push(path); } };
    await wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fs, beforeAnyBoot: true, allFiles: true, withdrawPush: async () => ({ withdrawn: false }) });
    expect(deleted).toEqual([`${CACHE}${CIRCLE_FILE_COPIES_DIR}`]);
  });
});

describe('the phone\'s push address on a removal of everything', () => {
  it('the clear withdraws it from the push service', async () => {
    let asked = 0;
    const fs = fakeFs({ [DOC]: [], [CACHE]: [] });
    await wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fs, beforeAnyBoot: true, allFiles: true, withdrawPush: async () => { asked += 1; return { withdrawn: true }; } });
    expect(asked).toBe(1);
  });

  it('a start-over keeps it (the same person comes back)', async () => {
    let asked = 0;
    await wipePhone({ AsyncStorage: storage(), SecureStore: secure, FileSystem: fakeFs({}), withdrawPush: async () => { asked += 1; } });
    expect(asked).toBe(0);
  });

  it('where expo-notifications is in the build, its token is unregistered', async () => {
    let unregistered = 0;
    const notifications = { unregisterForNotificationsAsync: async () => { unregistered += 1; } };
    expect(await withdrawNativePush({ notifications, device: {} })).toEqual({ withdrawn: true });
    expect(unregistered).toBe(1);
  });

  it('a build without push (its stand-in) has nothing to withdraw; a refusal is said, not thrown', async () => {
    expect(await withdrawNativePush({ notifications: { absent: true }, device: {} })).toEqual({ withdrawn: false, reason: 'not-in-build' });
    expect(await withdrawNativePush({ notifications: { unregisterForNotificationsAsync: async () => { throw new Error('no'); } }, device: {} })).toEqual({ withdrawn: false, reason: 'refused' });
  });
});
