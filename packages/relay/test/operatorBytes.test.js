import { describe, it, expect } from 'vitest';
import { operatorBytes } from '../src/operatorBytes.js';

describe('an operator byte limit from the environment', () => {
  it('unset is the default, none is uncapped, a size is bytes', () => {
    expect(operatorBytes(undefined, 'X')).toBeUndefined();
    expect(operatorBytes('', 'X')).toBeUndefined();
    expect(operatorBytes('none', 'X')).toBeNull();
    expect(operatorBytes('1048576', 'X')).toBe(1048576);
    expect(operatorBytes('5MB', 'X')).toBe(5 * 1024 * 1024);
    expect(operatorBytes('256 MiB', 'X')).toBe(256 * 1024 * 1024);
    expect(operatorBytes('512k', 'X')).toBe(512 * 1024);
  });
  it('anything else stops the start, naming the variable', () => {
    expect(() => operatorBytes('lots', 'QUEUE_BYTES_TOTAL')).toThrow(/QUEUE_BYTES_TOTAL=lots/);
    expect(() => operatorBytes('0', 'X')).toThrow(/more than zero/);
    expect(() => operatorBytes('-5', 'X')).toThrow();
  });
});
