/**
 * A LOST PHONE THAT WAS RETIRED STAYS OUT OF THE CIRCLE'S KEY. The owner restores on a new phone and retires the old
 * one, which takes its address key out. The next removal of somebody else gave that key back, from the member list the
 * new phone's control agent was built with.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { memberSealingPubKey, until } from './support/pairRealAgents.js';
import { restoredOwnerCircle, openSealed, newPod } from './support/restoredOwner.js';

describe('the lost phone of a restored owner', () => {
  for (const withPod of [false, true]) it(`does not get the key back when another member is put out (${withPod ? 'a pod' : 'no pod'})`, async () => {
    let phrase; let lost;
    const c = await restoredOwnerCircle({ others: ['dan'], beforeLoss: async ({ anna, G }) => {
      phrase = (await anna.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic; lost = memberSealingPubKey(anna, G);
    } });
    try {
      const { G, again, bea, dan } = c;
      const p = await openSealed(again, G, { vault: new VaultMemory(), pod: withPod ? c.pod : newPod() });
      const file = () => p.controlAgent.keyStore.read();
      expect((await file()).recipients, 'the lost phone holds the key before').toContain(lost);
      expect(await again.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase })).toMatchObject({ ok: true });
      expect(await until(async () => ((await file()).recipients.includes(lost) ? null : true), { timeout: 20_000, step: 100 }), 'the retire takes it out').toBe(true);
      const { version } = await file();
      expect(await again.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: bea.pubKey })).toMatchObject({ revoked: true });
      expect(await until(async () => ((await file()).version > version ? true : null), { timeout: 20_000, step: 100 })).toBe(true);
      const { recipients } = await file();
      expect(recipients, 'the lost phone has it again').not.toContain(lost);
      expect(recipients).toEqual(expect.arrayContaining([memberSealingPubKey(dan, G), memberSealingPubKey(again, G)]));
    } finally { await c.close(); }
  }, 120_000);
});
