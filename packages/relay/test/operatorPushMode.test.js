import { describe, it, expect } from 'vitest';
import { operatorPushMode } from '../src/push/wakePayload.js';
import * as relay from '../index.js';

describe('the operator wake mode (PUSH_MODE)', () => {
  it('unset is reliable (a generic alert), silent is data-only, anything else stops the start', () => {
    expect(operatorPushMode(undefined)).toBe('reliable');
    expect(operatorPushMode('')).toBe('reliable');
    expect(operatorPushMode('SILENT')).toBe('silent');
    expect(operatorPushMode('reliable')).toBe('reliable');
    expect(() => operatorPushMode('loud')).toThrow(/PUSH_MODE=loud/);
  });
  it('both start scripts can reach it from the package', () => {
    expect(relay.operatorPushMode).toBe(operatorPushMode);
  });
});
