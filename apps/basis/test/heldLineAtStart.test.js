/**
 * A LINE THE RESTORE'S HOLD KEPT, and the app closed between the hold's lift and the signing: nothing is left to answer, so
 * the next start signs and sends it. Otherwise its bubble would say "it goes by itself" for ever.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { EventLog } from '../src/eventLog.js';

describe('a start with a kept line and no hold', () => {
  it('signs the line', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    deviceLog.append({ id: 'm1', type: 'chat-message', ts: Date.now(), actor: 'me', payload: { circleId: 'huis', text: 'hoi', heldFor: 'circle-history' } });
    const a = await createRealHouseholdAgent({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog });
    expect(a.restoreHoldStatus().held).toBe(false);
    const line = () => deviceLog.query({}).find((e) => e.id === 'm1').payload;
    await expect.poll(() => line().statement?.body?.subject ?? null, { timeout: 5_000 }).toBe('m1');
    expect(line().heldFor).toBeUndefined();
  });
});
