/**
 * Privatemode provider — the confidential route, attested and encrypted by the vendor's SDK.
 *
 * Privatemode serves OpenAI-compatible chat completions inside a confidential VM. Its JS SDK
 * (`privatemode-ai`) verifies the deployment through remote attestation and encrypts every request
 * end-to-end on the caller's device, so no proxy stands between us and the enclave. This provider
 * is the Ollama provider (the OpenAI wire, tool-call recovery, timeouts) with its `fetch` swapped
 * for the SDK: one request shape, one parser, a different transport. Nothing about the SDK leaks
 * beyond this file.
 *
 * The key never lives in code: `PRIVATEMODE_API_KEY`, or the file `PRIVATEMODE_API_KEY_FILE`
 * (default `~/.privatemode-apikey`). A host may instead pass an `auth` provider (a rotating token
 * from a vending endpoint) — the shape for a semi-public route where no client holds the key.
 *
 * Node only today: the SDK's attestation code is a Wasm blob (28 MB), fine for a bot process,
 * not for a phone; a browser needs the SDK's explicit opt-in and a token-vending route first.
 */
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { ollamaProvider } from './ollama.js';

export const PRIVATEMODE_ENDPOINT = 'https://api.privatemode.ai';
/**
 * Measured 2026-10-03 with the assistant eval (72 Dutch/English fixtures through the bot's own door, reasoning low):
 * glm-5.3 70/72, glm-5.3-flash 70/72, gpt-oss-120b 57/72 (it adds only the first of several items, answers English in
 * Dutch, and promised a reminder the bot cannot send). Kimi, the earlier default, was retired by Privatemode
 * (v1.58.0, 2026-10). So the default is glm-5.3, with glm-5.3-flash as the fallback (`assistant.fallbackModel`).
 */
export const PRIVATEMODE_DEFAULT_MODEL = 'glm-5.3';

// the model family's reasoning switch: a pure module (the phone bundles it), re-exported here as before
export { reasoningBodyFor } from './reasoning.js';
import { reasoningBodyFor } from './reasoning.js';

/**
 * Read the key from the environment or the key file. Returns null when neither exists.
 * @param {{ env?: object, file?: string }} [a]
 */
export function readPrivatemodeKey({ env = process.env, file } = {}) {
  if (env.PRIVATEMODE_API_KEY) return String(env.PRIVATEMODE_API_KEY).trim();
  const f = file ?? env.PRIVATEMODE_API_KEY_FILE ?? path.join(homedir(), '.privatemode-apikey');
  try { const k = readFileSync(f, 'utf8').trim(); return k || null; } catch { return null; }
}

/**
 * One call into the SDK at a time, for the whole process. The SDK's attestation and secret refresh run in one Go/Wasm
 * program per process, and two calls that both meet an expired secret refresh it under one mutex: on a box that
 * deadlocked the program and killed the runner (a person's turn and the hourly key probe, a second apart). A box builds
 * two providers — the model and its fallback — each with its own client, so the gate belongs to the process, not to a
 * client. A caller whose signal aborts while it waits leaves the queue without entering the SDK.
 */
let sdkTail = Promise.resolve();
function oneAtATime(fn, signal) {
  const turn = sdkTail.then(() => {
    if (signal?.aborted) throw Object.assign(new Error('aborted while waiting for the SDK'), { name: 'AbortError' });
    return fn();
  });
  sdkTail = turn.then(() => {}, () => {});
  return turn;
}

/**
 * A `fetch`-shaped door onto the SDK: the caller POSTs an OpenAI chat-completions body, the SDK
 * attests, encrypts, sends, decrypts; the caller gets a Response-like object back. Only chat
 * completions are served; anything else answers 404 in the same shape.
 *
 * @param {object} client   a `PrivatemodeAI` instance (or any object with `chat.completions.create`)
 * @param {{ extraBody?: object, secret?: string|null }} [a]  fields merged into every body (e.g. `{ reasoning_effort: 'low' }`);
 *   `secret`: the key, cut out of any reason passed on
 */
export function privatemodeFetch(client, { extraBody = null, secret = null } = {}) {
  const respond = (status, payload) => ({
    ok: status >= 200 && status < 300, status,
    headers: { get: () => null },
    async json() { return payload; },
    async text() { return typeof payload === 'string' ? payload : JSON.stringify(payload); },
  });
  return async function fetchLike(url, init = {}) {
    if (!/\/chat\/completions\/?$/.test(String(url))) return respond(404, { error: 'unsupported_endpoint' });
    let body;
    try { body = init.body ? JSON.parse(init.body) : {}; } catch { return respond(400, { error: 'bad_json' }); }
    const { stream: _stream, ...rest } = body;   // the provider never streams
    try {
      const result = await oneAtATime(
        () => client.chat.completions.create({ ...rest, ...(extraBody ?? {}) }, init.signal ? { signal: init.signal } : undefined),
        init.signal,
      );
      return respond(200, result);
    } catch (err) {
      const { status, reason } = sdkFailure(err, { secret });
      return respond(status, reason);
    }
  };
}

/**
 * What a failed SDK call answered, as a status and one line. The SDK's OpenAI client wraps every failure of its own
 * transport (attestation, the key at the secret service, the network) as "Connection error." with no status, and keeps
 * the real answer in `err.cause` — a refused key reads "… doing attest request: Unauthorized (status code: 401)"
 * (measured 2026-12-28). Without the cause a refused key and a dead route looked alike, and the box blamed neither.
 * So: the error's own status, else the cause's "status code: NNN", else 502; the reason is the message, with the
 * cause's last line after it. The key, should a message ever carry it, is cut out.
 * @param {any} err  @param {{ secret?: string|null }} [o]
 * @returns {{ status: number, reason: string }}
 */
export function sdkFailure(err, { secret = null } = {}) {
  const causeText = err?.cause ? String(err.cause?.message ?? err.cause) : '';
  const fromCause = Number(/status code:?\s*(\d{3})/i.exec(causeText)?.[1]) || 0;
  const status = Number(err?.status) || (fromCause >= 400 && fromCause < 600 ? fromCause : 502);
  const lastLine = causeText.split('\n').map((l) => l.trim().replace(/^#\d+:\s*/, '')).filter(Boolean).pop() ?? '';
  const message = String(err?.message ?? err ?? 'failed').trim();
  let reason = lastLine && !message.includes(lastLine) ? `${message} (${lastLine})` : message;
  if (secret) reason = reason.split(String(secret)).join('…');
  return { status, reason: reason.slice(0, 300) };
}

/**
 * Privatemode's prompt cache is ON per API KEY even with no `cache_salt` (measured 2026-11-17, four calls on one key: the
 * second unsalted call had 4,352 of 4,598 prompt tokens cached); a salt (≥256 bits, kept private) SPLITS that cache:
 * requests with the same salt share one, a fresh salt starts cold. One cache per PERSON, not per key: a cache shared by the household would let one person learn,
 * by how fast an answer comes, whether another sent the same words. So the salt is derived from the box's secret and the
 * request's `cacheKey` (the person's thread) — HMAC-SHA256: neither the secret nor whose it is can be read off it.
 * A request without a key gets the box's own salt.
 * Written as base64url (43 characters of A-Z a-z 0-9 - _): the provider refuses a salt longer than 128 characters or
 * holding '@', '/', '\\' or NUL (HTTP 400), and plain base64 carries '/' for most inputs — a box's key check and the
 * turns of every person whose salt held one were refused, and the bot answered without a model.
 * @param {string} secret
 * @param {string|null} [cacheKey]
 */
export function cacheSaltFor(secret, cacheKey = null) {
  return createHmac('sha256', String(secret)).update(`prompt-cache:${cacheKey ?? ''}`).digest('base64url');
}

/**
 * Build the provider.
 * @param {object} [a]
 * @param {string} [a.apiKey]         explicit key (else env/file via `readPrivatemodeKey`)
 * @param {Function} [a.auth]         SDK `auth` provider (rotating credential) — instead of a key
 * @param {string} [a.model]
 * @param {'off'|'low'|'on'} [a.thinking='off']  the model's reasoning: off (Kimi/Gemma switch, gpt-oss low), low, or on (model default)
 * @param {object} [a.client]         an injected SDK client (tests)
 * @param {object} [a.sdk]            an injected SDK module `{ PrivatemodeAI }` (tests / lazy load)
 * @param {number} [a.timeoutMs]
 * @param {object} [a.defaultOptions]
 * @param {string} [a.cacheSalt]      the box's prompt-cache secret: set → caching on, a salt per person (`cacheSaltFor`)
 * @returns {Promise<import('../types.js').LlmProvider>}
 */
export async function privatemodeProvider({ apiKey, auth, model = PRIVATEMODE_DEFAULT_MODEL, thinking = 'off', client = null, sdk = null, timeoutMs, defaultOptions, cacheSalt = null } = {}) {
  let c = client;
  let key = null;
  if (!c) {
    key = apiKey ?? (auth ? null : readPrivatemodeKey());
    if (!key && !auth) {
      throw Object.assign(new Error('privatemode: no key — set PRIVATEMODE_API_KEY, or PRIVATEMODE_API_KEY_FILE, or ~/.privatemode-apikey'), { code: 'NO_KEY' });
    }
    const { PrivatemodeAI } = sdk ?? await import('privatemode-ai');
    c = new PrivatemodeAI(auth ? { auth } : { apiKey: key });
  }
  const extraBody = reasoningBodyFor(model, thinking);
  const base = ollamaProvider({
    baseUrl: PRIVATEMODE_ENDPOINT, model, timeoutMs, defaultOptions, label: 'privatemode',
    fetchFn: privatemodeFetch(c, { extraBody, secret: key }),
    ...(cacheSalt ? { bodyFor: ({ cacheKey }) => ({ cache_salt: cacheSaltFor(cacheSalt, cacheKey) }) } : {}),
  });
  return {
    ...base,
    id: 'privatemode',
    requiresKey: true,
    endpoint: PRIVATEMODE_ENDPOINT,
    // The route PROMISES confidentiality — attested and end-to-end encrypted by the SDK itself (routeSafety).
    confidential: true,
    attested: true,
    /** The models the provider serves now (its own list) — what a box watches its model against. */
    async listModels() { const r = await oneAtATime(() => c.models.list()); return (r?.data ?? []).map((m) => m?.id).filter(Boolean); },
  };
}
