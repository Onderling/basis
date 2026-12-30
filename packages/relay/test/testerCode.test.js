/**
 * THE TESTER CODE. An operator who hands out one shared code makes the relay a known group's for a while: a device
 * registers only with the code, the code admits so many addresses in all, and each has a day's message allowance.
 * Without a code set the relay is open, exactly as before. The code binds per PROVEN address (at the proof), is
 * compared in constant time, and is never logged.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { startRelay } from '../src/server.js';
import { createTesterAdmission, testerCodeFromEnv, ADMISSION_REFUSALS } from '../src/testerAdmission.js';
import { operatorBytes, operatorNumber } from '../src/operatorBytes.js';
import { openClient, send, addr, proveAddress } from './helpers/provenClient.js';

const CODE = 'alpha-testers-2026';
async function waitFor(pred, ms = 2_000) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout (${ms}ms)`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const registered = (ws, a) => ws.messages.some((m) => m.type === 'registered' && m.address === a);
const refused = (ws, a) => ws.messages.find((m) => m.type === 'error' && m.address === a)?.message ?? null;
/** Register and wait for the answer: 'registered', or the refusal. */
async function register(ws, address, code) {
  send(ws, { type: 'register', address, ...(code !== undefined ? { code } : {}) });
  await waitFor(() => registered(ws, address) || refused(ws, address));
  return registered(ws, address) ? 'registered' : refused(ws, address);
}

let relay;
afterEach(async () => { await relay?.stop(); relay = null; vi.restoreAllMocks(); });
const start = async (testerCode) => {
  relay = await startRelay({ port: 0, ...(testerCode ? { testerCode } : {}) });
  return `ws://127.0.0.1:${relay.port}`;
};

describe('a relay with a tester code', () => {
  it('without a code set, the relay is open as before', async () => {
    const ws = await openClient(await start(null));
    expect(await register(ws, addr('open-1'))).toBe('registered');
    ws.close();
  });

  it('refuses a register without the code, and one with a wrong code; the socket stays', async () => {
    const ws = await openClient(await start({ code: CODE }));
    expect(await register(ws, addr('stranger'))).toBe(ADMISSION_REFUSALS.needsCode);
    expect(await register(ws, addr('guesser'), 'not-the-code-at-all')).toBe(ADMISSION_REFUSALS.badCode);
    // the same socket still registers an address that carries the code
    expect(await register(ws, addr('tester-1'), CODE)).toBe('registered');
    ws.close();
  });

  it('admits so many addresses in all; a reconnect of one already in counts once', async () => {
    const url = await start({ code: CODE, addresses: 2 });
    const a = await openClient(url);
    expect(await register(a, addr('t-a'), CODE)).toBe('registered');
    expect(await register(a, addr('t-b'), CODE)).toBe('registered');
    expect(await register(a, addr('t-c'), CODE)).toBe(ADMISSION_REFUSALS.codeFull);
    a.close();
    await new Promise((r) => setTimeout(r, 50));
    const again = await openClient(url);
    expect(await register(again, addr('t-a'), CODE), 'a reconnect took a new place').toBe('registered');
    again.close();
  });

  it('holds an admitted address to its messages a day', async () => {
    const url = await start({ code: CODE, sendsPerDay: 2 });
    const from = await openClient(url);
    const to = await openClient(url);
    await register(from, addr('day-from'), CODE);
    await register(to, addr('day-to'), CODE);
    for (let i = 0; i < 3; i += 1) send(from, { type: 'send', to: addr('day-to'), envelope: { _id: `m${i}`, _p: 'x', from: addr('day-from') } });
    await waitFor(() => from.messages.some((m) => m.message === 'OVER_QUOTA_MSGS_PER_DAY'));
    from.close(); to.close();
  });

  it('on the operator\'s word, lets an address without the code in on small caps', async () => {
    const url = await start({ code: CODE, withoutCode: 'small', smallSendsPerDay: 1 });
    const ws = await openClient(url);
    const peer = await openClient(url);
    expect(await register(ws, addr('small-1'))).toBe('registered');
    await register(peer, addr('small-peer'), CODE);
    for (let i = 0; i < 2; i += 1) send(ws, { type: 'send', to: addr('small-peer'), envelope: { _id: `s${i}`, _p: 'x', from: addr('small-1') } });
    await waitFor(() => ws.messages.some((m) => m.message === 'OVER_QUOTA_MSGS_PER_DAY'));
    ws.close(); peer.close();
  });

  it('two proofs racing for the last place: one gets it, the other CODE_FULL', async () => {
    const url = await start({ code: CODE, addresses: 1 });
    const ws = await openClient(url, { autoProve: false });
    const [one, two] = [addr('race-1'), addr('race-2')];
    send(ws, { type: 'register', address: one, code: CODE });
    send(ws, { type: 'register', address: two, code: CODE });
    await waitFor(() => ws.messages.filter((m) => m.type === 'challenge').length === 2);
    for (const c of ws.messages.filter((m) => m.type === 'challenge')) {
      send(ws, { type: 'register-proof', address: c.address, nonce: c.nonce, proof: proveAddress(c.address, c.nonce, ws.relayName), relay: ws.relayName });
    }
    await waitFor(() => (registered(ws, one) || refused(ws, one)) && (registered(ws, two) || refused(ws, two)));
    expect([registered(ws, one), registered(ws, two)].filter(Boolean)).toHaveLength(1);
    expect([refused(ws, one), refused(ws, two)]).toContain(ADMISSION_REFUSALS.codeFull);
    ws.close();
  });

  it('a socket that never registered cannot send, even naming no sender', async () => {
    const url = await start({ code: CODE });
    const to = await openClient(url);
    await register(to, addr('unreg-to'), CODE);
    const stranger = await openClient(url);
    send(stranger, { type: 'send', to: addr('unreg-to'), envelope: { _id: 'u1', _p: 'x' } });
    await waitFor(() => stranger.messages.some((m) => m.message === 'SENDER_NOT_REGISTERED'));
    await new Promise((r) => setTimeout(r, 100));
    expect(to.messages.some((m) => m.envelope?._id === 'u1'), 'the stranger\'s message was delivered').toBe(false);
    to.close(); stranger.close();
  });

  it('a multi-request counts one send per target against the day', async () => {
    const url = await start({ code: CODE, sendsPerDay: 2 });
    const from = await openClient(url);
    await register(from, addr('mr-from'), CODE);
    send(from, { type: 'multi-request', targets: [addr('mr-1'), addr('mr-2'), addr('mr-3')], payload: { x: 1 }, timeoutMs: 100 });
    await waitFor(() => from.messages.some((m) => m.message === 'OVER_QUOTA_MSGS_PER_DAY'));
    from.close();
  });

  it('the small caps admit so many addresses in all, then ask for the code', async () => {
    const url = await start({ code: CODE, withoutCode: 'small', smallAddresses: 1 });
    const ws = await openClient(url);
    expect(await register(ws, addr('sm-1'))).toBe('registered');
    expect(await register(ws, addr('sm-2'))).toBe(ADMISSION_REFUSALS.needsCode);
    ws.close();
  });

  it('never writes the code to the log', async () => {
    const lines = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => { lines.push(a.join(' ')); });
    relay = await startRelay({ port: 0, log: true, testerCode: { code: CODE } });
    const ws = await openClient(`ws://127.0.0.1:${relay.port}`);
    await register(ws, addr('log-1'), CODE);
    await register(ws, addr('log-2'), 'a-wrong-code-here');
    ws.close();
    expect(lines.some((l) => l.includes('code-refused')), 'the refusal is logged').toBe(true);
    expect(lines.join('\n')).not.toContain(CODE);
    expect(lines.join('\n')).not.toContain('a-wrong-code-here');
  });
});

describe('the tester code from the operator\'s environment', () => {
  const parse = { operatorBytes, operatorNumber };
  it('unset is an open relay; set, it carries the caps the operator wrote', () => {
    expect(testerCodeFromEnv({}, parse)).toBeNull();
    expect(testerCodeFromEnv({ RELAY_TESTER_CODE: CODE, RELAY_TESTER_ADDRESSES: '20', RELAY_SMALL_QUEUE_BYTES: '64k', RELAY_WITHOUT_CODE: 'small' }, parse))
      .toEqual({ code: CODE, withoutCode: 'small', addresses: 20, smallQueueBytes: 64 * 1024 });
  });
  it('a code too short, or a mode that is not one, stops the start', () => {
    expect(() => testerCodeFromEnv({ RELAY_TESTER_CODE: 'short' }, parse)).toThrow(/12/);
    expect(() => testerCodeFromEnv({ RELAY_TESTER_CODE: CODE, RELAY_WITHOUT_CODE: 'maybe' }, parse)).toThrow(/refuse/);
  });
  it('the day counts of addresses that stopped sending are dropped after a day', () => {
    let t = 0;
    const a = createTesterAdmission({ code: CODE, maxAddresses: 5, sendsPerDay: 10, now: () => t });
    for (const x of ['d1', 'd2']) { a.admit(x, 'tester'); a.countSend(x); }
    expect(a.dayEntries()).toBe(2);
    t = 25 * 60 * 60 * 1000;
    a.admit('d3', 'tester'); a.countSend('d3');
    expect(a.dayEntries(), 'old day counts were kept').toBe(1);
  });
  it('a small address that later brings the code frees its small place', () => {
    const a = createTesterAdmission({ code: CODE, maxAddresses: 5, sendsPerDay: 10, withoutCode: 'small', smallAddresses: 1 });
    expect(a.admit('s1', 'small')).toBe(true);
    expect(a.check('s2', undefined).ok).toBe(false);
    expect(a.admit('s1', 'tester')).toBe(true);
    expect(a.check('s2', undefined)).toMatchObject({ ok: true, cls: 'small' });
  });
  it('RELAY_SMALL_ADDRESSES sets the small cap', () => {
    expect(testerCodeFromEnv({ RELAY_TESTER_CODE: CODE, RELAY_SMALL_ADDRESSES: '7' }, parse)).toMatchObject({ smallAddresses: 7 });
  });
  it('the admission itself: no code set → no admission (the relay asks nothing)', () => {
    expect(createTesterAdmission({ code: '', maxAddresses: 1, sendsPerDay: 1 })).toBeNull();
  });
});
