/**
 * A RELAY'S TESTER CODE, kept with that relay's address. An operator who hands out one shared code makes their relay
 * take only devices that carry it (`@onderling/relay` testerAdmission.js); this keeps the codes a person was given, in
 * the device vault (sealed), one per relay address, so a code is sent to its own relay and never to another.
 *
 * Read by the transport at each register (`relayAdmissionCode`, the secure agent). Never shown after entry: the
 * surfaces see only WHETHER a relay has a code (`has`), never the code; it is never logged and never part of an error.
 * The agent holds the one store; the shells and the box reach it through the `set-relay-code` op.
 */
import { storageName } from './storageRegister.js';
import { normalizeRelayUrl } from './relayPref.js';
import { keepRelayCode } from './inviteDeepLink.js';

/** The vault key the codes sit under (one JSON map: relay address → code). */
export const RELAY_CODES_VAULT_KEY = storageName('vaultRelayCodes');

/**
 * The relay's refusal of THIS url, recorded at or after `since` (the connect a save just made), or null: what the
 * shells put on a save's result as `refused` (`relaySavedLine` says it). The reason only, never the code.
 */
export function relayRefusalSince(agent, url, since = 0) {
  const r = agent?.relayAdmissionRefusal?.() ?? null;
  if (!r || !url || normalizeRelayUrl(String(r.relayUrl ?? '')) !== normalizeRelayUrl(String(url))) return null;
  return (r.at ?? 0) >= since ? r.reason ?? null : null;
}

/** The shortest code worth sending: a relay refuses one shorter than its own minimum anyway. */
const MIN_CODE = 1;

/**
 * @param {object} a
 * @param {{get: Function, set: Function, delete?: Function}|null} a.vault  the device vault (sealed)
 */
export function createRelayCodes({ vault }) {
  const codes = new Map();   // normalised relay address → code
  const keyOf = (url) => normalizeRelayUrl(String(url ?? '')) || null;
  const persist = async () => {
    if (!vault?.set) return;
    await vault.set(RELAY_CODES_VAULT_KEY, JSON.stringify(Object.fromEntries(codes)));
  };
  return {
    /** Read the stored codes once, before a relay is dialled. */
    async load() {
      let raw = null;
      try { raw = await vault?.get?.(RELAY_CODES_VAULT_KEY); } catch { raw = null; }
      let parsed = {};
      try { parsed = typeof raw === 'string' && raw ? JSON.parse(raw) : {}; } catch { parsed = {}; }
      for (const [url, code] of Object.entries(parsed ?? {})) {
        const k = keyOf(url);
        if (k && typeof code === 'string' && code.length >= MIN_CODE) codes.set(k, code);
      }
      return codes.size;
    },
    /** The code for this relay, or null. For the transport only: never put it on a screen or in a log. */
    codeFor(url) { const k = keyOf(url); return k ? codes.get(k) ?? null : null; },
    /** Does this relay have a code here (what a surface may say)? */
    has(url) { const k = keyOf(url); return !!(k && codes.has(k)); },
    /** Keep `code` for this relay; an empty code clears it. @returns whether a code is now kept */
    async set(url, code) {
      const k = keyOf(url);
      if (!k) return false;
      const c = typeof code === 'string' ? code.trim() : '';
      if (c.length >= MIN_CODE) codes.set(k, c); else codes.delete(k);
      await persist();
      return codes.has(k);
    },
  };
}

/**
 * WHAT THE RELAY ANSWERED, for the agent: the tester codes it sends (`secureAgentOpts`, handed to the secure agent),
 * the relay's refusal of this device's register, and the last connect's outcome (`outcome`, written by
 * `connectPeerTransport`). `surface` is what the agent exposes:
 *   • `relayConnectOutcome()` — `{ url, ok, waited, status, error?, at }`, or null before any connect. `ok` is true only
 *     when the relay's socket was open once the connect returned; a connect that did not wait says `waited: false`. A
 *     line that says "Connected via" reads this, never the call's return.
 *   • `relayAdmissionRefusal()` — `{ relayUrl, reason, at }` of the last relay that refused for its code (never the code).
 *   • `relayCodes` — the `set-relay-code` op's store; read a code only to send it.
 * @param {{vault: object}} a  the device vault
 */
export async function openRelayAnswers({ vault }) {
  const relayCodes = createRelayCodes({ vault });
  await relayCodes.load();
  let refusal = null;
  const answers = {
    outcome: null,
    secureAgentOpts: {
      relayAdmissionCode: (url) => relayCodes.codeFor(url),
      onRelayAdmissionRefused: (info) => { refusal = { relayUrl: info?.relayUrl ?? null, reason: info?.reason ?? null, at: Date.now() }; },
    },
    surface: {
      relayConnectOutcome: () => (answers.outcome ? { ...answers.outcome } : null),
      relayAdmissionRefusal: () => (refusal ? { ...refusal } : null),
      relayCodes,
    },
  };
  return answers;
}

/**
 * The Connection field's save, both shells: a tester code typed beside the address is kept for THAT address first (the
 * one op, `set-relay-code`), then the relay setting is applied (`apply`: saves, dials, says what answered), so the
 * first register already carries it. A blank code leaves a kept one as it is; an emptied address keeps no code.
 * @param {{callSkill: Function, apply: (url: string) => Promise<object>, url: string, code?: string|null}} a
 * @returns {Promise<object>} what `apply` answered
 */
export async function saveRelayWithCode({ callSkill, apply, url, code = null }) {
  const address = String(url ?? '').trim();
  const typed = typeof code === 'string' ? code.trim() : '';
  if (address && typed) await keepRelayCode(callSkill, { relayUrl: address, relayCode: typed });
  return apply(address);
}
