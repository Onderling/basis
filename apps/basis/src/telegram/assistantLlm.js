/**
 * The assistant's confidential LLM route — optional at every step, never a reason the device is down.
 *
 * The always-on device is a device first: it holds the person's circles and takes delivery for their
 * other devices. The model behind the Telegram half is the optional half of that optional half. So a
 * missing key is the plain "device only" shape (no warning: nothing was asked for), and a key whose SDK
 * does not load is ONE warning naming the cause and a Telegram that answers without a model — measured
 * the other way round on the first personal box (2026-09-18), where a key without its SDK in the image
 * threw at boot and the container crash-looped: the device gone because a model was unavailable.
 *
 * ONLY A CONFIDENTIAL ROUTE: the person's own "+" asks before a bank account, a citizen or phone number or an e-mail
 * address goes to a model somebody outside can read (`assistant/sendCheck.js`); Telegram has no such question. So the box
 * takes no route that would need one: a provider that does not say it is confidential AND attested is refused, and
 * Telegram answers without a model. A route that is to be allowed here needs the question first.
 */
import { LlmClient } from '@onderling/llm-client';
import { privatemodeProvider, readPrivatemodeKey } from '@onderling/llm-client/providers/privatemode';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The model a turn is retried on ONCE when the primary times out, and moved to when the primary is gone. */
export const ASSISTANT_FALLBACK_MODEL = param({ key: 'assistant.fallbackModel', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 'glm-5.3-flash' });
/**
 * How long the model may take before the turn says it is slow and tries the fallback once. Well under a minute: a
 * person waiting 60 s for "even geduld" has given up. Measured on the household's box (2026-10-18, 75 calls): a model
 * turn is 2.2 s at the median and 4.2 s at p90, the slowest healthy one 11.5 s — 15 s keeps that margin. Not lower: a
 * timed-out call is billed and the fallback is billed again, against the org's one monthly token budget.
 */
export const ASSISTANT_MODEL_TIMEOUT_MS = param({ key: 'assistant.modelTimeoutMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 15_000 });

/** The provider, when nobody outside can read what is sent to it; else it throws. */
function confidentialOnly(provider) {
  if (provider?.confidential === true && provider?.attested === true) return provider;
  throw new Error('this route is not confidential, and Telegram cannot ask before sensitive text is sent');
}

const hostOf = (url) => { try { return new URL(String(url)).host || null; } catch { return null; } };

const isTimeout = (err) => err?.name === 'AbortError' || /\babort|timed? ?out\b/i.test(String(err?.message ?? ''));
// the provider no longer serves the model (Privatemode retired kimi-k2.6 on 2026-10-03: "404 model … not found")
const isGone = (err) => Number(err?.status) === 404 || /\bmodel\b[^\n]*\bnot found\b/i.test(String(err?.message ?? ''));

/**
 * A provider that retries a turn ONCE on another model when the first times out — and moves to it for good when the
 * first is GONE (the provider says the model is not found: every later turn would fail the same way, and the bot would
 * answer every free-text line with "the assistant is not answering"). Any other error goes on as it is. The second
 * provider is made on first need. `onFallback` hears of it (the box writes it to its walk log), and so does a slow
 * turn: a request's own `onSlow` (the door tells the person to wait).
 */
function withTimeoutFallback(primary, { makeFallback, fallbackModel, onFallback, onProviderError = null }) {
  let second = null;
  let primaryGone = false;
  return {
    id: primary.id, endpoint: primary.endpoint, model: primary.model,
    async invoke(req) {
      if (primaryGone && second) return second.invoke(req);
      try { return await primary.invoke(req); }
      catch (err) {
        try { onProviderError?.(err); } catch { /* a listener never breaks a turn */ }
        const gone = isGone(err);
        if ((!gone && !isTimeout(err)) || !fallbackModel || fallbackModel === primary.model) throw err;
        second ??= await makeFallback();
        if (gone) {
          primaryGone = true;
          try { onFallback?.({ from: primary.model ?? null, to: fallbackModel, reason: 'not-found' }); } catch { /* a listener never breaks a turn */ }
          return second.invoke(req);
        }
        try { onFallback?.({ from: primary.model ?? null, to: fallbackModel, reason: 'timeout' }); } catch { /* a listener never breaks a turn */ }
        // …and the turn itself hears it is slow, so the person is told before the second wait (`req.onSlow`, per turn)
        try { req?.onSlow?.(); } catch { /* a listener never breaks a turn */ }
        return second.invoke(req);
      }
    },
  };
}

/**
 * @param {object} [a]
 * @param {() => (string|null|undefined)} [a.hasKey]       is a Privatemode key configured (env / file)?
 * @param {(o: {model?: string, timeoutMs: number}) => Promise<object>} [a.makeProvider]  the provider factory
 * @param {string} [a.model]                               the model name, when the operator chose one
 * @param {number} [a.timeoutMs]
 * @param {(msg: string) => void} [a.warn]
 * @param {string} [a.fallbackModel]    retried once on a timeout (`assistant.fallbackModel`)
 * @param {(e: {from: string|null, to: string, reason: string}) => void} [a.onFallback]
 * @param {string} [a.cacheSalt]   the box's prompt-cache secret (the provider keeps a cache per person from it)
 * @param {(u: object) => void} [a.meter]  every call's token counts (prompt, of it cached, completion) — never words
 * @returns {Promise<{ llm: LlmClient, model: string|null } | null>}
 */
export async function buildAssistantLlm({
  hasKey = readPrivatemodeKey,
  makeProvider = privatemodeProvider,
  model = undefined,
  timeoutMs = ASSISTANT_MODEL_TIMEOUT_MS,
  warn = (m) => console.warn(m),
  fallbackModel = ASSISTANT_FALLBACK_MODEL,
  onFallback = null,
  onProviderError = null,
  cacheSalt = null,
  meter = null,
} = {}) {
  if (!hasKey()) return null;
  try {
    const make = async (m) => confidentialOnly(await makeProvider({ model: m, timeoutMs, ...(cacheSalt ? { cacheSalt } : {}) }));
    const primary = await make(model || undefined);
    const provider = withTimeoutFallback(primary, {
      fallbackModel, onFallback, onProviderError, makeFallback: () => make(fallbackModel),
    });
    return {
      llm: new LlmClient({ provider, ...(typeof meter === 'function' ? { meter, model: primary?.model ?? undefined } : {}) }), model: primary?.model ?? null, fallbackModel,
      // the route its words take: confidential, checked here (`confidentialOnly` took only an attested provider), so a
      // circle's chat may hand it other people's words (`routeAsksFirst`, decision 2026-12-25)
      route: { kind: 'confidential', confidential: true, host: hostOf(primary?.endpoint) },
      // the provider's own list of served models, when it has one (a box watches its model against it)
      listModels: typeof primary?.listModels === 'function' ? () => primary.listModels() : null,
      // the key, used once: one one-token completion on the primary (a models list needs no key; this does)
      probe: typeof primary?.invoke === 'function'
        ? () => primary.invoke({ system: 'Reply with one character.', messages: [{ role: 'user', content: '.' }], options: { maxTokens: 1 } })
        : null,
    };
  } catch (err) {
    warn(`device-runner: the confidential LLM route did not load (${err?.message ?? err}) — Telegram answers without a model; the device runs on.`);
    return null;
  }
}
