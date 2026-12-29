/**
 * WHAT A REMOVAL OF EVERYTHING TAKES FROM A BROWSER beyond the start-over's clear (Basis's own keys and databases):
 * the pod sign-in the Inrupt library keeps under its own names, the service workers with their push subscription, and
 * the caches. A start-over keeps them (the same person comes back); a removal leaves nothing of the person behind.
 *
 * The pod sign-in is ended here by removing its keys: at the start nothing is signed in yet, and the provider forgets
 * the session when its tokens run out. A failure to unregister or delete is a failure of the clear: the mark stays and
 * the next start goes on.
 */

/** The browser storage keys of the pod sign-in (`@inrupt/solid-client-authn-browser`: its session, its client
 *  registration, the login's state, and its issuer's configuration, which it keeps as `issuerConfig:<issuer>`). */
const POD_SESSION_PREFIXES = ['solidClientAuthn:', 'solidClientAuthenticationUser:', 'oidc.', 'issuerConfig:'];
export function isPodSessionStorageKey(key) {
  return typeof key === 'string' && POD_SESSION_PREFIXES.some((p) => key.startsWith(p));
}

const keysOf = (storage) => {
  const out = [];
  for (let i = 0; i < (storage?.length ?? 0); i += 1) { const k = storage.key(i); if (k != null) out.push(k); }
  return out;
};

/**
 * @param {{localStorage?: Storage, sessionStorage?: Storage, serviceWorker?: {getRegistrations?: Function}, caches?: {keys: Function, delete: Function}}} env
 * @returns {Promise<{keys: number, workers: number, caches: number}>}
 */
export async function removeBrowserExtras({ localStorage = null, sessionStorage = null, serviceWorker = null, caches = null } = {}) {
  let keys = 0;
  for (const storage of [localStorage, sessionStorage].filter(Boolean)) {
    for (const k of keysOf(storage).filter(isPodSessionStorageKey)) { storage.removeItem(k); keys += 1; }
  }
  let workers = 0;
  const regs = typeof serviceWorker?.getRegistrations === 'function' ? await serviceWorker.getRegistrations() : [];
  for (const reg of regs ?? []) {
    // the push subscription first: unregistering alone leaves the push service holding an endpoint for this browser
    const sub = await reg?.pushManager?.getSubscription?.();
    if (sub) await sub.unsubscribe();
    await reg.unregister();
    workers += 1;
  }
  let cached = 0;
  for (const name of (typeof caches?.keys === 'function' ? await caches.keys() : [])) { await caches.delete(name); cached += 1; }
  return { keys, workers, caches: cached };
}
