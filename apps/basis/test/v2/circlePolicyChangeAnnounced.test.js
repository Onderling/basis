/**
 * A CIRCLE'S POLICY CHANGE IS ANNOUNCED BY THE STORE THAT WROTE IT. An open circle is drawn from the policy it read on
 * opening; the circle's change feed fires when a governance statement lands, BEFORE the lane writes the policy it
 * carries (probed in the two-peer walk: the feed fired with the old policy and never again). So the policy store says
 * when the policy it holds moved, from every write path, and the open circle reads it again on that.
 */
import { describe, it, expect } from 'vitest';
import { createCirclePolicyStore, onCirclePolicyChange } from '../../src/v2/circlePolicyStore.js';
import { policyMoved } from '../../src/v2/policyChangeWords.js';

const memStore = () => {
  const m = new Map();
  return createCirclePolicyStore({ load: async (id) => m.get(id) ?? null, save: async (id, p) => { m.set(id, p); } });
};

describe('the policy store announces a moved policy', () => {
  it('a write that moves it is announced once, with the circle; a write that changes nothing is not', async () => {
    const store = memStore();
    const heard = [];
    const off = onCirclePolicyChange((cid) => heard.push(cid));
    try {
      await store.update('c1', { features: { lists: true } });
      expect(heard).toEqual(['c1']);
      await store.update('c1', { features: { lists: true } });
      expect(heard).toEqual(['c1']);
      await store.update('c1', { features: { lists: false } });
      expect(heard).toEqual(['c1', 'c1']);
    } finally { off(); }
  });

  it('a listener that stopped hears nothing', async () => {
    const store = memStore();
    const heard = [];
    onCirclePolicyChange((cid) => heard.push(cid))();
    await store.update('c2', { features: { tasks: false } });
    expect(heard).toEqual([]);
  });

  it('policyMoved: what an open circle was drawn from against what is held now', () => {
    expect(policyMoved({ features: { lists: true } }, { features: { lists: true } })).toBe(false);
    expect(policyMoved({ features: { lists: true } }, { features: { lists: false } })).toBe(true);
    expect(policyMoved({ policyPending: true }, {})).toBe(true);   // a pending policy that became known
    expect(policyMoved({ features: {} }, null)).toBe(false);       // nothing read: no move
  });
});
