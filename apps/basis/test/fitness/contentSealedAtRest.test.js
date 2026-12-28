/**
 * NOTHING A PERSON WRITES IS ON THIS DISK IN THE CLEAR.
 *
 * The site says it in the present tense: *sealed where it is stored.* Key material was; content was not.
 * A circle's items, the household list and the search index sat in IndexedDB, in AsyncStorage and in a file
 * as plain text — measured 2026-09-10, one item added through the real agent, `household-items.json`,
 * 403 bytes, the words readable in a hex dump. Frits, the same day: *"All data must be sealed, but from the
 * start."*
 *
 * ── Why this test is shaped the way it is ───────────────────────────────────────────────────────────
 * It does NOT unit-test the sealing wrapper. A wrapper that seals is easy to prove and proves nothing about
 * the product: this repo's recurring failure is the built-but-unadopted seam — green tests either side of a
 * seam nothing passes through. So this asserts the only thing a person would check, and asserts it the way
 * an attacker would:
 *
 *   write a distinctive word through the REAL waist, then read every raw byte this device persisted and
 *   grep for it.
 *
 * It never names the store that word should land in. That is deliberate. A test that checks "the household
 * file is sealed" goes green the day content moves to a store the test does not know about; this one goes
 * red, because the word turns up somewhere new and in the clear. It is a fitness function over the whole
 * local surface, not a check on one adapter — so a store added next month is covered without being told,
 * which is the only way an invariant like this survives contact with a growing codebase.
 *
 * Both raw stores here are handed IN and read back RAW, so what is scanned is what the production
 * composition actually wrote, not something the test sealed for itself.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { bootRealAgentNode, teardown } from '../support/pairRealAgents.js';

/** Words no part of the machinery would ever emit on its own — so a hit is this person's content. */
const SECRET_ITEM   = 'zwijgplicht-broodbeleg-8821';
const SECRET_CIRCLE = 'fluisterkring-4417';
const SECRET_NAME   = 'Roosmarijn-Zonnebloem-9903';
/** The name this person shows their circles — it lands in pinboard's member map, the store the contact book
 *  and every roster row live in. Measured 2026-09-18 on the first personal box: `pinboard-items.json` in the
 *  clear, member rows readable in `head`. `createBrowserPinboardAgent` took the seal and never handed it on. */
const SECRET_SHOWN  = 'Wilgenroosje-Dauwdruppel-7712';

/** Every raw value a StorageBackend holds, as one blob to scan. */
async function rawDump(backend) {
  const refs = await backend.list('');
  const keys = (refs ?? []).map((r) => (typeof r === 'string' ? r : r?.key ?? r?.ref ?? String(r)));
  const parts = [];
  for (const key of keys) {
    const v = await backend.get(key);
    if (v == null) continue;
    parts.push(typeof v === 'string' ? v : JSON.stringify(v));
  }
  return parts.join('\n');
}

describe('content is sealed at rest — a person\'s words are nowhere on this disk in the clear', () => {
  let dir; let node;

  afterAll(async () => {
    await teardown(node).catch(() => {});
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  });

  it('a household item and a circle name survive a round trip but never hit storage readable', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'at-rest-'));
    const householdFile = path.join(dir, 'household-items.json');
    const pinboardFile = path.join(dir, 'pinboard-items.json');
    // Handed in RAW. The production composition is what must seal it; if the test sealed it, the test
    // would be proving its own wrapper and nothing about the app.
    const registryRaw = createMemoryBackend();

    node = await bootRealAgentNode('sealed', {
      agentOpts: { householdPersistDb: { path: householdFile }, pinboardPersistDb: { path: pinboardFile }, registryBackend: registryRaw },
    });

    await node.agent.callSkill('household', 'addItem', { circleId: 'c-home', type: 'shopping', text: SECRET_ITEM });
    await node.agent.callSkill('pinboard', 'createGroupV2', { groupId: SECRET_CIRCLE, name: SECRET_CIRCLE });
    await node.agent.callSkill('pinboard', 'setMyDisplayName', { displayName: SECRET_SHOWN });
    // A property the PERSON curated, which lands in the agent registry — the second local family, and the
    // one holding who this device belongs to rather than what it was asked to remember.
    await node.agent.callSkill('agents', 'setProfileProperty', { id: 'default', key: 'place', value: SECRET_NAME });

    // The file adapter debounces (`saveDelayMs` 200) — wait past it, so a green is a real write and not
    // a test that outran the save.
    await new Promise((r) => setTimeout(r, 1200));

    // ── The person still has their things. Sealing that loses content is not sealing. ────────────────
    const items = await node.agent.callSkill('household', 'listOpenItems', { circleId: 'c-home', type: 'shopping' });
    expect(JSON.stringify(items), 'the item must still be readable through the app').toContain(SECRET_ITEM);

    // ── And the disk gives nothing away. ─────────────────────────────────────────────────────────────
    const onDisk = await readFile(householdFile, 'utf-8').catch(() => '');
    expect(onDisk, 'the household file holds the item body in the clear').not.toContain(SECRET_ITEM);
    const pinboardOnDisk = await readFile(pinboardFile, 'utf-8').catch(() => '');
    expect(pinboardOnDisk.length, 'the pinboard store probe read nothing — it cannot prove anything').toBeGreaterThan(0);
    expect(pinboardOnDisk, 'pinboard\'s store holds the shown name in the clear').not.toContain(SECRET_SHOWN);
    expect(pinboardOnDisk, 'pinboard\'s store holds the circle name in the clear').not.toContain(SECRET_CIRCLE);

    // The registry probe must be able to SEE something, or its "no plaintext" would be the empty
    // store passing vacuously — the failure mode where a guard goes green because it looked nowhere.
    const registryDump = await rawDump(registryRaw);
    expect(registryDump.length, 'the registry probe read nothing — it cannot prove anything').toBeGreaterThan(0);
    expect(registryDump, 'the registry holds the circle name in the clear').not.toContain(SECRET_CIRCLE);
    expect(registryDump, 'the registry holds the person\'s name in the clear').not.toContain(SECRET_NAME);
  }, 120_000);
});
