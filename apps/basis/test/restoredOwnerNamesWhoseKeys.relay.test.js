/**
 * AN OWNER OF A SEALED CIRCLE ON A POD WHO RESTORES ON A NEW PHONE can still put a member out with every device. The
 * recovery file brings the circle and its members back; whose key is whose was noted on the lost phone only. The key
 * file is on the pod, so every key in it is there and un-noted. The owner's round notes the ones a member's current
 * person key vouches for, and the removal takes them all.
 *
 * A real restore, over a relay: the file, the phrase, the import, the catch-up; a fresh vault; the producer, its seed
 * and its round composed as the web shell does.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { memberSealingPubKey, until } from './support/pairRealAgents.js';
import { restoredOwnerCircle, openSealed } from './support/restoredOwner.js';

describe('an owner restored on a new phone, the key file on the pod', () => {
  let c; let bea; let cor; let again; let G; let sealed; let beaKeys;
  const file = () => sealed.controlAgent.keyStore.read();

  beforeAll(async () => {
    c = await restoredOwnerCircle();
    ({ bea, cor, again, G, beaKeys } = c);
    sealed = await openSealed(again, G, { vault: new VaultMemory(), pod: c.pod });
  }, 120_000);
  afterAll(() => c?.close());

  it('after opening the circle the owner knows whose the keys in the file are', async () => {
    expect(beaKeys.map((k) => sealed.keyHolders.of(k))).toEqual([bea.pubKey, bea.pubKey]);
    expect((await file()).version, 'and no key was made or rotated for it').toBe(1);
  });

  it('removing her takes both her devices out, in one rotation; the member who stays keeps the key', async () => {
    const r = await again.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: bea.pubKey });
    expect(r, 'the removal was signed, not held').toMatchObject({ revoked: true, told: true });
    const held = async () => { const f = await file(); return beaKeys.filter((k) => f.recipients.includes(k)).length; };
    expect(await until(async () => ((await held()) === 0 ? true : null), { timeout: 8_000, step: 100 }), `${await held()} of her 2 keys still in the file`).toBe(true);
    expect((await file()).version).toBe(2);
    expect((await file()).recipients).toContain(memberSealingPubKey(cor, G));
  }, 30_000);
});
