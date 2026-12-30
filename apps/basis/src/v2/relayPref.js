import { relayAddressRefusal } from '@onderling/core';
import { storageName } from './storageRegister.js';   // every storage name from the one register
// The member's IN-APP relay URL — so the cross-peer relay (packages/relay) can be pointed at a reachable
// server from the SETTINGS UI, not only the build-time env var (VITE_/EXPO_PUBLIC_CIRCLE_RELAY_URL). One
// per member/device (user-global, not per-circle), persisted via an injectable load/save: localStorage on
// web, AsyncStorage on mobile. Empty ⇒ fall back to the env var (`resolveRelayUrl`), so existing installs
// with the env set are unchanged and a fresh install can configure the relay without a rebuild.
//
// Mirrors the userLlmDefault store shape (createStore + per-platform IO adapters) so the two settings feel
// the same in the Mij/My-data screen.

// pre-boot cache of relay.url
const STORAGE_KEY = storageName('relayUrl');

/** Coerce raw input to a usable relay URL (wss, or plain ws on the own network: `relayAddressRefusal`), or '' (blank ⇒ use the env fallback). */
export function normalizeRelayUrl(raw) {
  const s = (typeof raw === 'string' ? raw : '').trim();
  if (!s) return '';
  // Accept only websocket schemes — the relay transport is a WebSocket broker.
  if (!/^wss?:\/\/.+/i.test(s)) return '';
  try {
    const u = new URL(s);
    if (relayAddressRefusal(s) !== null) return '';
    return u.toString().replace(/\/$/, '');   // drop a trailing slash for stable comparison
  } catch { return ''; }
}

/**
 * The relay URL to actually use — the FIRST valid candidate in precedence order, else null. Each
 * candidate is normalized (ws://|wss:// or dropped). Variadic so the precedence chain can grow without a
 * refactor. Today's callers pass `(deviceSetting, envUrl)`; when circles can pin a relay (see
 * REMAINING-WORK "per-circle relay") the chain becomes `(circleRelay, deviceSetting, envUrl, discovered)`
 * — a circle's shared meeting-point relay wins over a member's personal default.
 * @param {...(string|null|undefined)} candidates  in precedence order (most-specific first)
 * @returns {string|null}
 */
export function resolveRelayUrl(...candidates) {
  for (const c of candidates) {
    const url = normalizeRelayUrl(c);
    if (url) return url;
  }
  return null;
}

/**
 * @param {{ load?: () => any|Promise<any>, save?: (v:string) => void|Promise<void> }} [io]
 * @returns {{ get: () => Promise<string>, set: (url:string) => Promise<string> }}
 *   get/set the normalized relay URL string ('' = unset ⇒ env fallback).
 */
export function createRelayPrefStore({ load, save } = {}) {
  const read = async () => {
    let raw = null;
    try { raw = load ? await load() : null; } catch { raw = null; }
    return normalizeRelayUrl(raw);
  };
  return {
    get: read,
    async set(url) {
      const next = normalizeRelayUrl(url);
      if (save) { try { await save(next); } catch { /* best-effort persist */ } }
      return next;
    },
  };
}

/** localStorage-backed IO (web). */
export function localStorageRelayIo(storage = globalThis.localStorage) {
  return {
    load: () => { try { return storage?.getItem(STORAGE_KEY) ?? null; } catch { return null; } },
    save: (v) => { try { if (v) storage?.setItem(STORAGE_KEY, v); else storage?.removeItem(STORAGE_KEY); } catch { /* ignore */ } },
  };
}

/** AsyncStorage-backed IO (mobile). Pass the `@react-native-async-storage/async-storage` instance. */
export function asyncStorageRelayIo(AsyncStorage) {
  return {
    load: async () => { try { return (await AsyncStorage?.getItem(STORAGE_KEY)) ?? null; } catch { return null; } },
    save: async (v) => { try { if (v) await AsyncStorage?.setItem(STORAGE_KEY, v); else await AsyncStorage?.removeItem(STORAGE_KEY); } catch { /* ignore */ } },
  };
}

/** The reasons a relay gives for refusing a device its tester code, each with words (`circle.mydata.relay_refused_*`). */
export const ADMISSION_REFUSAL_WORDS = Object.freeze(['NEEDS_CODE', 'BAD_CODE', 'CODE_FULL']);

/** The Connection field's placeholder, both shells: a secure address (wss is required off one's own machine). */
export const RELAY_URL_PLACEHOLDER = 'wss://relay.example.org';

/**
 * What the Connection field says after a save, as a translation key and its values: one choice both shells paint.
 * An emptied field has NO connection point (never "connected via" nothing); `reload` is a host that applies the
 * address at the next start.
 * `reached: false` is a save whose relay did not answer within the wait (said as such, the app keeps trying).
 * `refused` is the relay's reason for turning this device away at its register (its operator's tester code:
 * NEEDS_CODE · BAD_CODE · CODE_FULL), said before "not reached" because it says what to do. `codeNotKept` is a save
 * whose host could not keep the tester code typed beside it: said out loud, never dropped in silence.
 * @param {{ ok?: boolean, effective?: string|null, error?: string, reload?: boolean, reached?: boolean, refused?: string|null, codeNotKept?: boolean }|null} r  the set-relay result
 * @returns {{ key: string, vars?: object }}
 */
export function relaySavedLine(r) {
  if (!r || r.ok === false || r.error) return { key: 'circle.mydata.relay_error', vars: { msg: r?.error || '' } };
  if (!r.effective) return { key: 'circle.mydata.relay_cleared' };
  // saved, dialled, and NOTHING ANSWERED within the wait: said as such, never "Connected via" (a closed port, or an adb
  // reverse with nothing behind it, answered the dial and not the relay)
  if (r.codeNotKept) return { key: 'circle.mydata.relay_code_not_kept', vars: { url: r.effective } };
  if (ADMISSION_REFUSAL_WORDS.includes(r.refused)) return { key: `circle.mydata.relay_refused_${r.refused}`, vars: { url: r.effective } };
  if (r.reached === false) return { key: 'circle.mydata.relay_not_reached', vars: { url: r.effective } };
  return r.reload
    ? { key: 'circle.mydata.relay_saved_reload', vars: { url: r.effective } }
    : { key: 'circle.mydata.relay_saved', vars: { url: r.effective } };
}
