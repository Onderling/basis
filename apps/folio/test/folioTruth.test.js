/**
 * L2207 — folio's ops say what they did. Before this, `deleteFromPod` dropped a row from the in-memory list and
 * answered "Deleted from pod" with no pod call, `saveToMyPod` answered "Saved to your pod" having written nothing,
 * `downloadFile` answered "Downloading" having fetched nothing, `verifyPodState` said "matches" having compared
 * nothing, `readNote` answered a placeholder line, and `folioStatus` said the last sync was "now".
 *
 * Now: with a pod attached (`getPodSource`), the pod ops go through the pod client's surface (`read`, `delete`); with
 * none, they refuse with a code a shell words (`circleReply.js`: `folio-no-pod`, `folio-not-built`). A success that
 * did nothing is the bug these cases catch.
 */
import { describe, it, expect } from 'vitest';
import { FOLIO_CORES } from '../src/agentCores.js';

const SEED = () => [
  { id: '/notes/recipes.md', name: 'recipes.md', type: 'file', mime: 'text/markdown', bytes: 11, state: 'synced' },
  { id: '/docs/lease.pdf',   name: 'lease.pdf',  type: 'file', mime: 'application/pdf', bytes: 4, state: 'synced' },
];

/** A pod client fake with the surface folio reaches: read / delete (+ list), keyed by URI. */
function fakePod(entries = {}) {
  const store = new Map(Object.entries(entries));
  const calls = [];
  return {
    calls, store,
    async read(uri, opts = {}) {
      calls.push(['read', uri, opts]);
      if (!store.has(uri)) { const e = new Error(`404 ${uri}`); e.code = 'NOT_FOUND'; throw e; }
      return { content: store.get(uri), contentType: 'text/markdown' };
    },
    async delete(uri) {
      calls.push(['delete', uri]);
      if (!store.has(uri)) { const e = new Error(`404 ${uri}`); e.code = 'NOT_FOUND'; throw e; }
      store.delete(uri);
    },
    async list() { return { entries: [] }; },
  };
}

const ROOT = 'https://pod.test/folio/';

function storeWith({ pod = null, files = SEED() } = {}) {
  return {
    files,
    identity: { pubKey: 'pub-test' },
    podRoot: undefined,
    mintShareToken: async (_i, { webid, sharePath }) => ({ webid, sharePath, podUri: 'x', mode: 'cap-token', issuer: 'i', issuedAt: 1, expiresAt: 2, token: 't' }),
    simulateSync: () => ({ plannedPaths: [], durationMs: 0, bytesPushed: 0, bytesPulled: 0, conflictCount: 0, queueDepth: 0 }),
    listPodFolio: async () => [],
    getPodSource: () => (pod ? { podClient: pod, containerUri: ROOT } : null),
    ensureNoteSearch: async () => ({ semanticReady: false }),
    searchFolioNotes: async () => ({ items: [], total: 0 }),
  };
}

describe('folio without a pod: the pod ops refuse, the list is untouched', () => {
  it('deleteFromPod refuses with folio-no-pod and keeps the row', async () => {
    const s = storeWith();
    const r = await FOLIO_CORES.deleteFromPod(s, { relPath: '/notes/recipes.md' });
    expect(r).toMatchObject({ ok: false, error: 'folio-no-pod' });
    expect(s.files.map((f) => f.id)).toContain('/notes/recipes.md');
  });

  it('saveToMyPod and downloadFile refuse: neither is built, nothing is said to be done', async () => {
    const s = storeWith();
    expect(await FOLIO_CORES.saveToMyPod(s, { name: 'gift.md' })).toMatchObject({ ok: false, error: 'folio-not-built' });
    expect(await FOLIO_CORES.downloadFile(s, { path: '/docs/lease.pdf' })).toMatchObject({ ok: false, error: 'folio-not-built' });
  });

  it('saveToMyPod and downloadFile refuse with a pod too: there is no cross-pod copy yet', async () => {
    const pod = fakePod();
    const s = storeWith({ pod });
    expect(await FOLIO_CORES.saveToMyPod(s, { name: 'gift.md' })).toMatchObject({ ok: false, error: 'folio-not-built' });
    expect(await FOLIO_CORES.downloadFile(s, { path: '/docs/lease.pdf' })).toMatchObject({ ok: false, error: 'folio-not-built' });
    expect(pod.calls).toEqual([]);
  });

  it('verifyPodState refuses: nothing can be compared without a pod', async () => {
    const r = await FOLIO_CORES.verifyPodState(storeWith(), { relPath: '/docs/lease.pdf' });
    expect(r).toMatchObject({ ok: false, error: 'folio-no-pod' });
  });

  it('readNote says the text is not shown, never a placeholder as if it were the note', async () => {
    const r = await FOLIO_CORES.readNote(storeWith(), { path: '/notes/recipes.md' });
    expect(r.ok).not.toBe(false);
    expect(r.textShown).toBe(false);
    expect(r.text).toBeUndefined();
    expect(r.message).not.toMatch(/would be shown/);
    expect(r.message).toMatch(/recipes\.md/);
  });

  it('folioStatus claims no sync time and no share count it does not know', () => {
    const r = FOLIO_CORES.folioStatus(storeWith());
    expect(r.fileCount).toBe(2);
    expect(r).not.toHaveProperty('lastSync');
    expect(r).not.toHaveProperty('sharedFolders');
  });

  it('shareFolder says the token is made, not that the contact has it', async () => {
    const r = await FOLIO_CORES.shareFolder(storeWith(), { folder: '/notes', with: 'https://bob.test/card#me' });
    expect(r.ok).toBe(true);
    expect(r.sent).toBe(false);
    expect(r.message).not.toMatch(/^✓ Shared/);
  });
});

describe('folio with a pod: the pod ops go through the pod client', () => {
  it('deleteFromPod deletes on the pod, then drops the row', async () => {
    const pod = fakePod({ [`${ROOT}notes/recipes.md`]: 'hello world' });
    const s = storeWith({ pod });
    const r = await FOLIO_CORES.deleteFromPod(s, { relPath: '/notes/recipes.md' });
    expect(r).toMatchObject({ ok: true, name: 'recipes.md' });
    expect(pod.calls).toContainEqual(['delete', `${ROOT}notes/recipes.md`]);
    expect(pod.store.has(`${ROOT}notes/recipes.md`)).toBe(false);
    expect(s.files.map((f) => f.id)).not.toContain('/notes/recipes.md');
  });

  it('deleteFromPod on a file the pod does not hold refuses and keeps the row', async () => {
    const s = storeWith({ pod: fakePod() });
    const r = await FOLIO_CORES.deleteFromPod(s, { relPath: '/notes/recipes.md' });
    expect(r).toMatchObject({ ok: false, error: 'folio-not-on-pod' });
    expect(s.files.map((f) => f.id)).toContain('/notes/recipes.md');
  });

  it('a path that climbs out of the folio container is refused before any pod call', async () => {
    const pod = fakePod();
    const climb = ['notes', '..', '..', 'private', 'keys'].join('/');
    const r = await FOLIO_CORES.deleteFromPod(storeWith({ pod }), { relPath: climb });
    expect(r.ok).toBe(false);
    expect(pod.calls).toEqual([]);
  });

  it('readNote reads the text from the pod', async () => {
    const pod = fakePod({ [`${ROOT}notes/recipes.md`]: 'hello world' });
    const r = await FOLIO_CORES.readNote(storeWith({ pod }), { path: '/notes/recipes.md' });
    expect(r).toMatchObject({ textShown: true, text: 'hello world' });
  });

  it('readNote of a listed file the pod does not hold: name and size, and that its text is not on the pod', async () => {
    const r = await FOLIO_CORES.readNote(storeWith({ pod: fakePod() }), { path: '/notes/recipes.md' });
    expect(r).toMatchObject({ name: 'recipes.md', textShown: false, onPod: false });
    expect(r.text).toBeUndefined();
  });

  it('verifyPodState compares: there and the same size, there and another size, not there', async () => {
    const pod = fakePod({ [`${ROOT}notes/recipes.md`]: 'hello world', [`${ROOT}docs/lease.pdf`]: 'longer than four' });
    const s = storeWith({ pod });
    expect(await FOLIO_CORES.verifyPodState(s, { relPath: '/notes/recipes.md' })).toMatchObject({ ok: true, onPod: true, sameSize: true });
    expect(await FOLIO_CORES.verifyPodState(s, { relPath: '/docs/lease.pdf' })).toMatchObject({ ok: true, onPod: true, sameSize: false });
    pod.store.delete(`${ROOT}notes/recipes.md`);
    expect(await FOLIO_CORES.verifyPodState(s, { relPath: '/notes/recipes.md' })).toMatchObject({ ok: true, onPod: false });
  });
});
