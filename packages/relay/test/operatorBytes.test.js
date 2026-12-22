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

// THE MESSAGE RATE IS THE OPERATOR'S (Fable 2026-12-22, ledger L1717: keep 30/s, burst 60 as the default). A bot's or a
// box's relay may want more; the same rule as a byte limit: unset is the default, anything unreadable stops the start.
import { operatorNumber } from '../src/operatorBytes.js';
describe('an operator number from the environment (the message rate)', () => {
  it('unset is the default, a positive number is itself, anything else stops the start', () => {
    expect(operatorNumber(undefined, 'MSG_RATE_PER_SEC')).toBeUndefined();
    expect(operatorNumber(' ', 'MSG_RATE_PER_SEC')).toBeUndefined();
    expect(operatorNumber('120', 'MSG_RATE_BURST')).toBe(120);
    expect(operatorNumber('2.5', 'MSG_RATE_PER_SEC')).toBe(2.5);
    expect(() => operatorNumber('0', 'MSG_RATE_PER_SEC')).toThrow(/MSG_RATE_PER_SEC=0/);
    expect(() => operatorNumber('fast', 'MSG_RATE_BURST')).toThrow(/MSG_RATE_BURST=fast/);
  });
});
