/**
 * WHAT A HOST CAN DO TO THE PERSON'S OWN COPIES ON THEIR POD: change bytes, nothing more. The design says a tampered copy
 * "can only fail to verify" (historyMirror.js; the registry carrier's probe). These two walks change bytes on the pod and
 * say what the restoring device does with them (the safety check Frits asked for, 2026-11-30).
 *
 *   1. A corrupted batch of the HISTORY MIRROR: the restore does not open it, nothing of it lands, and the restore
 *      goes on with the batches that do open.
 *   2. A tampered REGISTRY COPY: the device does not take it in (no circle from it), stays on its own local registry,
 *      and does not overwrite the pod's copy with its own.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createHistoryPodMedium } from '../src/v2/historyMirror.js';
import { createRegistryPodMedium } from '../src/v2/registryCarrier.js';
import { EventLog } from '../src/eventLog.js';
import { memoryDataSource } from '@onderling/item-store';

function memoryPodSource(store) {
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  return {
    store,
    async read(uri) { if (!store.has(uri)) throw notFound(); return { content: store.get(uri) }; },
    async write(uri, content) { store.set(uri, String(content)); return {}; },
    async delete(uri) { store.delete(uri); },
    async list(prefix) { return { entries: [...store.keys()].filter((k) => !prefix || k.startsWith(prefix)) }; },
  };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Change bytes inside a stored value without touching its length or JSON shape: flip characters in its longest string. */
function tamper(text) {
  const s = String(text);
  const sealed = /^([a-z0-9]+:)([A-Za-z0-9_-]+=*)$/.test(s);
  let best = null;
  if (!sealed) for (const m of s.matchAll(/"([A-Za-z0-9+/=_-]{40,})"/g)) if (!best || m[1].length > best.length) best = m[1];
  // a SEALED envelope (`fp1:` + base64url JSON): change the CIPHERTEXT itself, the field the seal must authenticate
  const env = /^([a-z0-9]+:)([A-Za-z0-9_-]+=*)$/.exec(s);
  if (env) {
    const inner = JSON.parse(Buffer.from(env[2], 'base64url').toString('utf8'));
    // the body's ciphertext when there is one (`body.c`), else the longest string field
    const holder = (inner.body && typeof inner.body.c === 'string') ? inner.body : inner;
    const field = holder === inner.body ? 'c' : Object.entries(inner).filter(([, v]) => typeof v === 'string').sort((a, b) => b[1].length - a[1].length)[0][0];
    const v = holder[field]; const at = Math.floor(v.length / 2);
    holder[field] = v.slice(0, at) + (v[at] === 'A' ? 'B' : 'A') + v.slice(at + 1);
    tamper.lastField = `${holder === inner.body ? 'body.' : ''}${field} (fields: ${Object.keys(inner).join(',')})`;
    return env[1] + Buffer.from(JSON.stringify(inner), 'utf8').toString('base64url');
  }
  if (!best) {
    // not JSON (a sealed blob): flip one character in the MIDDLE, never the last (base64's tail can be padding or
    // unused bits, which decode to the same bytes: a "tamper" that changes nothing)
    const at = Math.floor(s.length / 2);
    return s.slice(0, at) + (s[at] === 'A' ? 'B' : 'A') + s.slice(at + 1);
  }
  const mid = Math.floor(best.length / 2);
  const flipped = best.slice(0, mid) + (best[mid] === 'A' ? 'B' : 'A') + best.slice(mid + 1);
  return s.replace(best, flipped);
}

describe('a host that changes bytes in the person\'s own pod copies gets nothing taken in', () => {
  it('a corrupted history batch: not opened, nothing of it lands, the restore goes on with the rest', async () => {
    const podMap = new Map();
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const settings = memoryDataSource();
    const boot = (deviceLog) => createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ...vaults, registryBackend: createMemoryBackend(), deviceLog, settingsDataSource: settings,
      provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: memoryPodSource(podMap), strategy }),
    });
    const logA = new EventLog({ initial: [], muted: [] });
    const A = await boot(logA);
    await A.callSkill('params', 'set-param', { key: 'history.mirror', value: true });
    // two flushes, so there are two batches: one to corrupt, one that must still land
    await A.callSkill('pinboard', 'createGroupV2', { groupId: 'kring-een', name: 'Een', rules: { text: 'Een' }, handle: 'anna' });
    await wait(2_600);
    await A.callSkill('pinboard', 'createGroupV2', { groupId: 'kring-twee', name: 'Twee', rules: { text: 'Twee' }, handle: 'anna' });
    await wait(2_600);
    await A.shutdown?.();
    const batches = [...podMap.keys()].filter((k) => /\/batch-\d+\.json$/.test(k)).sort();
    expect(batches.length, `the walk needs two batches to corrupt one: ${batches.join(', ')}`).toBeGreaterThanOrEqual(2);
    // THE CONTROL: from the untouched mirror, a fresh log gets every entry back (so "fewer" below is the refusal, not timing)
    const logC = new EventLog({ initial: [], muted: [] });
    const C = await boot(logC);
    await wait(2_500);
    const controlIds = new Set(logC.query().map((e) => e.id));
    const controlLanded = logA.query().filter((e) => controlIds.has(e.id)).length;
    await C.shutdown?.();
    console.info('[tamper] history control (untouched): landed', controlLanded, 'of', logA.query().length);
    expect(controlLanded, 'the control failed: an untouched mirror did not bring everything back').toBe(logA.query().length);
    // the control device mirrored its own lane: keep only the old phone's batches for the tampered restore
    for (const k of [...podMap.keys()]) if (/\/batch-\d+\.json$/.test(k) && !batches.includes(k)) podMap.delete(k);

    const victim = batches[batches.length - 1];
    podMap.set(victim, tamper(podMap.get(victim)));

    const logB = new EventLog({ initial: [], muted: [] });
    let err = null; let B = null;
    try { B = await boot(logB); } catch (e) { err = e; }
    expect(err?.message ?? null, 'the restore crashed on a corrupted batch').toBe(null);
    await wait(2_500);
    const ids = new Set(logB.query().map((e) => e.id));
    const fromA = logA.query();
    const landed = fromA.filter((e) => ids.has(e.id)).length;
    console.info('[tamper] history: batches', batches.length, '· corrupted', victim.split('/').slice(-1)[0], '· entries on A', fromA.length, '· landed on B', landed);
    expect(landed, 'nothing landed: the corrupted batch took the good ones with it').toBeGreaterThan(0);
    expect(landed, 'everything landed: the corrupted batch was taken in as if whole').toBeLessThan(fromA.length);
    await B?.shutdown?.();
  }, 60_000);

  it('a tampered registry copy: not taken in, the device stays on its own registry, the pod copy is not overwritten', async () => {
    const podMap = new Map();
    const pod = memoryPodSource(podMap);
    const boot = (vaults) => createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false,
      ownerRootVault: vaults.owner, chatVault: vaults.chat, registryBackend: createMemoryBackend(),
      provisionRegistryMedium: async (strategy) => createRegistryPodMedium({ podSource: pod, strategy }),
    });
    // A NEW PHONE with nothing but the phrase: fresh vaults, the phrase restored, then the start the restore asks for.
    // Nothing local can hold the circle, so whatever comes in came from the pod copy.
    const restoredPhone = async (phrase) => {
      const vaults = { owner: new VaultMemory(), chat: new VaultMemory() };
      const pre = await boot(vaults);
      expect((await pre.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase }))?.ok).toBe(true);
      await pre.shutdown?.();
      return boot(vaults);
    };
    const circlesOf = async (agent) => Object.keys((await agent.callSkill('agents', 'getProfileProperties', { id: 'default' }))?.properties?.circleMemberships?.value ?? {});

    const old = await boot({ owner: new VaultMemory(), chat: new VaultMemory() });
    await old.callSkill('pinboard', 'createGroupV2', { groupId: 'kring-echt', name: 'Echt', rules: { text: 'Echt' } });
    await old.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: 'kring-echt', handle: 'anna', address: 'relay:anna-echt' });
    const phrase = (await old.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    await old.shutdown?.();
    expect(podMap.size, 'the old phone wrote no registry copy to the pod').toBeGreaterThan(0);
    const good = new Map(podMap);

    // THE CONTROL: from the untouched copy, a new phone gets the circle (the path is real)
    const control = await restoredPhone(phrase);
    await control.callSkill('household', 'podSessionReady', {});
    const controlCircles = await circlesOf(control);
    await control.shutdown?.();
    console.info('[tamper] registry control (untouched copy): circles', controlCircles.join(','));
    expect(controlCircles, 'the control failed: an untouched copy brought nothing back, so this walk measures nothing').toContain('kring-echt');

    // THE TAMPER: the untouched copy back, then one character of its sealed ciphertext changed
    podMap.clear();
    for (const [k, v] of good) { const t = tamper(v); console.info('[tamper] changed', k, t !== v, '· field', tamper.lastField ?? 'outer text'); podMap.set(k, t); }
    const tampered = new Map(podMap);

    let err = null; let phone = null;
    try { phone = await restoredPhone(phrase); } catch (e) { err = e; }
    expect(err?.message ?? null, 'the start crashed on a tampered registry copy').toBe(null);
    const door = await phone.callSkill('household', 'podSessionReady', {});
    const circles = await circlesOf(phone);
    const overwritten = [...tampered.keys()].filter((k) => podMap.get(k) !== tampered.get(k));
    console.info('[tamper] registry: door', JSON.stringify(door), '· circles taken in', circles.join(',') || 'none', '· pod copies rewritten', overwritten.length);
    expect(circles, 'a circle came in from a tampered copy').not.toContain('kring-echt');
    expect(door?.mode, 'the device mirrors a copy it could not open').not.toBe('cache');
    expect(overwritten, 'the device wrote its own registry over the pod copy it could not open').toEqual([]);
    await phone.shutdown?.();
  }, 90_000);
});
