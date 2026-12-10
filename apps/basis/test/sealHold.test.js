/**
 * THE SEAL HOLD AFTER AN ADDRESS MOVE (sealHold.js), by its parts: the record the agent keeps, the question the
 * strategy wrapper asks at every seal, and the wrapper's answer. The walk through a real re-key over a relay is
 * fullDeviceRekey.relay.test.js ("the seal hold").
 */
import { KEY_EVENT_KIND } from '@onderling/pod-client';
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createSealHold, heldNow, highestKeyVersion, highestVersionHeldBy } from '../src/v2/sealHold.js';
import { wrapStrategyWithKeyEventFold, SEALED_KEY_NOT_READY, SEALED_KEY_OUTDATED, sealWithNewest, createKeyEventStore } from '../src/v2/keyEventStore.js';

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
    // the hold is over, and this strategy was built before version 2: it refuses as OUTDATED, one built now seals
    expect(() => strat.seal('c')).toThrow(SEALED_KEY_OUTDATED);
    const fresh = wrapStrategyWithKeyEventFold(inner, { listEvents: () => events, groupId: 'c', privateKey: 'k', heldAbove: () => above });
    expect(fresh.seal('c')).toBe('sealed:c');
  });

  it('a kept strategy refuses once the store shows a newer version; sealWithNewest builds once more and seals, and passes a second refusal on', async () => {
    const events = [{ version: 1 }];
    const build = () => wrapStrategyWithKeyEventFold(inner, { listEvents: () => events, groupId: 'c', privateKey: 'k' });
    const kept = build();
    expect(await sealWithNewest(kept, 'a', build)).toBe('sealed:a');
    events.push({ version: 2 });
    expect(() => kept.seal('b')).toThrow(SEALED_KEY_OUTDATED);
    let rebuilt = 0;
    expect(await sealWithNewest(kept, 'b', () => { rebuilt += 1; return build(); })).toBe('sealed:b');
    expect(rebuilt).toBe(1);
    // a getter that hands the same kept strategy back: refused again, passed on, no loop
    await expect(sealWithNewest(kept, 'c', () => { rebuilt += 1; return kept; })).rejects.toThrow(SEALED_KEY_OUTDATED);
    expect(rebuilt).toBe(2);
    // no strategy on the rebuild: answered as a circle with no key yet
    await expect(sealWithNewest(kept, 'd', () => null)).rejects.toThrow(SEALED_KEY_NOT_READY);
    // another refusal (the hold) is not a reason to rebuild
    const held = wrapStrategyWithKeyEventFold(inner, { listEvents: () => events, groupId: 'c', privateKey: 'k', heldAbove: () => 2 });
    await expect(sealWithNewest(held, 'e', () => { rebuilt += 1; return build(); })).rejects.toThrow(SEALED_KEY_NOT_READY);
    expect(rebuilt).toBe(2);
  });

  it('the key store tells when a circle\'s highest version goes up, by a recorded event and by the lane\'s refresh, and only then', () => {
    const store = createKeyEventStore();
    const told = [];
    store.onNewerVersion((c, v) => told.push(`${c}:${v}`));
    const ev = (version, tag = 'a') => ({ kind: KEY_EVENT_KIND, sealed: `s${version}${tag}`, version, groupId: 'c', recipients: [tag] });
    store.record('c', ev(1));
    store.record('c', ev(1, 'b'));          // the same version issued again: not newer
    store.replaceCircle('c', [ev(1)]);      // a refresh that shows the same top: not newer
    store.replaceCircle('c', [ev(1), ev(2)]);
    store.record('d', ev(1));
    expect(told).toEqual(['c:1', 'c:2', 'd:1']);
  });

  it('a seal the hold refused is told to whoever tries the rotation again, once per refused seal, and never on a seal that went through', () => {
    const events = [{ version: 1 }];
    let above = 1; let told = 0;
    const strat = wrapStrategyWithKeyEventFold(inner, { listEvents: () => events, groupId: 'c', privateKey: 'k', heldAbove: () => above, onRefused: () => { told += 1; throw new Error('a listener that throws does not change the refusal'); } });
    expect(() => strat.seal('a')).toThrow(SEALED_KEY_NOT_READY);
    expect(told).toBe(1);
    events.push({ version: 2 });
    // the newer version ended the hold; the KEPT strategy is outdated by it (not told: that is not the hold's refusal),
    // and one built now seals
    expect(() => strat.seal('b')).toThrow(SEALED_KEY_OUTDATED);
    expect(wrapStrategyWithKeyEventFold(inner, { listEvents: () => events, groupId: 'c', privateKey: 'k', heldAbove: () => above, onRefused: () => { told += 1; throw new Error('a listener that throws does not change the refusal'); } }).seal('b')).toBe('sealed:b');
    expect(told).toBe(1);
  });

  it('without a hold reader the seal is the inner one', () => {
    const strat = wrapStrategyWithKeyEventFold(inner, { listEvents: () => [], groupId: 'c', privateKey: 'k' });
    expect(strat.seal('a')).toBe('sealed:a');
  });
});
