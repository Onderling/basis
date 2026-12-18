/**
 * What a circle store holds is checked once, and a held text is parsed without the check again.
 *
 * A read served from memory parsed every held text through the unsafe-key reviver on every list: on a phone in eight
 * circles that was some 260,000 parses in one retire press. A text loaded from the source is checked as it is loaded;
 * a text the store writes itself goes into memory as written, so the check moves to that write: a text that fails it
 * is not held, and the next read loads it from the source, where it is refused as before.
 */
import { describe, it, expect } from 'vitest';
import { CircleItemStore } from '../src/CircleItemStore.js';

function revisionedSource() {
  const m = new Map();
  const s = {
    rev: 0,
    async read(p) { return m.has(p) ? m.get(p) : null; },
    async write(p, d) { m.set(p, d); s.rev += 1; },
    async delete(p) { m.delete(p); s.rev += 1; },
    async list(prefix) { return [...m.keys()].filter((k) => k.startsWith(prefix)).sort(); },
  };
  Object.defineProperty(s, 'revision', { get: () => s.rev });
  return s;
}
const ROOT = 'mem://circles/c1/';
// an item as a parse of someone else's JSON would give it, with `__proto__` as an OWN key (JSON.parse keeps it so)
const unsafeItem = () => JSON.parse('{"type":"task","text":"x","__proto__":{"polluted":true}}');
const ownProto = (it) => Object.prototype.hasOwnProperty.call(it ?? {}, '__proto__');

describe('a held text is checked once, at the write', () => {
  it('an item with an own __proto__ key, written through put while the store holds its items, is still refused on every read', async () => {
    const store = new CircleItemStore({ dataSource: revisionedSource(), rootContainer: ROOT });
    await store.put({ type: 'task', text: 'fine' });
    await store.list();                                   // the store now holds its items
    let id = null;
    try { id = (await store.put(unsafeItem()))?.id ?? null; } catch { /* a put that refuses it is a refusal too */ }
    const all = await store.list();
    expect(all.some(ownProto), 'list returned the unsafe item').toBe(false);
    expect((await store.listByType('task')).some(ownProto), 'listByType returned the unsafe item').toBe(false);
    // get refuses by throwing (as it always has) or by answering nothing; never with the item
    if (id) expect(ownProto(await store.get(id).catch(() => null)), 'get returned the unsafe item').toBe(false);
    expect(all.map((i) => i.text)).toContain('fine');
  });

  it('a safe write is held and read back from memory as written', async () => {
    const src = revisionedSource();
    const store = new CircleItemStore({ dataSource: src, rootContainer: ROOT });
    await store.list();
    const put = await store.put({ type: 'task', text: 'kept' });
    const reads = src.read;
    src.read = async () => { throw new Error('read from the source: it should come from memory'); };
    expect((await store.list()).map((i) => i.text)).toEqual(['kept']);
    expect((await store.get(put.id))?.text).toBe('kept');
    src.read = reads;
  });
});
