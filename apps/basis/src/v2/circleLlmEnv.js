// circleLlmEnv.js — the circle bot's model route as a shell's build environment sets it, decided ONCE for every
// shell. A shell only reads its own variables (web `VITE_CIRCLE_<NAME>`, the phone `EXPO_PUBLIC_CIRCLE_<NAME>`: each
// bundler inlines a variable only when it is named literally) and hands the raw values here. The defaults, the
// fallbacks and the parsing live in this file, so web and the phone cannot drift apart again (they did: the timeout
// was 90 s on web and 120 s on the phone). The route presets a person picks in settings are circleLlmRoutes.js.

import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { circleAppsNarrowing } from './circleCatalogueScope.js';

/** The variable names (after the shell's prefix + `CIRCLE_`) every shell reads and hands to `circleLlmEnv`. */
export const CIRCLE_LLM_ENV_NAMES = Object.freeze([
  'LLM_BASEURL', 'LLM_MODEL', 'LLM_TIMEOUT_MS', 'LLM_APIKEY', 'LLM_POLICY', 'LLM_APPS',
  'EMBED_BASEURL', 'EMBED_MODEL', 'EMBED_APIKEY', 'BOT_NAME',
]);

// Per-call LLM timeout. The provider's 12 s default is fine for a fast enclave but aborts a CPU-only local model
// (qwen2.5:7b warms up and answers in 60 to 120 s), and the bot then silently drops to "basic mode".
export const CIRCLE_LLM_TIMEOUT_MS = param({ key: 'circle.llm.timeoutMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 120_000 });

const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);

/**
 * The route from the raw values: `raw` is keyed by CIRCLE_LLM_ENV_NAMES; a name left out or empty is unset.
 * @returns {{ baseUrl: string|null, model: string|undefined, timeoutMs: number, apiKey: string|null,
 *   policy: string, apps: string[], embedBaseUrl: string|null, embedModel: string|undefined,
 *   embedApiKey: string|null, botName: string }}
 */
export function circleLlmEnv(raw = {}) {
  // Unset base → no provider → the LLM branch stays inert (slash commands and plain circle chat still work).
  const baseUrl = text(raw.LLM_BASEURL);
  const apiKey = text(raw.LLM_APIKEY);   // the key of an OpenAI-compatible gateway (the Privatemode proxy); unset = none
  return Object.freeze({
    baseUrl,
    model: text(raw.LLM_MODEL) ?? undefined,
    timeoutMs: Number(text(raw.LLM_TIMEOUT_MS) ?? CIRCLE_LLM_TIMEOUT_MS) || CIRCLE_LLM_TIMEOUT_MS,
    apiKey,
    // the circle's default posture (off | local | cloud | user); 'user' = each member's own default decides
    policy: text(raw.LLM_POLICY) ?? 'user',
    // the app origins the LLM's tool list is scoped to (a comma list); none = every circle app's ops (a big prompt)
    apps: Object.freeze((text(raw.LLM_APPS) ?? '').split(',').map((s) => s.trim()).filter(Boolean)),
    // embeddings default to the LLM's base and key: the enclave serves /v1/chat/completions and /v1/embeddings, so
    // semantic retrieval rides the same trust boundary; no base → semantic stays inert (lexical only)
    embedBaseUrl: text(raw.EMBED_BASEURL) ?? baseUrl,
    embedModel: text(raw.EMBED_MODEL) ?? undefined,
    embedApiKey: text(raw.EMBED_APIKEY) ?? apiKey,
    botName: text(raw.BOT_NAME) ?? 'assistant',
  });
}

/**
 * The policy the circle bot runs on for one circle, the same on every shell: the circle's own stored `llmTool`, else
 * the build's posture; and the app origins its tool list is scoped to: the circle's own `apps` (a household circle
 * offers household tools; an empty list offers none), else, when the circle set none, the build's list, else no
 * scope (every circle app's ops).
 * @param {object|null} stored  the circle's stored policy (null when there is no circle or nothing stored)
 * @param {{ policy: string, apps: string[] }} env  what circleLlmEnv gave
 * @returns {{ llmTool: string, apps?: string[] }}
 */
export function circleBotPolicy(stored, env) {
  const llmTool = stored && typeof stored.llmTool === 'string' ? stored.llmTool : env.policy;
  // the circle's own apps through the one reading: unset falls to the build's list, an explicit empty list is none
  const own = circleAppsNarrowing(stored)?.filter((a) => typeof a === 'string' && a) ?? null;
  // the build's list comes from a comma-separated variable, where an empty list means the variable is not set
  const apps = own ?? (env.apps?.length ? env.apps : null);
  return apps ? { llmTool, apps } : { llmTool };
}
