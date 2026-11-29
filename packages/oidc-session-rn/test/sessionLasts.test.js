/**
 * A pod sign-in must outlive its access token. Found on a phone: after a cold start a day later the session held a
 * webid and an access token 24 h expired and NO refresh token, so nothing could write to the pod, and nothing said so.
 * Two causes, two pins:
 *   - the sign-in request asks consent, so a provider honours `offline_access` and hands out a refresh token;
 *   - a restore that finds an expired access token and a usable refresh token refreshes, and `canAuthenticate()`
 *     is the one answer to "can this session reach the pod" (true offline too, while a refresh token is held).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { OidcSessionRN } from '../src/OidcSessionRN.js';
import { authRequestConfig } from '../src/authRequest.js';

function buildStore(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItemAsync:    vi.fn(async (k) => (m.has(k) ? m.get(k) : null)),
    setItemAsync:    vi.fn(async (k, v) => { m.set(k, String(v)); }),
    deleteItemAsync: vi.fn(async (k) => { m.delete(k); }),
    _peek: () => Object.fromEntries(m),
  };
}

const past = String(Date.now() - 24 * 3600_000);
const expiredWithRefresh = {
  'basis-oidc-access-token':  'OLD',
  'basis-oidc-expires-at':    past,
  'basis-oidc-refresh-token': 'R1',
  'basis-oidc-issuer':        'https://idp.test',
  'basis-oidc-client-id':     'client-1',
  'basis-oidc-webid':         'https://pod.test/me#me',
};

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function idpFetch({ tokenStatus = 200 } = {}) {
  return vi.fn(async (url) => {
    if (String(url).endsWith('/.well-known/openid-configuration')) {
      return new Response(JSON.stringify({ token_endpoint: 'https://idp.test/token' }), { status: 200 });
    }
    if (tokenStatus !== 200) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: tokenStatus });
    return new Response(JSON.stringify({ access_token: 'NEW', refresh_token: 'R2', expires_in: 600 }), { status: 200 });
  });
}

describe('the sign-in request asks consent when it asks offline access', () => {
  it('carries prompt=consent with offline_access, so the provider issues a refresh token', () => {
    const c = authRequestConfig({ clientId: 'c', scopes: ['openid', 'webid', 'offline_access'], redirectUri: 'x://cb' });
    expect(c.prompt).toBe('consent');
    expect(c.scopes).toContain('offline_access');
    expect(c.usePKCE).toBe(true);
  });
  it('does not ask consent when no offline access is asked', () => {
    const c = authRequestConfig({ clientId: 'c', scopes: ['openid', 'webid'], redirectUri: 'x://cb' });
    expect(c.prompt).toBeUndefined();
  });
});

describe('a restore with an expired access token and a refresh token', () => {
  it('refreshes and resolves true; the session is authenticated afterwards', async () => {
    globalThis.fetch = idpFetch();
    const s = buildStore(expiredWithRefresh);
    const sess = new OidcSessionRN({ store: s, appId: 'basis' });
    expect(await sess.restoreFromVault()).toBe(true);
    expect(sess.isAuthenticated()).toBe(true);
    expect(sess.canAuthenticate()).toBe(true);
    expect(s._peek()['basis-oidc-access-token']).toBe('NEW');
  });

  it('offline: the refresh cannot run, the restore still resolves true and canAuthenticate holds', async () => {
    globalThis.fetch = vi.fn(async () => { throw new TypeError('Network request failed'); });
    const sess = new OidcSessionRN({ store: buildStore(expiredWithRefresh), appId: 'basis' });
    expect(await sess.restoreFromVault()).toBe(true);
    expect(sess.isAuthenticated()).toBe(false);
    expect(sess.canAuthenticate()).toBe(true);
  });

  it('the provider refuses the refresh token: it is dropped, the restore resolves false, the sign-in has expired', async () => {
    globalThis.fetch = idpFetch({ tokenStatus: 400 });
    const s = buildStore(expiredWithRefresh);
    const sess = new OidcSessionRN({ store: s, appId: 'basis' });
    expect(await sess.restoreFromVault()).toBe(false);
    expect(sess.canAuthenticate()).toBe(false);
    expect(sess.webid).toBe('https://pod.test/me#me');
    expect(s._peek()['basis-oidc-refresh-token']).toBeUndefined();
  });
});

describe('a provider that is down is not a provider that refuses', () => {
  it('a 503 at the token endpoint keeps the refresh token (the restore resolves true, canAuthenticate holds)', async () => {
    globalThis.fetch = idpFetch({ tokenStatus: 503 });
    const s = buildStore(expiredWithRefresh);
    const sess = new OidcSessionRN({ store: s, appId: 'basis' });
    expect(await sess.restoreFromVault()).toBe(true);
    expect(sess.canAuthenticate()).toBe(true);
    expect(s._peek()['basis-oidc-refresh-token']).toBe('R1');
  });
});

describe('canAuthenticate', () => {
  it('an expired access token and NO refresh token: false (the phone that was found)', async () => {
    const sess = new OidcSessionRN({ store: buildStore({
      'basis-oidc-access-token': 'OLD', 'basis-oidc-expires-at': past, 'basis-oidc-webid': 'https://pod.test/me#me',
      'basis-oidc-issuer': 'https://idp.test', 'basis-oidc-client-id': 'client-1',
    }), appId: 'basis' });
    expect(await sess.restoreFromVault()).toBe(false);
    expect(sess.canAuthenticate()).toBe(false);
  });
  it('a refresh token without an issuer or client cannot refresh: false', async () => {
    const sess = new OidcSessionRN({ store: buildStore({ 'basis-oidc-refresh-token': 'R' }), appId: 'basis' });
    expect(await sess.restoreFromVault()).toBe(false);
    expect(sess.canAuthenticate()).toBe(false);
  });
});
