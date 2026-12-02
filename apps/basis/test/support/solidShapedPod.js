/**
 * A pod as a Solid server answers it (`SolidPodSource`), held in a Map: a key relative to the pod root resolves against
 * it, and a listing is ONE LEVEL of ABSOLUTE urls, sub-containers ending in '/'. A flat listing of relative keys hid
 * both reasons the phone's founder restore once read 0 entries where the pod held a whole lane. `store` keys stay
 * relative to the root.
 */
export const POD_ROOT = 'https://pod.test/walk/';

export function solidShapedPod(store = new Map(), root = POD_ROOT) {
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  const rel = (uri) => (String(uri).startsWith(root) ? String(uri).slice(root.length) : String(uri));
  return {
    store,
    async read(uri) { const k = rel(uri); if (!store.has(k)) throw notFound(); return { content: store.get(k) }; },
    async write(uri, content) { store.set(rel(uri), String(content)); return {}; },
    async delete(uri) { store.delete(rel(uri)); },
    async list(prefix) {
      const p = rel(prefix ?? '');
      const out = new Set();
      for (const k of store.keys()) {
        if (!k.startsWith(p)) continue;
        const rest = k.slice(p.length);
        const i = rest.indexOf('/');
        out.add(`${root}${i === -1 ? k : `${p}${rest.slice(0, i + 1)}`}`);
      }
      return { entries: [...out].map((uri) => ({ uri, type: uri.endsWith('/') ? 'container' : 'resource' })) };
    },
  };
}
