/**
 * wakeNudges — the whole enable/disable/restore ladder, headless. On by default (decisions 2026-07-31:
 * off by default would leave most people silently without notifications); while the switch is off,
 * the relay never sees a token; and a refused relay registration does NOT persist the switch on.
 */
import { describe, it, expect } from 'vitest';
import { createWakeNudges, readWakeNudgesPref, WAKE_NUDGES_KEY } from '../src/push/wakeNudges.js';

function fakeStorage(map = new Map()) {
  return { map, getItem: async (k) => map.get(k) ?? null, setItem: async (k, v) => { map.set(k, v); } };
}
function fakeRelay() {
  const calls = { registered: [], unregistered: 0 };
  return {
    calls,
    registerPushToken: async (a) => { calls.registered.push(a); },
    unregisterPushToken: async () => { calls.unregistered += 1; },
  };
}
const grantedPerm = async () => ({ granted: true, status: 'granted' });
function fakeSetup({ token = 'tok-1', platform = 'android' } = {}) {
  const state = { up: 0, down: 0 };
  const setup = async () => ({ token, platform, teardown: async () => { state.down += 1; }, bridge: {} });
  return { setup: async (...a) => { state.up += 1; return setup(...a); }, state };
}

describe('wakeNudges', () => {
  it('the default is ON (decisions 2026-07-31): a fresh device asks the OS once at boot, then registers', async () => {
    const storage = fakeStorage();
    expect(await readWakeNudgesPref(storage)).toBe(true);
    const relay = fakeRelay();
    let asked = 0;
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: async () => { asked += 1; return { granted: true }; }, setup: fakeSetup({ token: 'tok-new' }).setup } });
    expect((await w.restore()).restored).toBe(true);
    expect(asked).toBe(1);
    expect(relay.calls.registered).toEqual([{ token: 'tok-new', platform: 'android' }]);
  });

  it('a no at that OS prompt turns the switch off: the relay never hears from us, and the next boot does not ask again', async () => {
    const storage = fakeStorage();
    const relay = fakeRelay();
    let asked = 0;
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: async () => { asked += 1; return { granted: false }; }, setup: fakeSetup().setup } });
    expect(await w.restore()).toMatchObject({ restored: false, reason: 'permission-denied' });
    expect(storage.map.get(WAKE_NUDGES_KEY)).toBe('off');
    expect((await w.restore()).reason).toBe('off');
    expect(asked).toBe(1);
    expect(relay.calls.registered).toHaveLength(0);
  });

  it('switched off by the person, the relay never hears from us', async () => {
    const storage = fakeStorage(new Map([[WAKE_NUDGES_KEY, 'off']]));
    expect(await readWakeNudgesPref(storage)).toBe(false);
    const relay = fakeRelay();
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: grantedPerm, setup: fakeSetup().setup } });
    expect((await w.restore()).restored).toBe(false);
    expect(relay.calls.registered).toHaveLength(0);
  });

  it('enable: permission → token → relay registration → persisted on; disable: unregister + teardown + persisted off', async () => {
    const storage = fakeStorage();
    const relay = fakeRelay();
    const { setup, state } = fakeSetup();
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: grantedPerm, setup } });

    const r = await w.enable();
    expect(r.ok).toBe(true);
    expect(relay.calls.registered).toEqual([{ token: 'tok-1', platform: 'android' }]);
    expect(storage.map.get(WAKE_NUDGES_KEY)).toBe('on');

    const d = await w.disable();
    expect(d.ok).toBe(true);
    expect(relay.calls.unregistered).toBe(1);
    expect(state.down).toBe(1);                       // the bridge came down with the switch
    expect(storage.map.get(WAKE_NUDGES_KEY)).toBe('off');
  });

  it('a denied OS permission refuses without touching the relay or the pref', async () => {
    const storage = fakeStorage();
    const relay = fakeRelay();
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: async () => ({ granted: false }), setup: fakeSetup().setup } });
    const r = await w.enable();
    expect(r).toEqual({ ok: false, code: 'permission-denied' });
    expect(relay.calls.registered).toHaveLength(0);
    expect(storage.map.has(WAKE_NUDGES_KEY)).toBe(false);
  });

  it('a refused relay registration does NOT persist the switch on, and tears the bridge back down', async () => {
    const storage = fakeStorage();
    const { setup, state } = fakeSetup();
    const relay = { registerPushToken: async () => { throw new Error('no pushSender wired'); }, unregisterPushToken: async () => {} };
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: grantedPerm, setup } });
    const r = await w.enable();
    expect(r.ok).toBe(false);
    expect(r.code).toBe('relay-refused');
    expect(state.down).toBe(1);
    expect(storage.map.has(WAKE_NUDGES_KEY)).toBe(false);
  });

  it('restore: switch on → silent re-registration (relay restarts forget sleeping devices)', async () => {
    const storage = fakeStorage(new Map([[WAKE_NUDGES_KEY, 'on']]));
    const relay = fakeRelay();
    const { setup } = fakeSetup({ token: 'tok-boot' });
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: grantedPerm, setup } });
    const r = await w.restore();
    expect(r.restored).toBe(true);
    expect(relay.calls.registered).toEqual([{ token: 'tok-boot', platform: 'android' }]);
  });

  it('restore with a dead relay reports honestly and leaves the pref as the person set it', async () => {
    const storage = fakeStorage(new Map([[WAKE_NUDGES_KEY, 'on']]));
    const relay = { registerPushToken: async () => { throw new Error('offline'); }, unregisterPushToken: async () => {} };
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: grantedPerm, setup: fakeSetup().setup } });
    const r = await w.restore();
    expect(r.restored).toBe(false);
    expect(r.reason).toBe('relay-refused');
    expect(storage.map.get(WAKE_NUDGES_KEY)).toBe('on');   // intent stands; the row shows the live truth
  });
});

// A build without push (the phone's expo-notifications stand-in): no prompt, no flip, nothing at the relay; the
// person's switch stays as it is for the build that has push (Fable 2026-12-22, L767).
describe('wakeNudges in a build without push', () => {
  it('restore and enable do nothing, and the switch stays as the person left it', async () => {
    const storage = fakeStorage();
    const relay = fakeRelay();
    let asked = 0;
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { inBuild: () => false, requestPermission: async () => { asked += 1; return { granted: false }; }, setup: fakeSetup().setup } });
    expect(await w.restore()).toMatchObject({ restored: false, reason: 'not-in-build' });
    expect(await w.enable()).toMatchObject({ ok: false, code: 'not-in-build' });
    expect(asked).toBe(0);
    expect(storage.map.has(WAKE_NUDGES_KEY)).toBe(false);
    expect(relay.calls.registered).toHaveLength(0);
  });
});

// OFF IS OFF AT ONCE, ALSO WITHOUT A CONNECTION (2026-12-22, a Samsung walk). disable() awaited the relay's unregister
// before it saved "off", and RelayTransport waits for a connection first: on a phone with no connection point the
// switch never went off. The relay is told when it can be; the person's choice is saved first.
describe('wakeNudges.disable without a connection', () => {
  it('saves off and resolves while the relay never answers, and still asks the relay to forget the token', async () => {
    const storage = fakeStorage(new Map([[WAKE_NUDGES_KEY, 'on']]));
    let asked = 0;
    const relay = { registerPushToken: async () => {}, unregisterPushToken: () => { asked += 1; return new Promise(() => {}); } };
    const w = createWakeNudges({ agent: {}, relay, asyncStorage: storage, deps: { requestPermission: grantedPerm, setup: fakeSetup().setup } });
    const done = await Promise.race([w.disable().then(() => 'resolved'), new Promise((r) => setTimeout(() => r('hung'), 200))]);
    expect(done).toBe('resolved');
    expect(await readWakeNudgesPref(storage)).toBe(false);
    expect(asked).toBe(1);
  });
});
