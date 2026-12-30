/**
 * @onderling/oidc-session-rn/hook — the React hook half of the
 * substrate.
 *
 * Imported separately so the default export (no Expo / React deps)
 * can be loaded by unit-test runners that don't have those
 * peer-deps installed (or where vitest's transform stumbles on
 * expo-auth-session's TypeScript).
 *
 * Apps integrating sign-in import from this subpath:
 *
 *   import { useOidcSignIn } from '@onderling/oidc-session-rn/hook';
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser  from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { loadOrRegisterClient, clearStoredClient } from './src/dcr.js';
import { authBrowserPackage } from './src/authBrowser.js';
import { authRequestConfig } from './src/authRequest.js';
import {
  completeSignIn as pureCompleteSignIn,
  DEFAULT_INRUPT_ISSUER,
  DEFAULT_SCOPES,
  _resolveDiscoveryFn,
  _resolveExchangeFn,
} from './src/completeSignIn.js';
import { forIssuer, issuerReady } from './src/issuerState.js';

WebBrowser.maybeCompleteAuthSession();

/**
 * True when an AuthSession result/error indicates the IdP rejected
 * our DCR client_id (expired / GC'd / redirect-uri mismatch) rather
 * than the user cancelling.
 *
 * RFC 7591 dynamic clients have NO guaranteed lifetime — Inrupt GCs
 * them — and `loadOrRegisterClient` caches the id write-once in
 * SecureStore, so a stale id makes EVERY subsequent sign-in fail
 * with `invalid_client` (HTTP 401) until the cache is purged.  We
 * detect that explicit signal (never a bare cancel/dismiss, which
 * must NOT nuke a still-valid client) and self-heal.
 */
function _looksLikeStaleClient(text) {
  if (!text) return false;
  const s = String(text).toLowerCase();
  return s.includes('invalid_client')
      || s.includes('invalid client')
      || s.includes('unauthorized_client')
      || s.includes('unknown client')
      || s.includes('client not found');
}

function _resultIsStaleClient(result) {
  if (!result || result.type === 'success') return false;
  const p = result.params || {};
  return _looksLikeStaleClient(p.error)
      || _looksLikeStaleClient(p.error_description)
      || _looksLikeStaleClient(result.error?.code)
      || _looksLikeStaleClient(result.error?.message)
      || _looksLikeStaleClient(result.error?.description);
}

function _errorIsStaleClient(err) {
  if (!err) return false;
  const b = err.body || {};
  return _looksLikeStaleClient(err.code)
      || _looksLikeStaleClient(err.message)
      || _looksLikeStaleClient(err.error)
      || _looksLikeStaleClient(err.error_description)
      || _looksLikeStaleClient(b.error)
      || _looksLikeStaleClient(b.error_description);
}

const _STALE_CLIENT_MSG =
  'Your sign-in registration with the pod provider had expired; the '
  + 'app re-registered automatically. Please tap Sign in again.';

async function discoverIssuer(issuer) {
  const stub = _resolveDiscoveryFn();
  if (stub) return stub(issuer);
  return AuthSession.fetchDiscoveryAsync(issuer);
}

async function exchange(args) {
  const stub = _resolveExchangeFn();
  if (stub) return stub(args);
  return AuthSession.exchangeCodeAsync(args.config, args.discovery);
}

/**
 * The hook drives the whole sign-in flow.  See package README for
 * usage.  Pre-binds `scheme` (e.g. 'folio', 'pinboard') so the redirect
 * URI and DCR cache key are namespaced per app.
 */
export function useOidcSignIn({
  issuer    = DEFAULT_INRUPT_ISSUER,
  scheme,
  path      = 'auth/callback',
  clientId  = null,
  scopes    = DEFAULT_SCOPES,
  clientName,
  onWarning,
}) {
  if (typeof scheme !== 'string' || !scheme) {
    throw new Error('useOidcSignIn: scheme is required (e.g. "folio", "pinboard")');
  }
  const effectiveClientName = clientName ?? `${scheme} (mobile)`;

  // PER ISSUER (src/issuerState.js): each is `{ issuer, value }` and counts only while `issuer` is still the one handed
  // in. A provider picked later gets its own discovery and its own client, never the previous provider's.
  const [discovered, setDiscovered] = useState(null);
  const [client, setClient] = useState(null);
  const discovery = forIssuer(discovered, issuer);
  const resolvedClientId = clientId || forIssuer(client, issuer);
  const setResolvedClientId = (id) => setClient(id ? { issuer, value: id } : null);
  const [lastError, setLastError]   = useState(null);
  // ASK AGAIN: a discovery or a client registration that FAILED is not re-run while the issuer stays the same (the
  // effects below run on a changed issuer), so after one "Network request failed" every later sign-in in that app run
  // waited for an answer nobody asked for and showed the old error (the phone walks, 2026-11-30). `askAgain` clears the
  // error and bumps this attempt, which both effects depend on.
  const [attempt, setAttempt] = useState(0);

  // Whether the active client_id came from the write-once SecureStore
  // cache (vs. a fresh DCR registration this session).  A cached
  // client that yields a no-redirect `dismiss` is almost certainly
  // stale/GC'd at the IdP — Inrupt shows an HTML "invalid client"
  // page rather than an OAuth error redirect, so the prompt result
  // carries NO error params and the failure is otherwise
  // indistinguishable from a user cancel.  We use this provenance
  // signal to auto-recover.  A *fresh* client that dismisses is
  // treated as a genuine cancel (no clear → no clear/cancel loop).
  const clientFromCacheRef = useRef(false);

  const redirectUri = useMemo(
    () => AuthSession.makeRedirectUri({ scheme, path, native: `${scheme}://${path}` }),
    [scheme, path],
  );

  useEffect(() => {
    let cancelled = false;
    discoverIssuer(issuer)
      .then((d) => { if (!cancelled) setDiscovered({ issuer, value: d }); })
      .catch((err) => {
        if (!cancelled) {
          setLastError(err);
          onWarning?.(`useOidcSignIn: discovery failed: ${err?.message ?? err}`);
        }
      });
    return () => { cancelled = true; };
  }, [issuer, onWarning, attempt]);

  useEffect(() => {
    if (clientId) return;
    if (!discovery) return;
    if (resolvedClientId) return;

    let cancelled = false;
    loadOrRegisterClient({
      issuer,
      discovery,
      redirectUri,
      store: SecureStore,
      clientName: effectiveClientName,
      scopes,
      keyPrefix: scheme,
      onResolve: ({ fromCache }) => { clientFromCacheRef.current = !!fromCache; },
    })
      .then((id) => {
        if (!cancelled) setClient({ issuer, value: id });
      })
      .catch((err) => {
        if (!cancelled) {
          setLastError(err);
          onWarning?.(`useOidcSignIn: DCR failed: ${err?.message ?? err}`);
        }
      });
    return () => { cancelled = true; };
  }, [clientId, discovery, issuer, redirectUri, resolvedClientId, scopes, scheme, effectiveClientName, onWarning, attempt]);

  const [request, , promptAsync] = AuthSession.useAuthRequest(
    authRequestConfig({
      clientId:     resolvedClientId ?? redirectUri,
      scopes,
      redirectUri,
      responseType: AuthSession.ResponseType.Code,
    }),
    discovery,
  );

  const signIn = useCallback(async () => {
    if (!discovery) {
      throw Object.assign(
        new Error('useOidcSignIn: issuer discovery not yet complete'),
        { code: 'DISCOVERY_PENDING' },
      );
    }
    if (!resolvedClientId) {
      throw Object.assign(
        new Error('useOidcSignIn: client registration not yet complete'),
        { code: 'CLIENT_ID_PENDING' },
      );
    }
    if (!request) {
      throw Object.assign(
        new Error('useOidcSignIn: auth request not yet built'),
        { code: 'REQUEST_PENDING' },
      );
    }

    const recoverStaleClient = async (cause) => {
      // Purge the poisoned cache + force the DCR effect to re-register
      // a fresh client_id on the next render.  Surfaced as a typed,
      // actionable error so the app's existing error UI tells the user
      // to retry — automatic recovery, no reliance on a manual reset.
      await clearStoredClient(issuer, SecureStore, scheme).catch(() => {});
      setResolvedClientId(null);
      return Object.assign(new Error(_STALE_CLIENT_MSG), {
        code: 'AUTH_CLIENT_STALE',
        recovered: true,
        ...(cause ? { cause } : {}),
      });
    };

    // ANDROID: the sign-in opens in a custom tab that hands the redirect back to the app (Chrome when installed): a
    // default browser that loads the custom-scheme redirect as a page left the sign-in stranded (src/authBrowser.js)
    let browserPackage;
    if (Platform.OS === 'android' && typeof WebBrowser.getCustomTabsSupportingBrowsersAsync === 'function') {
      try { browserPackage = authBrowserPackage(await WebBrowser.getCustomTabsSupportingBrowsersAsync()); } catch { browserPackage = undefined; }
    }
    const result = await promptAsync({ showInRecents: false, ...(browserPackage ? { browserPackage } : {}) });

    // Stale client_id rejected at the /authorize step — explicit
    // OAuth-error form (some IdPs DO redirect back with
    // `error=invalid_client`).
    if (_resultIsStaleClient(result)) {
      throw await recoverStaleClient();
    }

    // Inrupt renders an HTML "invalid client" page (HTTP 401) instead
    // of an OAuth error redirect, so an invalid client_id surfaces as
    // a bare `{type:'dismiss'}` with NO error/params — identical to a
    // user cancel.  We can't tell from the result, but we DO know the
    // client's provenance: a CACHED client_id that produces a
    // no-redirect non-success is almost certainly stale/GC'd at the
    // IdP.  Purge + force re-registration so the next tap uses a fresh
    // client.  (A FRESH client that dismisses is left as a genuine
    // cancel below — so this can't loop, and if a fresh client also
    // fails we learn it's a registration-param problem, not staleness.)
    if (result?.type !== 'success' && clientFromCacheRef.current) {
      clientFromCacheRef.current = false;
      throw await recoverStaleClient();
    }

    try {
      return await pureCompleteSignIn({
        result, request, discovery, redirectUri,
        clientId: resolvedClientId,
        issuer,
        exchange,
      });
    } catch (err) {
      // Stale client_id rejected at the /token exchange step.
      if (_errorIsStaleClient(err)) {
        throw await recoverStaleClient(err);
      }
      throw err;
    }
  }, [discovery, request, promptAsync, redirectUri, resolvedClientId, issuer, scheme]);

  /** Ask the provider again after a failed discovery or registration: the next answer (or error) is this try's own. */
  const askAgain = useCallback(() => {
    setLastError(null);
    setAttempt((n) => n + 1);
  }, []);

  const resetClient = useCallback(async () => {
    setLastError(null);
    try {
      await clearStoredClient(issuer, SecureStore, scheme);
    } catch (err) {
      onWarning?.(`useOidcSignIn.resetClient: clear failed: ${err?.message ?? err}`);
    }
    setResolvedClientId(null);
  }, [issuer, onWarning, scheme]);

  return {
    ready: issuerReady({ issuer, discovered, client, request, fixedClientId: clientId }),
    // the issuer this state is for: a caller that changed the prop waits until this is the new one AND `ready`
    issuer,
    discovery,
    clientId: resolvedClientId,
    request,
    redirectUri,
    signIn,
    resetClient,
    askAgain,
    lastError,
  };
}
