/**
 * What the box hears when Privatemode refuses it. The SDK's OpenAI client wraps every failure of its own
 * transport (attestation, the key at the secret service) as `APIConnectionError: "Connection error."` with no status,
 * and the real answer only in `err.cause` — measured 2026-12-28 with a made-up key: the cause read
 * "… doing attest request: Unauthorized (status code: 401)". The door kept only "Connection error.", so a refused key
 * and a dead route looked alike. The door now carries the cause's status and its last line.
 * And the route itself: the SDK is the client (it attests and encrypts in this process), so no proxy and no plain
 * address stands between the box and the enclave.
 */
import { describe, it, expect } from 'vitest';
import { privatemodeProvider, privatemodeFetch, sdkFailure, PRIVATEMODE_ENDPOINT } from '../src/providers/privatemode.js';

const connectionError = (causeText) => Object.assign(new Error('Connection error.'), { name: 'APIConnectionError', cause: new Error(causeText) });
const throwing = (err) => ({ chat: { completions: { create: async () => { throw err; } } } });
const post = (f) => f('https://api.privatemode.ai/v1/chat/completions', { method: 'POST', body: '{"model":"m","messages":[]}' });

const REFUSED_KEY = 'initializing client: offering credential to secret manager: setting secrets: All attempts fail:\n'
  + '#1: updating mesh CA: doing attest request: Unauthorized (status code: 401)\n'
  + '#3: updating mesh CA: doing attest request: Unauthorized (status code: 401)';

describe('a refusal inside the SDK keeps its reason', () => {
  it('a key the secret service refuses answers 401 with the reason, not "502 Connection error"', async () => {
    const r = await post(privatemodeFetch(throwing(connectionError(REFUSED_KEY))));
    expect(r.status).toBe(401);
    const text = await r.text();
    expect(text).toContain('Unauthorized (status code: 401)');
    expect(text).not.toMatch(/^#\d/);
  });
  it('a cause without a status stays a 502 connection error, now with its reason', async () => {
    const r = await post(privatemodeFetch(throwing(connectionError('fetching manifest: dial tcp: lookup relay.test: no such host'))));
    expect(r.status).toBe(502);
    const text = await r.text();
    expect(text).toMatch(/^Connection error/);   // the shape the model watch reads as "key or route"
    expect(text).toContain('no such host');
  });
  it('the key never travels in the reason', () => {
    const f = sdkFailure(connectionError('auth failed for key sk-secret-123 (status code: 403)'), { secret: 'sk-secret-123' });
    expect(f.status).toBe(403);
    expect(f.reason).not.toContain('sk-secret-123');
  });
  it('an error with its own status (the HTTP answer) keeps it', () => {
    expect(sdkFailure(Object.assign(new Error('400 The minimum client version is v1.46'), { status: 400 })).status).toBe(400);
  });
  it('through the provider: the error carries the cause\'s status, so the model watch blames the key', async () => {
    const p = await privatemodeProvider({ client: throwing(connectionError(REFUSED_KEY)) });
    await expect(p.invoke({ system: 's', messages: [{ role: 'user', content: 'hoi' }] })).rejects.toMatchObject({ status: 401 });
  });
});

describe('the route: the SDK attests in this process, no proxy and no plain address', () => {
  it('the SDK is built with the key alone (its own attested host), and the provider says confidential and attested', async () => {
    const made = [];
    class PrivatemodeAI { constructor(o) { made.push(o); this.chat = { completions: { create: async () => ({ choices: [{ message: { role: 'assistant', content: 'ok' } }] }) } }; } }
    const p = await privatemodeProvider({ apiKey: 'k', sdk: { PrivatemodeAI } });
    expect(made).toEqual([{ apiKey: 'k' }]);
    expect(p.endpoint).toBe(PRIVATEMODE_ENDPOINT);
    expect(p.endpoint).toMatch(/^https:\/\//);
    expect(p.confidential && p.attested).toBe(true);
  });
});
