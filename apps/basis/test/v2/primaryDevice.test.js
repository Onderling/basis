/**
 * The primary DEVICE (sync-policy §12, the DM half): a personal claim `{ deviceId, at }`, kept sealed, carried to the
 * siblings, sibling-gated; the host re-registers on the relays when "is it me" flips.
 */
import { describe, it, expect, vi } from 'vitest';
import { createPrimaryDeviceChoice, claimAtStart, claimSupersedes, PRIMARY_DEVICE_SUBTYPES, PRIMARY_DEVICE_VAULT_KEY } from '../../src/v2/primaryDevice.js';

const memVault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, m }; };
const SIBS = ['addr:box', 'addr:laptop'];
const rig = ({ myDeviceId = 'dev-phone', siblings = SIBS, vault = memVault(), t = 1000 } = {}) => {
  const sent = []; const flips = [];
  let now = t;
  const choice = createPrimaryDeviceChoice({
    vault, myDeviceId, siblings: async () => siblings,
    sendToPeer: async (to, payload, opts) => { sent.push({ to, payload, opts }); return { delivered: true }; },
    onChanged: (mine) => flips.push(mine), now: () => now,
  });
  return { choice, sent, flips, vault, tick: (n) => { now = n; } };
};

describe('the claim', () => {
  it('no choice yet → not mine (plain registration, as before); a claim is stored, carried to every sibling, and flips "is it me"', async () => {
    const { choice, sent, flips, vault } = rig();
    expect(choice.isMine()).toBe(false);
    const r = await choice.claim();
    expect(r).toMatchObject({ ok: true, attempted: 2, claim: { deviceId: 'dev-phone', at: 1000 } });
    expect(choice.isMine()).toBe(true);
    expect(flips).toEqual([true]);
    expect(sent.map((s) => s.to)).toEqual(SIBS);
    expect(sent[0].payload).toEqual({ subtype: PRIMARY_DEVICE_SUBTYPES.carry, deviceId: 'dev-phone', at: 1000 });
    expect(sent[0].opts).toEqual({ guarantee: 'hold-forward' });
    expect(JSON.parse(vault.m.get(PRIMARY_DEVICE_VAULT_KEY))).toEqual({ deviceId: 'dev-phone', at: 1000 });
  });
  it('a device without an id cannot claim', async () => {
    const { choice } = rig({ myDeviceId: null });
    expect(await choice.claim()).toEqual({ ok: false, reason: 'no-device-id' });
  });
  it('the vault entry survives a boot: a new instance reads it', async () => {
    const vault = memVault();
    const a = rig({ vault }); await a.choice.claim();
    const b = rig({ vault, myDeviceId: 'dev-phone' });
    expect(await b.choice.load()).toEqual({ deviceId: 'dev-phone', at: 1000 });
    expect(b.choice.isMine()).toBe(true);
    const c = rig({ vault, myDeviceId: 'dev-box' });
    await c.choice.load();
    expect(c.choice.isMine()).toBe(false);
  });
});

describe('landing a sibling\'s claim', () => {
  it('a claim from a SIBLING lands and steps this device down; a newer own claim wins back; a stale one is ignored', async () => {
    const { choice, flips, tick } = rig();
    await choice.claim();                                       // mine at 1000
    await choice.handlers[PRIMARY_DEVICE_SUBTYPES.carry]('addr:box', { subtype: PRIMARY_DEVICE_SUBTYPES.carry, deviceId: 'dev-box', at: 2000 });
    expect(choice.isMine()).toBe(false);
    expect(choice.current()).toEqual({ deviceId: 'dev-box', at: 2000 });
    expect(flips).toEqual([true, false]);
    // a stale claim (older than what is held) changes nothing
    await choice.handlers[PRIMARY_DEVICE_SUBTYPES.carry]('addr:laptop', { subtype: PRIMARY_DEVICE_SUBTYPES.carry, deviceId: 'dev-laptop', at: 1500 });
    expect(choice.current()).toEqual({ deviceId: 'dev-box', at: 2000 });
    // the person taps here again: the claim is strictly newer than what is held, even on a slow clock
    tick(1200);
    const r = await choice.claim();
    expect(r.claim.at).toBe(2001);
    expect(choice.isMine()).toBe(true);
  });
  it('a claim from a STRANGER is refused — only a device of mine may say who is primary', async () => {
    const { choice } = rig();
    await choice.handlers[PRIMARY_DEVICE_SUBTYPES.carry]('addr:stranger', { subtype: PRIMARY_DEVICE_SUBTYPES.carry, deviceId: 'dev-evil', at: 9e12 });
    expect(choice.current()).toBe(null);
    await choice.handlers[PRIMARY_DEVICE_SUBTYPES.carry]('addr:box', { subtype: PRIMARY_DEVICE_SUBTYPES.carry, deviceId: '', at: 5 });
    expect(choice.current()).toBe(null);
  });
  it('a sibling\'s REQUEST is answered with the current claim; nothing chosen → silence; a stranger gets nothing', async () => {
    const { choice, sent } = rig();
    await choice.handlers[PRIMARY_DEVICE_SUBTYPES.request]('addr:box', { subtype: PRIMARY_DEVICE_SUBTYPES.request });
    expect(sent).toHaveLength(0);
    await choice.claim(); sent.length = 0;
    await choice.handlers[PRIMARY_DEVICE_SUBTYPES.request]('addr:box', { subtype: PRIMARY_DEVICE_SUBTYPES.request });
    expect(sent).toEqual([{ to: 'addr:box', payload: { subtype: PRIMARY_DEVICE_SUBTYPES.carry, deviceId: 'dev-phone', at: 1000 }, opts: { guarantee: 'hold-forward' } }]);
    sent.length = 0;
    await choice.handlers[PRIMARY_DEVICE_SUBTYPES.request]('addr:stranger', { subtype: PRIMARY_DEVICE_SUBTYPES.request });
    expect(sent).toHaveLength(0);
    expect((await choice.requestFromSiblings()).attempted).toBe(2);
  });
  it('supersedes: newer wins; the same moment resolves by the smaller id everywhere', () => {
    expect(claimSupersedes({ deviceId: 'b', at: 2 }, { deviceId: 'a', at: 1 })).toBe(true);
    expect(claimSupersedes({ deviceId: 'b', at: 1 }, { deviceId: 'a', at: 2 })).toBe(false);
    expect(claimSupersedes({ deviceId: 'a', at: 1 }, { deviceId: 'b', at: 1 })).toBe(true);
    expect(claimSupersedes({ deviceId: 'b', at: 1 }, { deviceId: 'a', at: 1 })).toBe(false);
    expect(claimSupersedes({ deviceId: 'a', at: 1 }, null)).toBe(true);
    expect(claimSupersedes(null, { deviceId: 'a', at: 1 })).toBe(false);
  });
});

// The point catches up BEFORE it signs: a device that claims the point (a re-key run after revoking the old point)
// must not go on until what the move starts (closing its circles until caught up) has begun. Fire-and-forget let the
// re-key sign on an empty chain on a slow runner (a CI flake: the box held no statement and re-keyed anyway).
describe('claiming waits for what the move starts', () => {
  it('claim() resolves only after onChanged\'s work, when the claim made this device the one', async () => {
    const order = [];
    let release;
    const choice = createPrimaryDeviceChoice({
      vault: memVault(), myDeviceId: 'dev-box', siblings: async () => [],
      sendToPeer: async () => ({ delivered: true }), now: () => 1000,
      onChanged: (mine) => (mine ? new Promise((res) => { release = () => { order.push('gate closed'); res(); }; }) : undefined),
    });
    const claimed = choice.claim().then(() => order.push('claim returned'));
    await new Promise((r) => setTimeout(r, 20));
    expect(order, 'claim() must not return before the move\'s work').toEqual([]);
    release();
    await claimed;
    expect(order).toEqual(['gate closed', 'claim returned']);
  });
});

// A box told at install to be the main contact address (ONDERLING_PRIMARY_DEVICE=1) claimed it at EVERY start, so a
// person who moved it to their phone in the app lost that at the box's next restart (ledger L773). The box now claims
// at start only when no device holds it yet, or this one does.
describe('a box claims the main contact address at start only when nobody else holds it', () => {
  it('the decision', () => {
    expect(claimAtStart({ wanted: true, held: null, myDeviceId: 'dev-box' })).toBe(true);
    expect(claimAtStart({ wanted: true, held: { deviceId: 'dev-box', at: 1 }, myDeviceId: 'dev-box' })).toBe(true);
    expect(claimAtStart({ wanted: true, held: { deviceId: 'dev-phone', at: 2 }, myDeviceId: 'dev-box' })).toBe(false);
    expect(claimAtStart({ wanted: false, held: null, myDeviceId: 'dev-box' })).toBe(false);
  });
  it('held() reads the kept claim from the vault, before anything else asked for it', async () => {
    const { choice: phone, vault } = rig({ myDeviceId: 'dev-phone' });
    await phone.claim();
    const { choice: box } = rig({ myDeviceId: 'dev-box', vault });
    expect(box.current()).toBe(null);   // not loaded yet: current() alone would say nobody holds it
    expect((await box.held())?.deviceId).toBe('dev-phone');
  });
});
