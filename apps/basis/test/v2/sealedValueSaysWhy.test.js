/**
 * A SEALED VALUE THIS DEVICE CANNOT TAKE SAYS WHY, AND THE KEPT CIRCLES LIST IS WRITTEN OVER (Fable's ruling 2026-11-30,
 * from the Fairphone's walk: "[at-rest] the kept circles list: a stored value this device cannot take (will not open,
 * plain, or another key's)" on every start, and every save refused). Three different causes in one message cannot be
 * told apart from a log; and the kept list is a stand-in the live list repaints, so refusing every save over it only
 * costs the person the first paint on every start.
 *   (a) the strict read's warning names its branch: will not open · plain refused · bound to another key;
 *   (b) the kept circles list (one store, both shells) may be written over when what it holds cannot be taken.
 * Every other strict store keeps a value it cannot take, as before.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { groupKeyStrategy } from '@onderling/pod-client';
import { setShellContentSeal, sealedKeyValue } from '../../src/v2/localStoreSeal.js';
import { contentSealStrategy } from '../../src/v2/contentAtRest.js';
import { keptCirclesStorage } from '../../src/v2/keptPicture.js';

afterEach(() => { setShellContentSeal(null); vi.restoreAllMocks(); });

function memVault() {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? m.get(k) : null), set: async (k, v) => { m.set(k, v); } };
}
function memStorage(entries = {}) {
  const m = new Map(Object.entries(entries));
  return { getItem: async (k) => (m.has(k) ? m.get(k) : null), setItem: async (k, v) => { m.set(k, String(v)); }, removeItem: async (k) => { m.delete(k); }, _m: m };
}
const otherDeviceKey = groupKeyStrategy({ groupKey: Buffer.from(new Uint8Array(32).fill(9)).toString('base64url') });

describe('the strict read says why it did not take a value', () => {
  const warned = () => { const spy = vi.spyOn(console, 'warn').mockImplementation(() => {}); return () => spy.mock.calls.map((c) => String(c[0])).join('\n'); };

  it('another device\'s content key: "will not open"', async () => {
    await contentSealStrategy(memVault()).then(setShellContentSeal);
    const lines = warned();
    const storage = memStorage({ k1: otherDeviceKey.seal('hello') });
    expect(await sealedKeyValue(storage, { name: 'a test store', strict: true }).getItem('k1')).toBeNull();
    expect(lines()).toMatch(/a test store: .*will not open/);
    expect(lines(), 'only the one cause').not.toMatch(/plain refused|bound to another key/);
  });

  it('a plain value on a device that refuses plain: "plain refused"', async () => {
    await contentSealStrategy(memVault()).then(setShellContentSeal);
    const lines = warned();
    const storage = memStorage({ k1: 'planted' });
    expect(await sealedKeyValue(storage, { name: 'a test store', strict: true }).getItem('k1')).toBeNull();
    expect(lines()).toMatch(/a test store: .*plain refused/);
  });

  it('a value sealed here but bound to another storage key: "bound to another key"', async () => {
    const s = await contentSealStrategy(memVault()); setShellContentSeal(s);
    const writer = memStorage();
    await sealedKeyValue(writer, { name: 'a test store', strict: true }).setItem('elsewhere', 'mine');
    const lines = warned();
    const storage = memStorage({ k1: writer._m.get('elsewhere') });
    expect(await sealedKeyValue(storage, { name: 'a test store', strict: true }).getItem('k1')).toBeNull();
    expect(lines()).toMatch(/a test store: .*bound to another key/);
  });
});

describe('the kept circles list may be written over; other strict stores keep what they cannot take', () => {
  it('the kept list: a value it cannot take is replaced at the next save, and reads back', async () => {
    await contentSealStrategy(memVault()).then(setShellContentSeal);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memStorage({ kept: otherDeviceKey.seal('[]') });
    const kv = keptCirclesStorage(storage);
    expect(await kv.getItem('kept')).toBeNull();
    await kv.setItem('kept', '[{"id":"c1"}]');
    expect(await kv.getItem('kept')).toBe('[{"id":"c1"}]');
  });

  it('any other strict store still refuses to write over a value it cannot take', async () => {
    await contentSealStrategy(memVault()).then(setShellContentSeal);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sealedElsewhere = otherDeviceKey.seal('[]');
    const storage = memStorage({ k1: sealedElsewhere });
    const kv = sealedKeyValue(storage, { name: 'a test store', strict: true });
    expect(await kv.getItem('k1')).toBeNull();
    await expect(kv.setItem('k1', 'new')).rejects.toThrow();
    expect(storage._m.get('k1')).toBe(sealedElsewhere);
  });
});
