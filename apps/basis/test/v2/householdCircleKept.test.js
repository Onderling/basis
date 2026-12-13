/**
 * THE HOUSEHOLD'S KEPT FOUNDING (householdBotStore.js `householdCircleOf`): the bot's vault holds the facts its first boot
 * minted the household's id from. Kept facts that do not hold again (another founder, facts that no longer give the id)
 * are never minted over in silence: the boot says which id it leaves behind, and why.
 */
import { describe, it, expect, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createFoundingFacts } from '../../src/v2/foundingFacts.js';
import { householdCircleOf, HOUSEHOLD_CIRCLE_VAULT_KEY } from '../../src/v2/householdBotStore.js';

const AUTHORITY = 'A'.repeat(43);
const FOUNDER = 'F'.repeat(43);
const KEY = { version: 1, pubKey: 'P'.repeat(43) };
const self = { founder: FOUNDER, authority: AUTHORITY, personKey: KEY };

describe('the household\'s kept founding', () => {
  it('held again: the same id, nothing said', async () => {
    const vault = new VaultMemory();
    const logger = { warn: vi.fn() };
    const first = await householdCircleOf({ vault, foundings: createFoundingFacts({ landed: () => [] }), ...self, logger });
    const again = await householdCircleOf({ vault, foundings: createFoundingFacts({ landed: () => [] }), ...self, logger });
    expect(again).toEqual({ ok: true, circleId: first.circleId, minted: false });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('kept facts that do not hold again: a new id, and the boot names the one it leaves behind and why', async () => {
    const vault = new VaultMemory();
    const first = await householdCircleOf({ vault, foundings: createFoundingFacts({ landed: () => [] }), ...self });
    const kept = JSON.parse(await vault.get(HOUSEHOLD_CIRCLE_VAULT_KEY));
    await vault.set(HOUSEHOLD_CIRCLE_VAULT_KEY, JSON.stringify({ ...kept, nonce: 'not-the-nonce' }));
    const logger = { warn: vi.fn() };
    const next = await householdCircleOf({ vault, foundings: createFoundingFacts({ landed: () => [] }), ...self, logger });
    expect(next.minted).toBe(true);
    expect(next.circleId).not.toBe(first.circleId);
    const said = logger.warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(said, 'the old id is named').toContain(first.circleId);
    expect(said, 'and why').toMatch(/do not give its id/);
  });

  it('kept for another founder: said too, with the old id', async () => {
    const vault = new VaultMemory();
    const first = await householdCircleOf({ vault, foundings: createFoundingFacts({ landed: () => [] }), ...self });
    const logger = { warn: vi.fn() };
    await householdCircleOf({ vault, foundings: createFoundingFacts({ landed: () => [] }), ...self, founder: 'G'.repeat(43), logger });
    const said = logger.warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(said).toContain(first.circleId);
    expect(said).toMatch(/another founder/);
  });
});
