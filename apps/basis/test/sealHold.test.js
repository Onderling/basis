/**
 * THE SEAL HOLD AFTER AN ADDRESS MOVE (sealHold.js), by its parts: the record the agent keeps, the question the
 * strategy wrapper asks at every seal, and the wrapper's answer. The walk through a real re-key over a relay is
 * fullDeviceRekey.relay.test.js ("the seal hold").
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createSealHold, heldNow, highestKeyVersion } from '../src/v2/sealHold.js';
import { wrapStrategyWithKeyEventFold, SEALED_KEY_NOT_READY } from '../src/v2/keyEventStore.js';

describe('the seal hold', () => {
  it('a circle this device never moved in is not held', () => {
    const hold = createSealHold();
    expect(hold.heldAbove('c')).toBeNull();
    expect(heldNow({ above: hold.heldAbove('c'), events: [{ version: 1 }] })).toBe(false);
  });

  it('held from the move until the store shows a NEWER version; the same version issued again does not lift it', async () => {
    const hold = createSealHold();
    expect(await hold.hold('c', 1)).toBe(true);
    expect(heldNow({ above: hold.heldAbove('c'), events: [] }), 'an empty store').toBe(true);
    expect(heldNow({ above: hold.heldAbove('c'), events: [{ version: 1 }, { version: 1 }] }), 'the first version, granted again to the new address').toBe(true);
    expect(heldNow({ above: hold.heldAbove('c'), events: [{ version: 1 }, { version: 2 }] }), 'the rotation').toBe(false);
  });

  it('a hold never goes down, and a circle without a key chain is not held', async () => {
    const hold = createSealHold();
    expect(await hold.hold('c', 0), 'no key chain at the move').toBe(false);
    expect(hold.heldAbove('c')).toBeNull();
    await hold.hold('c', 3);
    expect(await hold.hold('c', 2)).toBe(false);
    expect(hold.heldAbove('c')).toBe(3);
  });

  it('a restart inside the hold stays held: the record is kept in the vault', async () => {
    const vault = new VaultMemory();
    await createSealHold({ vault }).hold('c', 2);
    const again = createSealHold({ vault });
    expect(again.heldAbove('c'), 'before the record is read').toBeNull();
    await again.load();
    expect(again.heldAbove('c')).toBe(2);
  });

  it('highestKeyVersion reads only whole versions', () => {
    expect(highestKeyVersion([{ version: 1 }, { version: '3' }, { version: 2.5 }, {}, null])).toBe(3);
    expect(highestKeyVersion(null)).toBe(0);
  });
});

describe('the strategy wrapper asks the hold at every seal', () => {
  const inner = { seal: (t) => `sealed:${t}`, open: (t) => String(t).replace(/^sealed:/, '') };

  it('a held circle refuses the seal as a circle with no key yet does; it still opens', () => {
    const events = [{ version: 1 }];
    let above = null;
    const strat = wrapStrategyWithKeyEventFold(inner, { listEvents: () => events, groupId: 'c', privateKey: 'k', heldAbove: () => above });
    expect(strat.seal('a')).toBe('sealed:a');
    above = 1;   // the address moved AFTER this strategy was built: a kept strategy is held too
    expect(() => strat.seal('b')).toThrow(SEALED_KEY_NOT_READY);
    expect(strat.open('sealed:a')).toBe('a');
    events.push({ version: 2 });
    expect(strat.seal('c')).toBe('sealed:c');
  });

  it('without a hold reader the seal is the inner one', () => {
    const strat = wrapStrategyWithKeyEventFold(inner, { listEvents: () => [], groupId: 'c', privateKey: 'k' });
    expect(strat.seal('a')).toBe('sealed:a');
  });
});
