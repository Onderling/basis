/**
 * The decision a connection's call meets at the person's own A2A door, pure: which circles the grant holds it to, what
 * the op ranges over, and whether the call names a held circle. The whole walk (a real agent, a real grant on the
 * lane) is test/connectionCircleHold.test.js.
 */
import { describe, it, expect } from 'vitest';
import { connectionCircleRefusal, heldCirclesOf, opReach, callTokenOf } from '../../src/v2/connectionCircleHold.js';

const manifest = { app: 'x', domainVerbs: {} };
const read = (scope) => ({ id: 'r', verb: 'list', ...(scope ? { reads: { scope } } : {}) });
const write = (scope) => ({ id: 'w', verb: 'add', writes: { scope, what: 'content' } });
const family = { reads: { circles: ['family'] } };
const code = (r) => r?.code ?? null;

describe('a connection held to its circles: the decision', () => {
  it('reads the held circles from the lane entry: ticked, none ticked = none, every circle = no hold', () => {
    expect(heldCirclesOf(family)).toEqual(['family']);
    expect(heldCirclesOf({ reads: null })).toEqual([]);
    expect(heldCirclesOf({ reads: { circles: [], device: true } })).toEqual([]);
    expect(heldCirclesOf({ reads: { circles: '*' } })).toBeNull();
    expect(heldCirclesOf(null), 'no grant behind the call: not a connection').toBeNull();
  });

  it('what an op ranges over: a read by its reads.scope (none = circles), a write by its writes.scope', () => {
    expect(opReach(manifest, read('circle'))).toBe('circle');
    expect(opReach(manifest, read('circles'))).toBe('circles');
    expect(opReach(manifest, read(null)), 'an undeclared read fails closed').toBe('circles');
    expect(opReach(manifest, read('person'))).toBe('own');
    expect(opReach(manifest, read('device'))).toBe('own');
    expect(opReach(manifest, write('circle'))).toBe('circle');
    expect(opReach(manifest, write('person'))).toBe('own');
    expect(opReach(manifest, write('device'))).toBe('own');
  });

  it('a one-circle act must name a held circle', () => {
    for (const op of [read('circle'), write('circle')]) {
      expect(code(connectionCircleRefusal({ entry: family, manifest, op, args: { circleId: 'family' } }))).toBeNull();
      expect(code(connectionCircleRefusal({ entry: family, manifest, op, args: { circleId: 'family', groupId: 'family' } }))).toBeNull();
      // tasks and calendar ops read only circleId: a held circle named only as groupId would run on another circle
      expect(code(connectionCircleRefusal({ entry: family, manifest, op, args: { groupId: 'family' } }))).toBe('circle-not-held');
      expect(code(connectionCircleRefusal({ entry: family, manifest, op, args: { circleId: 'family', groupId: 'work' } }))).toBe('circle-not-held');
      expect(code(connectionCircleRefusal({ entry: family, manifest, op, args: { circleId: 'work' } }))).toBe('circle-not-held');
      expect(code(connectionCircleRefusal({ entry: family, manifest, op, args: {} }))).toBe('circle-not-held');
      expect(code(connectionCircleRefusal({ entry: { reads: null }, manifest, op, args: { circleId: 'family' } }))).toBe('circle-not-held');
    }
  });

  it('an act across circles only with every circle ticked; the person\'s own and this device\'s always', () => {
    expect(code(connectionCircleRefusal({ entry: family, manifest, op: read('circles'), args: { circleId: 'family' } }))).toBe('across-circles');
    expect(code(connectionCircleRefusal({ entry: family, manifest, op: read(null) }))).toBe('across-circles');
    expect(code(connectionCircleRefusal({ entry: { reads: { circles: '*' } }, manifest, op: read('circles') }))).toBeNull();
    for (const op of [read('person'), read('device'), write('person'), write('device')]) {
      expect(code(connectionCircleRefusal({ entry: { reads: null }, manifest, op }))).toBeNull();
    }
  });

  it('the refusal is the grant layer\'s', () => {
    expect(connectionCircleRefusal({ entry: family, manifest, op: write('circle') })).toMatchObject({ layer: 'grant' });
  });

  it('reads the call\'s token off the envelope, as an object or as JSON', () => {
    expect(callTokenOf({ envelope: { payload: { _token: { id: 't' } } } })).toEqual({ id: 't' });
    expect(callTokenOf({ envelope: { payload: { _token: '{"id":"t"}' } } })).toEqual({ id: 't' });
    expect(callTokenOf({ envelope: { payload: { _token: 'not json' } } })).toBeNull();
    expect(callTokenOf({})).toBeNull();
  });
});
