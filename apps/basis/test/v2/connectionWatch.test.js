// The persona button's "connected" follows the relay socket: after a cold start the first read is "not connected" (no
// socket yet), and the button must turn connected when the socket opens, not when the person next changes view.
import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { watchRelayConnected } from '../../src/v2/connectionWatch.js';

/** An agent whose relay list the test moves, and whose `relays.onChange` it fires, as the secure agent does. */
function agentWith(rows) {
  const ee = new EventEmitter();
  return {
    rows,
    say: () => ee.emit('change'),
    relays: { list: () => rows.value, onChange: (fn) => { ee.on('change', fn); return () => ee.off('change', fn); } },
  };
}

describe('the relay fact a person is shown follows the socket', () => {
  it('says not connected first, then connected when the socket opens, without a view change', () => {
    const a = agentWith({ value: [{ url: 'wss://relay.test', connected: false }] });
    const said = [];
    const stop = watchRelayConnected(a, (c) => said.push(c));
    expect(said).toEqual([false]);
    a.rows.value = [{ url: 'wss://relay.test', connected: true }];
    a.say();
    a.say();
    expect(said).toEqual([false, true]);
    a.rows.value = [{ url: 'wss://relay.test', connected: false }];
    a.say();
    expect(said).toEqual([false, true, false]);
    stop();
    a.rows.value = [{ url: 'wss://relay.test', connected: true }];
    a.say();
    expect(said).toEqual([false, true, false]);
  });

  it('no agent yet (the boot) reads as not connected', () => {
    const said = [];
    watchRelayConnected(null, (c) => said.push(c));
    expect(said).toEqual([false]);
  });

  it('a relay list that throws reads as not connected', () => {
    const said = [];
    watchRelayConnected({ relays: { list: () => { throw new Error('gone'); } } }, (c) => said.push(c));
    expect(said).toEqual([false]);
  });
});
