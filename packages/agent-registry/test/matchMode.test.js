// "Use for matching" is a three-way choice per driver per circle: off, quietly, notify me. It is kept as the
// existing boolean `matchable` PLUS a key of its own, and an unset choice is its kind's default, read ONLY by the
// on-device reader: never by `isMatchable`, which decides what may be handed to another device.
import { describe, it, expect } from 'vitest';
import {
  createDisclosurePolicy, setDisclosure, getDisclosure, isMatchable,
  MATCH_MODES, defaultMatchMode, onDeviceMatchMode, chosenMatchMode,
} from '../index.js';

const C = 'circle-1';

describe('the three-way choice is stored beside the boolean', () => {
  it('names its three values', () => {
    expect(MATCH_MODES).toEqual(['off', 'quiet', 'notify']);
  });

  it('quiet and notify set matchable; off clears it; the choice itself is kept under its own key', () => {
    let p = setDisclosure(createDisclosurePolicy(), C, 'fiets', { matchMode: 'quiet' });
    expect([getDisclosure(p, C, 'fiets').matchable, chosenMatchMode(p, C, 'fiets')]).toEqual([true, 'quiet']);
    p = setDisclosure(p, C, 'fiets', { matchMode: 'notify' });
    expect([getDisclosure(p, C, 'fiets').matchable, chosenMatchMode(p, C, 'fiets')]).toEqual([true, 'notify']);
    p = setDisclosure(p, C, 'fiets', { matchMode: 'off' });
    expect([getDisclosure(p, C, 'fiets').matchable, chosenMatchMode(p, C, 'fiets')]).toEqual([false, 'off']);
  });

  it('touching another axis keeps the choice; a value that is not one of the three is refused', () => {
    let p = setDisclosure(createDisclosurePolicy(), C, 'fiets', { matchMode: 'quiet' });
    p = setDisclosure(p, C, 'fiets', { enabled: true });
    expect(getDisclosure(p, C, 'fiets')).toMatchObject({ enabled: true, matchable: true });
    expect(chosenMatchMode(p, C, 'fiets')).toBe('quiet');
    expect(() => setDisclosure(p, C, 'fiets', { matchMode: 'loud' })).toThrow(/matchMode/);
  });

  it('an entry nobody chose for has no choice: null, not a default', () => {
    const p = setDisclosure(createDisclosurePolicy(), C, 'fiets', { enabled: true });
    expect(chosenMatchMode(p, C, 'fiets')).toBe(null);
    expect(chosenMatchMode(createDisclosurePolicy(), C, 'fiets')).toBe(null);
  });
});

describe('the default is the ON-DEVICE reader\'s, by kind', () => {
  it('an offering notifies, a hobby and an interest are quiet; what a person looks for notifies as it did', () => {
    expect(defaultMatchMode('offering')).toBe('notify');
    expect(defaultMatchMode('skill')).toBe('notify');   // the older name of an offering
    expect(defaultMatchMode('hobby')).toBe('quiet');
    expect(defaultMatchMode('interest')).toBe('quiet');
    expect(defaultMatchMode('goal')).toBe('notify');
    expect(defaultMatchMode('desire')).toBe('notify');
  });

  it('reads the stored choice, and the kind\'s default where there is none', () => {
    const empty = createDisclosurePolicy();
    expect(onDeviceMatchMode(empty, C, 'fiets', 'offering')).toBe('notify');
    expect(onDeviceMatchMode(empty, C, 'schaken', 'hobby')).toBe('quiet');
    const off = setDisclosure(empty, C, 'fiets', { matchMode: 'off' });
    expect(onDeviceMatchMode(off, C, 'fiets', 'offering')).toBe('off');
    expect(onDeviceMatchMode(off, 'another-circle', 'fiets', 'offering')).toBe('notify');   // per circle
    expect(onDeviceMatchMode(null, null, 'fiets', 'offering')).toBe('notify');              // no circle: the default
  });

  it('the default NEVER reaches isMatchable: an unset driver is handed to no other device', () => {
    const empty = createDisclosurePolicy();
    expect(onDeviceMatchMode(empty, C, 'fiets', 'offering')).toBe('notify');
    expect(isMatchable(empty, C, 'fiets')).toBe(false);
    // …and the policy holds no entry for it, so the release for matching (which walks the policy's entries) has nothing
    expect(Object.keys(empty.perContext)).toEqual([]);
  });
});

describe('the choice survives being saved', () => {
  it('a registry resource keeps matchMode beside the three axes, and drops a value that is not one of the three', async () => {
    const { normaliseResource } = await import('../src/resource.js');
    const policy = setDisclosure(createDisclosurePolicy(), 'c1', 'fiets', { matchMode: 'quiet' });
    const broken = { perContext: { c1: { ...policy.perContext.c1, hond: { enabled: false, matchMode: 'loud' } } } };
    const saved = normaliseResource({ agents: [{ agentId: 'default', role: 'profile', disclosure: broken }] });
    const kept = saved.agents[0].disclosure;
    expect(chosenMatchMode(kept, 'c1', 'fiets')).toBe('quiet');
    expect(kept.perContext.c1.fiets.matchable).toBe(true);
    expect('matchMode' in kept.perContext.c1.hond).toBe(false);
  });
});
