/**
 * THE PRIMARY REGISTRATION (sync-policy §12, the DM half — Frits 2026-09-17, option (b)).
 *
 * A person's devices all register the same profile address, and until now the relay kept the LAST
 * registration — so a direct message landed on whichever device had reconnected last (the always-on box,
 * as a rule), never on the device the person chose. Now a client may register an address as PRIMARY:
 * the relay delivers to a primary socket while one is connected; a plain registration behind it stands
 * by and takes over only when the primary socket is gone. Without any primary the old rule holds (the
 * last plain registration wins), so a client from before the flag sees exactly what it always saw.
 *
 * What this does NOT do, stated: it orders the person's HONEST devices. A stolen device holds the
 * profile key and can register the address like any of them; nothing on a relay binds it to the
 * person's choice. That window (alpha plan W4) closes elsewhere — a per-contact channel, not here.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { startRelay } from '../src/server.js';
import { openClient, send, addr, seenBefore } from './helpers/provenClient.js';

const settle = () => new Promise((r) => setTimeout(r, 80));
async function waitFor(pred, ms = 1_500) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timeout (${ms}ms)`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const ANNA = addr('anna-profile');
const BEA = addr('bea-profile');
const received = (ws) => ws.messages.filter((m) => m.type === 'message').map((m) => m.envelope.n);

describe('the primary registration', () => {
  let relay; let url; let bea;
  beforeEach(async () => {
    relay = await startRelay({ port: 0 });
    url = `ws://127.0.0.1:${relay.port}`;
    bea = await openClient(url);
    send(bea, { type: 'register', address: BEA });
    await waitFor(() => bea.messages.some((m) => m.type === 'registered'));
  });
  afterEach(async () => { bea.close(); await (relay.stop?.() ?? relay.close?.()); });
  const dm = async (n) => { send(bea, { type: 'send', to: ANNA, envelope: { subtype: 'dm', n } }); await settle(); };

  it('without a primary, the LAST plain registration wins — a client from before the flag sees no change', async () => {
    const phone = await openClient(url); send(phone, { type: 'register', address: ANNA });
    await waitFor(() => phone.messages.some((m) => m.type === 'registered'));
    const box = await openClient(url); send(box, { type: 'register', address: ANNA });
    await waitFor(() => box.messages.some((m) => m.type === 'registered'));
    await dm(1);
    expect(received(box)).toEqual([1]);
    expect(received(phone)).toEqual([]);
    phone.close(); box.close();
  });

  it('a PRIMARY registration keeps the address across a later plain one; the plain one stands by and takes over when the primary socket closes', async () => {
    const phone = await openClient(url); send(phone, { type: 'register', address: ANNA, primary: true });
    await waitFor(() => phone.messages.some((m) => m.type === 'registered'));
    const box = await openClient(url); send(box, { type: 'register', address: ANNA });
    await waitFor(() => box.messages.some((m) => m.type === 'registered'));
    await dm(1);
    expect(received(phone), 'the primary gets it, whoever registered last').toEqual([1]);
    expect(received(box)).toEqual([]);
    // the primary goes away → the standby takes over, live (no hold)
    phone.close(); await settle();
    await dm(2);
    expect(received(box), 'the standby took the address over').toEqual([2]);
    box.close();
  });

  it('a later PRIMARY registration takes the address from an earlier primary — the person changed their mind', async () => {
    const phone = await openClient(url); send(phone, { type: 'register', address: ANNA, primary: true });
    await waitFor(() => phone.messages.some((m) => m.type === 'registered'));
    const box = await openClient(url); send(box, { type: 'register', address: ANNA, primary: true });
    await waitFor(() => box.messages.some((m) => m.type === 'registered'));
    await dm(1);
    expect(received(box)).toEqual([1]);
    expect(received(phone)).toEqual([]);
    // …and the phone re-registering PLAINLY afterwards changes nothing while the box's primary socket lives
    send(phone, { type: 'register', address: ANNA });
    await waitFor(() => phone.messages.filter((m) => m.type === 'registered').length === 2);
    await dm(2);
    expect(received(box)).toEqual([1, 2]);
    phone.close(); box.close();
  });

  it('a standby that closes leaves the primary untouched; a primary that re-registers plainly steps down', async () => {
    const phone = await openClient(url); send(phone, { type: 'register', address: ANNA, primary: true });
    await waitFor(() => phone.messages.some((m) => m.type === 'registered'));
    const box = await openClient(url); send(box, { type: 'register', address: ANNA });
    await waitFor(() => box.messages.some((m) => m.type === 'registered'));
    box.close(); await settle();
    await dm(1);
    expect(received(phone)).toEqual([1]);
    // the phone steps down (the person made another device primary; this one re-registers plainly)
    const box2 = await openClient(url); send(box2, { type: 'register', address: ANNA });
    await waitFor(() => box2.messages.some((m) => m.type === 'registered'));
    send(phone, { type: 'register', address: ANNA, primary: false });
    await waitFor(() => phone.messages.filter((m) => m.type === 'registered').length === 2);
    await dm(2);
    expect(received(phone), 'no primary left → the last PLAIN registration wins again, and that is the step-down itself').toEqual([1, 2]);
    // …until the standby re-registers, or the device the person chose registers as primary
    send(box2, { type: 'register', address: ANNA, primary: true });
    await waitFor(() => box2.messages.filter((m) => m.type === 'registered').length === 2);
    await dm(3);
    expect(received(box2)).toEqual([3]);
    phone.close(); box2.close();
  });

  it('with nobody connected the message is HELD and drains to whoever registers — primary or not', async () => {
    await seenBefore(url, ANNA);   // Anna's devices registered here before: the relay holds only for addresses it knows
    await dm(1);
    const box = await openClient(url); send(box, { type: 'register', address: ANNA });
    await waitFor(() => received(box).length === 1);
    expect(received(box)).toEqual([1]);
    box.close();
  });

  it('a STANDBY registration (a device stepping down) never takes an address a live socket holds — only an address nobody holds', async () => {
    // the race it closes: the box holds the address (plainly; its primary registration is still being proven) and the
    // phone, told the box is now the main device, re-registers — 'last plain registration wins' handed it the address
    const box = await openClient(url); send(box, { type: 'register', address: ANNA });
    await waitFor(() => box.messages.some((m) => m.type === 'registered'));
    const phone = await openClient(url); send(phone, { type: 'register', address: ANNA, standby: true });
    await waitFor(() => phone.messages.some((m) => m.type === 'registered'));
    await dm(1);
    expect(received(box), 'the stepping-down device took the address from the one holding it').toEqual([1]);
    expect(received(phone)).toEqual([]);
    // …and it stands by: when the holder goes, it takes over live
    box.close(); await settle();
    await dm(2);
    expect(received(phone), 'the standby did not take over').toEqual([2]);
    // with nobody holding the address, a standby registration takes it
    const other = await openClient(url); send(other, { type: 'register', address: addr('nobody-holds'), standby: true });
    await waitFor(() => other.messages.some((m) => m.type === 'registered'));
    send(bea, { type: 'send', to: addr('nobody-holds'), envelope: { subtype: 'dm', n: 3 } }); await settle();
    expect(received(other), 'an address nobody holds was not taken by a standby registration').toEqual([3]);
    phone.close(); other.close();
  });
});

describe('a plain registration that takes an address from a LIVE holder keeps that holder standing by', () => {
  let relay; let url; let bea;
  beforeEach(async () => {
    relay = await startRelay({ port: 0 });
    url = `ws://127.0.0.1:${relay.port}`;
    bea = await openClient(url);
    send(bea, { type: 'register', address: BEA });
    await waitFor(() => bea.messages.some((m) => m.type === 'registered'));
  });
  afterEach(async () => { bea.close(); await (relay.stop?.() ?? relay.close?.()); });
  const dm = async (n) => { send(bea, { type: 'send', to: ANNA, envelope: { subtype: 'dm', n } }); await settle(); };

  it('two plain registrations of one shared address: the later takes it, and when it closes the earlier gets the next DM live', async () => {
    const box = await openClient(url); send(box, { type: 'register', address: ANNA });
    await waitFor(() => box.messages.some((m) => m.type === 'registered'));
    const phone = await openClient(url); send(phone, { type: 'register', address: ANNA });
    await waitFor(() => phone.messages.some((m) => m.type === 'registered'));
    await dm(1);
    expect(received(phone), 'the last plain registration holds it, as before').toEqual([1]);
    expect(received(box)).toEqual([]);
    // the phone goes away — the box registered this address and is live: it is the address's, not a queue's
    phone.close(); await settle();
    await dm(2);
    expect(received(box), 'the displaced live holder took the address back').toEqual([2]);
    box.close();
  });
});

describe('a holder that is closing', () => {
  let relay; let url; let bea;
  beforeEach(async () => {
    relay = await startRelay({ port: 0 });
    url = `ws://127.0.0.1:${relay.port}`;
    bea = await openClient(url);
    send(bea, { type: 'register', address: BEA });
    await waitFor(() => bea.messages.some((m) => m.type === 'registered'));
  });
  afterEach(async () => { bea.close(); await (relay.stop?.() ?? relay.close?.()); });
  const dm = async (n) => { send(bea, { type: 'send', to: ANNA, envelope: { subtype: 'dm', n } }); await settle(); };

  // The phone says goodbye but the close has not finished: the relay's socket for it is CLOSING, not gone. A DM in that
  // window must reach the box that stands by for the same address — not a hold queue that nothing drains, because the
  // box, already registered, never registers again.
  it('a DM while the live holder is CLOSING goes to the open standby, not to a queue', async () => {
    const box = await openClient(url); send(box, { type: 'register', address: ANNA });
    await waitFor(() => box.messages.some((m) => m.type === 'registered'));
    const phone = await openClient(url); send(phone, { type: 'register', address: ANNA, primary: true });
    await waitFor(() => phone.messages.some((m) => m.type === 'registered'));
    await dm(1);
    expect(received(phone), 'the primary holds it while it is open').toEqual([1]);
    // the phone starts its close and never reads the relay's reply: the relay's side stays CLOSING
    phone.close();
    phone._socket?.pause?.();
    await settle();
    await dm(2);
    expect(received(box), 'the DM sent while the holder was closing did not reach the open standby').toEqual([2]);
    // the old socket's close finally lands: it no longer holds the address, so it must not take it from the box
    phone.terminate?.();
    await settle();
    await dm(3);
    expect(received(box), 'the late close of the old holder demoted the standby that took over').toEqual([2, 3]);
    box.close();
  });
});

describe('the standby set per address is bounded', () => {
  it('nine plain registrations in turn: only the eight most recent stand by — the oldest is not promoted', async () => {
    const relay = await startRelay({ port: 0 });
    const url = `ws://127.0.0.1:${relay.port}`;
    const bea = await openClient(url); send(bea, { type: 'register', address: BEA });
    await waitFor(() => bea.messages.some((m) => m.type === 'registered'));
    const socks = [];
    for (let i = 0; i < 10; i++) {
      const c = await openClient(url); send(c, { type: 'register', address: ANNA });
      await waitFor(() => c.messages.some((m) => m.type === 'registered'));
      socks.push(c);
    }
    // socks[9] holds; socks[1..8] stand by; socks[0] fell out of the cap. Close every holder in turn, newest first.
    const got = [];
    for (let k = 9; k >= 1; k--) {
      socks[k].close(); await settle();
      send(bea, { type: 'send', to: ANNA, envelope: { subtype: 'dm', n: k } }); await settle();
      got.push(socks.findIndex((c) => received(c).includes(k)));
    }
    expect(got.slice(0, 8), 'each close falls to the next most recent standby').toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(got[8], 'the ninth standby was capped out: nobody holds it live').toBe(-1);
    for (const c of socks) c.close(); bea.close();
    await (relay.stop?.() ?? relay.close?.());
  });
});
