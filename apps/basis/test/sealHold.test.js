/**
 * THE SEAL HOLD AFTER AN ADDRESS MOVE (sealHold.js), by its parts: the record the agent keeps, the question the
 * strategy wrapper asks at every seal, and the wrapper's answer. The walk through a real re-key over a relay is
 * fullDeviceRekey.relay.test.js ("the seal hold").
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createSealHold, heldNow, highestKeyVersion, highestVersionHeldBy } from '../src/v2/sealHold.js';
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

  it('a hold around a move that did NOT happen is taken back: the move answered false', async () => {
    const vault = new VaultMemory();
    const hold = createSealHold({ vault });
    await hold.hold('earlier', 2);   // from a move that did happen, before
    const moved = await hold.heldMove([{ circleId: 'c', version: 1 }, { circleId: 'earlier', version: 4 }, { circleId: 'no-chain', version: 0 }], async () => false);
    expect(moved).toBe(false);
    expect(hold.heldAbove('c'), 'held for good by a move that never happened').toBeNull();
    expect(hold.heldAbove('earlier'), 'the earlier hold was not put back').toBe(2);
    const again = createSealHold({ vault }); await again.load();
    expect([again.heldAbove('c'), again.heldAbove('earlier')], 'the kept record still holds the move that never happened').toEqual([null, 2]);
  });

  it('a hold around a move that THREW (its vault write failed) is taken back, and the throw is passed on', async () => {
    const hold = createSealHold();
    await expect(hold.heldMove([{ circleId: 'c', version: 1 }], async () => { throw new Error('vault'); })).rejects.toThrow('vault');
    expect(hold.heldAbove('c')).toBeNull();
  });

  it('a hold around a move that happened stands, set BEFORE the move ran', async () => {
    const hold = createSealHold();
    let seenInMove = null;
    expect(await hold.heldMove([{ circleId: 'c', version: 1 }], async () => { seenInMove = hold.heldAbove('c'); return true; })).toBe(true);
    expect(seenInMove, 'the move ran before the hold stood').toBe(1);
    expect(hold.heldAbove('c')).toBe(1);
  });

  it('the hold\'s number is the highest version that names the address being left, not the highest stored', () => {
    const events = [{ version: 1, recipients: ['old', 'bea'] }, { version: 1, recipients: ['old', 'bea', 'new'] }, { version: 2, recipients: ['bea', 'new'] }];
    expect(highestVersionHeldBy(events, 'old')).toBe(1);
    expect(highestVersionHeldBy(events, 'new')).toBe(2);
    expect(highestVersionHeldBy(events, 'nobody')).toBe(0);
    expect(highestVersionHeldBy(events, null)).toBe(0);
    expect(highestVersionHeldBy([{ version: 3 }], 'old'), 'an event without recipients names nobody').toBe(0);
    // a rotation stored BEFORE the move ends the hold at once: held above 1, the store shows 2
    expect(heldNow({ above: highestVersionHeldBy(events, 'old'), events })).toBe(false);
  });

  it('the address a circle left is kept with its hold, across a restart, and taken back with a move that did not happen', async () => {
    const vault = new VaultMemory();
    const first = createSealHold({ vault });
    await first.heldMove([{ circleId: 'c', version: 1, left: 'old-address' }, { circleId: 'd', version: 3, left: null }], async () => true);
    const again = createSealHold({ vault });
    await again.load();
    expect(again.circles().sort()).toEqual(['c', 'd']);
    expect(again.leftIn('c')).toEqual(['old-address']);
    expect(again.leftIn('d')).toEqual([]);
    await again.heldMove([{ circleId: 'e', version: 1, left: 'never-left' }], async () => false);
    expect(again.heldAbove('e')).toBeNull();
    expect(again.leftIn('e')).toEqual([]);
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

  it('a seal the hold refused is told to whoever tries the rotation again, once per refused seal, and never on a seal that went through', () => {
    const events = [{ version: 1 }];
    let above = 1; let told = 0;
    const strat = wrapStrategyWithKeyEventFold(inner, { listEvents: () => events, groupId: 'c', privateKey: 'k', heldAbove: () => above, onRefused: () => { told += 1; throw new Error('a listener that throws does not change the refusal'); } });
    expect(() => strat.seal('a')).toThrow(SEALED_KEY_NOT_READY);
    expect(told).toBe(1);
    events.push({ version: 2 });
    expect(strat.seal('b')).toBe('sealed:b');
    expect(told).toBe(1);
  });

  it('without a hold reader the seal is the inner one', () => {
    const strat = wrapStrategyWithKeyEventFold(inner, { listEvents: () => [], groupId: 'c', privateKey: 'k' });
    expect(strat.seal('a')).toBe('sealed:a');
  });
});
