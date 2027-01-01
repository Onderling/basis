/**
 * A canonical share grants everybody or nobody, and its `shared-ref` never claims a grant that was not made.
 *
 *   • a recipient without a sealing key refuses the share BEFORE the first grant (not when the loop reaches them, after
 *     the ones before them were already granted);
 *   • a grant that fails midway for another reason takes the earlier grants back; the ref is removed;
 *   • whoever cannot be taken back stays on the ref's `grantedTo`, so the stop of the share still reaches them.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeCanonicalShareHook } from '../src/sharedRefPolicy.js';
import { shareIntoAudience } from '../src/shareIntoAudience.js';

function memStores() {
  const circles = new Map();
  const storeOf = (id) => {
    if (!circles.has(id)) {
      const rows = new Map();
      let n = 0;
      circles.set(id, {
        rows,
        async get(itemId) { return rows.get(itemId) ?? null; },
        async put(item) { const row = { ...item, id: item.id ?? `r${++n}` }; rows.set(row.id, row); return row; },
        async delete(itemId) { rows.delete(itemId); },
      });
    }
    return circles.get(id);
  };
  return { getStore: storeOf };
}

async function setup(canonicalShare) {
  const stores = memStores();
  await stores.getStore('A').put({ id: 'i1', type: 'list', posture: 0 });
  const hook = makeCanonicalShareHook({ canonicalShare, currentRecipients: () => ['k-base'] });
  return { stores, onShare: hook.onShare };
}
const refsIn = (stores) => [...stores.getStore('B').rows.values()].filter((r) => r.type === 'shared-ref');

describe('canonical share: all or nothing', () => {
  it('a keyless recipient in the middle refuses before ANY grant, and no ref is left', async () => {
    const canonicalShare = { share: vi.fn(async () => {}), revoke: vi.fn(async () => {}) };
    const { stores, onShare } = await setup(canonicalShare);
    const r = await shareIntoAudience(stores, {
      itemId: 'i1', fromCircleId: 'A', toCircleId: 'B', by: 'me', onShare,
      recipients: ['bob', 'nokey', 'cora'], recipientKeys: ['k-bob', null, 'k-cora'],
    });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('share-grant-failed');
    expect(r.cause?.code).toBe('share-recipient-no-key');
    expect(r.cause?.missing).toEqual(['nokey']);
    expect(canonicalShare.share).not.toHaveBeenCalled();
    expect(refsIn(stores)).toEqual([]);
  });

  it('fewer keys than recipients is the same refusal', async () => {
    const canonicalShare = { share: vi.fn(async () => {}), revoke: vi.fn(async () => {}) };
    const { onShare } = await setup(canonicalShare);
    await expect(onShare({ ref: {}, recipients: ['bob', 'cora'], recipientKeys: ['k-bob'] }))
      .rejects.toMatchObject({ code: 'share-recipient-no-key', missing: ['cora'] });
    expect(canonicalShare.share).not.toHaveBeenCalled();
  });

  it('a grant failing midway takes back the earlier grants, and the ref is removed', async () => {
    const granted = new Set();
    const canonicalShare = {
      share: vi.fn(async ({ recipient }) => { if (recipient === 'cora') throw new Error('pod down'); granted.add(recipient); }),
      revoke: vi.fn(async ({ recipient }) => { granted.delete(recipient); }),
    };
    const { stores, onShare } = await setup(canonicalShare);
    const r = await shareIntoAudience(stores, {
      itemId: 'i1', fromCircleId: 'A', toCircleId: 'B', by: 'me', onShare,
      recipients: ['bob', 'cora'], recipientKeys: ['k-bob', 'k-cora'],
    });
    expect(r).toMatchObject({ ok: false, error: 'share-grant-failed' });
    expect(r.stillGranted).toBeUndefined();
    expect([...granted]).toEqual([]);
    // only the keys this share added are pruned (a concurrent grant by another share stays), the failed one too
    expect(canonicalShare.revoke).toHaveBeenCalledWith(expect.objectContaining({ recipient: 'bob', revokedKeys: ['k-bob', 'k-cora'] }));
    expect(canonicalShare.revoke).toHaveBeenCalledWith(expect.objectContaining({ recipient: 'cora', revokedKeys: ['k-bob', 'k-cora'] }));
    expect(refsIn(stores)).toEqual([]);
  });

  it('grants that cannot be taken back stay on the ref, and only those (dan was never tried)', async () => {
    const canonicalShare = {
      share: vi.fn(async ({ recipient }) => { if (recipient === 'cora') throw new Error('pod down'); }),
      revoke: vi.fn(async () => { throw new Error('still down'); }),
    };
    const { stores, onShare } = await setup(canonicalShare);
    const r = await shareIntoAudience(stores, {
      itemId: 'i1', fromCircleId: 'A', toCircleId: 'B', by: 'me', onShare,
      recipients: ['bob', 'cora', 'dan'], recipientKeys: ['k-bob', 'k-cora', 'k-dan'],
    });
    // bob was granted, cora's grant failed part-way (it may have written her key wrap): neither could be taken back
    expect(r).toMatchObject({ ok: false, error: 'share-grant-failed', stillGranted: ['bob', 'cora'] });
    const refs = refsIn(stores);
    expect(refs).toHaveLength(1);
    expect(refs[0].grantedTo).toEqual(['bob', 'cora']);
  });
});
