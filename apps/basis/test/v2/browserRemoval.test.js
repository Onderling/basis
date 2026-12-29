/**
 * A removal of everything takes from a browser what a start-over keeps: the pod sign-in's keys, the service workers
 * (their push subscription first) and the caches. The origin's other keys stay.
 */
import { describe, it, expect } from 'vitest';
import { removeBrowserExtras, isPodSessionStorageKey } from '../../web/v2/browserRemoval.js';

const storage = (init) => {
  const m = new Map(Object.entries(init));
  return { m, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => { m.delete(k); } };
};

describe('what a removal takes from a browser', () => {
  it('the pod sign-in keys go; the origin\'s other keys stay', async () => {
    const local = storage({ 'solidClientAuthn:currentSession': 's', 'solidClientAuthenticationUser:abc': 'u', 'oidc.xyz': 'o', 'issuerConfig:https://login.example.test': 'c', 'site-cookie-consent': 'yes' });
    const session = storage({ 'solidClientAuthn:currentUrl': 'u' });
    const r = await removeBrowserExtras({ localStorage: local, sessionStorage: session });
    expect([...local.m.keys()]).toEqual(['site-cookie-consent']);
    expect([...session.m.keys()]).toEqual([]);
    expect(r.keys).toBe(5);
  });

  it('every service worker is unregistered after its push subscription ends; every cache goes', async () => {
    const said = [];
    const reg = (n, withPush) => ({
      pushManager: { getSubscription: async () => (withPush ? { unsubscribe: async () => { said.push(`unsubscribe ${n}`); } } : null) },
      unregister: async () => { said.push(`unregister ${n}`); return true; },
    });
    const names = new Set(['basis-shell', 'assets']);
    const r = await removeBrowserExtras({
      serviceWorker: { getRegistrations: async () => [reg('sw', true), reg('other', false)] },
      caches: { keys: async () => [...names], delete: async (n) => names.delete(n) },
    });
    expect(said).toEqual(['unsubscribe sw', 'unregister sw', 'unregister other']);
    expect([...names]).toEqual([]);
    expect(r).toMatchObject({ workers: 2, caches: 2 });
  });

  it('a worker that cannot be unregistered fails the clear (the mark stays)', async () => {
    const bad = { pushManager: { getSubscription: async () => null }, unregister: async () => { throw new Error('refused'); } };
    await expect(removeBrowserExtras({ serviceWorker: { getRegistrations: async () => [bad] } })).rejects.toThrow('refused');
  });

  it('names the pod sign-in by its library\'s prefixes only', () => {
    // the library writes its issuer's configuration under `issuerConfig:<issuer>`, with no prefix of its own
    expect(isPodSessionStorageKey('issuerConfig:https://login.example.test')).toBe(true);
    expect(isPodSessionStorageKey('basis.owner-root:x')).toBe(false);
  });
});
