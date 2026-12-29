/**
 * A removal of everything empties the phone's own folders: the documents folder (a circle file saved from the app lands
 * at its root, beside `attachments/`) and the cache folder (picked and resized photos). A start-over still removes only
 * the attachments. A folder that cannot be emptied fails the clear, so the mark stays and the next start goes on.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('react-native', () => ({ Alert: { alert: () => {} } }));
const { wipePhone } = await import('../src/core/startOverPhone.js');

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
});
