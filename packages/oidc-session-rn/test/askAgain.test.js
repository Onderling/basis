/**
 * A FAILED START IS ASKED AGAIN. The sign-in hook discovers the provider and registers a client in effects that ran only
 * when the issuer changed; after one "Network request failed" (the phone walks of 2026-11-30, a pulled forward) every
 * later sign-in in that app run waited for an answer nobody asked for, and showed the old error until a restart.
 * `askAgain` clears the error and runs both again, so the next answer, or the next error, is that try's own.
 *
 * The real hook, driven by a minimal hooks runtime (useState · useEffect · useRef · useMemo · useCallback): it renders,
 * runs the effects whose dependencies changed, and renders again on a state change.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const runtime = vi.hoisted(() => {
  const rt = { slots: [], i: 0, effects: [], pending: [], render: null, out: null, dirty: false };
  rt.useState = (init) => {
    const k = rt.i++;
    if (!(k in rt.slots)) rt.slots[k] = typeof init === 'function' ? init() : init;
    const set = (v) => { rt.slots[k] = typeof v === 'function' ? v(rt.slots[k]) : v; rt.dirty = true; queueMicrotask(() => rt.flush()); };
    return [rt.slots[k], set];
  };
  rt.useRef = (init) => { const k = rt.i++; if (!(k in rt.slots)) rt.slots[k] = { current: init }; return rt.slots[k]; };
  rt.useMemo = (fn, deps) => {
    const k = rt.i++;
    const prev = rt.slots[k];
    if (!prev || !deps || deps.some((d, j) => !Object.is(d, prev.deps[j]))) rt.slots[k] = { value: fn(), deps };
    return rt.slots[k].value;
  };
  rt.useCallback = (fn, deps) => rt.useMemo(() => fn, deps);
  rt.useEffect = (fn, deps) => {
    const k = rt.i++;
    const prev = rt.slots[k];
    if (!prev || !deps || deps.some((d, j) => !Object.is(d, prev.deps[j]))) {
      rt.slots[k] = { deps, cleanup: prev?.cleanup ?? null };
      rt.pending.push(() => { try { rt.slots[k].cleanup?.(); } catch { /* */ } rt.slots[k].cleanup = fn() ?? null; });
    }
  };
  rt.renderOnce = () => {
    rt.i = 0; rt.dirty = false; rt.pending = [];
    rt.out = rt.render();
    const run = rt.pending; rt.pending = [];
    for (const e of run) e();
  };
  rt.flush = () => { if (rt.dirty) rt.renderOnce(); };
  rt.reset = () => { rt.slots = []; rt.i = 0; rt.pending = []; rt.out = null; rt.dirty = false; };
  return rt;
});

vi.mock('react', () => ({
  useState: runtime.useState, useEffect: runtime.useEffect, useRef: runtime.useRef,
  useMemo: runtime.useMemo, useCallback: runtime.useCallback,
}));
vi.mock('expo-auth-session', () => ({
  makeRedirectUri: ({ native }) => native,
  ResponseType: { Code: 'code' },
  // the request expo-auth-session builds: the client id, and a URL made from the discovery's authorize endpoint
  useAuthRequest: (config, discovery) => [discovery ? { clientId: config.clientId, url: `${discovery.authorizationEndpoint}?client_id=${config.clientId}` } : null, null, async () => ({ type: 'dismiss' })],
  fetchDiscoveryAsync: async () => { throw new Error('the stub answers'); },
}));
vi.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
const dcr = vi.hoisted(() => ({ register: null }));
vi.mock('../src/dcr.js', () => ({
  loadOrRegisterClient: (...a) => dcr.register(...a),
  clearStoredClient: async () => {},
}));

const { useOidcSignIn } = await import('../hook.js');
const { _setDiscoveryFn } = await import('../src/completeSignIn.js');

const ISSUER = 'http://localhost:3000/';
const DISCOVERY = { authorizationEndpoint: 'http://localhost:3000/.oidc/auth', tokenEndpoint: 'http://localhost:3000/.oidc/token' };
const settle = () => new Promise((r) => setTimeout(r, 0));
const onWarning = () => {};   // one function for every render, as a screen holds it (a new one each render re-runs discovery)
async function mount() {
  runtime.reset();
  runtime.render = () => useOidcSignIn({ issuer: ISSUER, scheme: 'basis', onWarning });
  runtime.renderOnce();
  for (let i = 0; i < 6; i += 1) await settle();
  return () => runtime.out;
}

describe('a failed start is asked again', () => {
  beforeEach(() => { _setDiscoveryFn(null); dcr.register = async () => 'client-1'; });

  it('a discovery that failed once is asked again, and the hook becomes ready', async () => {
    let calls = 0;
    _setDiscoveryFn(async () => { calls += 1; if (calls === 1) throw new Error('Network request failed'); return DISCOVERY; });
    const hook = await mount();
    expect(hook().ready).toBe(false);
    expect(hook().lastError?.message).toBe('Network request failed');
    hook().askAgain();
    for (let i = 0; i < 6; i += 1) await settle();
    expect(calls, 'the provider was asked again').toBe(2);
    expect(hook().lastError, 'the old error is gone').toBe(null);
    expect(hook().ready).toBe(true);
  });

  it('a client registration that failed once is asked again', async () => {
    _setDiscoveryFn(async () => DISCOVERY);
    let regs = 0;
    dcr.register = async () => { regs += 1; if (regs === 1) throw new Error('Network request failed'); return 'client-2'; };
    const hook = await mount();
    expect(hook().ready).toBe(false);
    hook().askAgain();
    for (let i = 0; i < 6; i += 1) await settle();
    expect(regs).toBe(2);
    expect(hook().ready).toBe(true);
    expect(hook().clientId).toBe('client-2');
  });

  it('the error after asking again is that try\'s own, never the old one', async () => {
    let calls = 0;
    _setDiscoveryFn(async () => { calls += 1; throw new Error(calls === 1 ? 'Network request failed' : 'the provider answered 503'); });
    const hook = await mount();
    hook().askAgain();
    for (let i = 0; i < 6; i += 1) await settle();
    expect(hook().lastError?.message).toBe('the provider answered 503');
  });
});
