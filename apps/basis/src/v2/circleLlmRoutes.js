// circleLlmRoutes.js — per-circle LLM route config: a small set of STARTER PRESETS a deployment picks
// from (local / confidential-proxy / cloud + endpoint), turned into the `{local, cloud}` providers map
// that `resolveCircleLlm` chooses from (per the circle's `llmTool` policy). The presets pair with the
// posture menukaart: a household circle on typically uses 'local-ollama' or 'confidential-proxy'.

import { buildCircleLlmProviders } from './circleLlmProviders.js';
import { assertConfidentialRouteSafe } from '@onderling/llm-client/routeSafety';
import { PRIVATEMODE_DEFAULT_MODEL } from '@onderling/llm-client/providers/privatemodeModel';

/** @typedef {{ label:string, mode:'off'|'local'|'cloud', baseUrl:string|null, model?:string, needsEndpoint?:boolean, confidential?:boolean }} RoutePreset */

/**
 * Named starter presets. `needsEndpoint` ones expect the deployment to supply `baseUrl` (don't ship keys).
 * `confidential` ones PROMISE that raw text reaches only a TEE (Privatemode): two of them, by where the proxy runs —
 * on this device (convenient), or on another machine of the person's (safer: the key is not on the device they carry).
 */
export const CIRCLE_LLM_ROUTE_PRESETS = Object.freeze({
  'off':                       { label: 'Off (no assistant)',                         mode: 'off',   baseUrl: null },
  'local-ollama':              { label: 'Local (Ollama)',                             mode: 'local', baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:7b-instruct' },
  'confidential-proxy':        { label: 'Confidential proxy (Privatemode), here',     mode: 'cloud', baseUrl: null, model: PRIVATEMODE_DEFAULT_MODEL, needsEndpoint: true, confidential: true },
  'confidential-proxy-remote': { label: 'Confidential proxy (Privatemode), my machine', mode: 'cloud', baseUrl: null, model: PRIVATEMODE_DEFAULT_MODEL, needsEndpoint: true, confidential: true },
  'openai-compatible':         { label: 'Cloud (OpenAI-compatible)',                  mode: 'cloud', baseUrl: null, model: undefined, needsEndpoint: true },
});

/** The presets a person picks from, in the order both shells offer them. */
export const USER_LLM_PRESETS = Object.freeze(Object.keys(CIRCLE_LLM_ROUTE_PRESETS));

/** Whether a preset promises confidentiality (the guard holds it to that, and the help wording may say so). */
export const isConfidentialPreset = (name) => CIRCLE_LLM_ROUTE_PRESETS[name]?.confidential === true;

/** The one line under a Privatemode preset that says which of the two is safer and why; null for the others. */
export function presetChoiceNoteKey(name) {
  return isConfidentialPreset(name) ? `circle.userLlm.presetNote.${name}` : null;
}

/** The words of the guard's checkbox for a confidential preset: for the proxy on the person's other machine, their word
 *  that the address is that machine (the address alone is not enough); otherwise the enclave's attestation. */
export function presetAttestationKey(name) {
  return name === 'confidential-proxy-remote' ? 'circle.userLlm.attestation_remote' : 'circle.userLlm.attestation';
}

/** What the address field shows while empty: the preset's suggested address, or, where only the person knows the
 *  address (their own machine), words that say what goes there. Never an address shipped for them. */
export function presetAddressPlaceholder(name, t = (k) => k) {
  const hint = presetAddressHint(name);
  if (hint) return hint;
  return name === 'confidential-proxy-remote' ? t('circle.userLlm.remoteAddress_ph') : '';
}

/**
 * The address a preset's form suggests (a placeholder, never a value saved unasked). Confidential: the Privatemode
 * proxy on a device you hold, at the proxy's own default port — the provider's API refuses a completion sent to it
 * directly ("The minimum client version is v1.46. Please upgrade the proxy", 2026-12-27), and a loopback address is
 * what the confidential guard accepts without an attestation. Local: Ollama's own address. Others: none.
 * @param {string} name  @returns {string}
 */
export function presetAddressHint(name) {
  if (name === 'confidential-proxy') return 'http://127.0.0.1:8080';
  return CIRCLE_LLM_ROUTE_PRESETS[name]?.mode === 'local' ? (CIRCLE_LLM_ROUTE_PRESETS[name].baseUrl ?? '') : '';
}

/**
 * The model a preset asks for when the person's model field is empty: Privatemode's default on the two confidential
 * presets (a proxy in front of Privatemode serves no Ollama model: an empty field sent `qwen2.5:7b-instruct`, which the
 * proxy refused), Ollama's on the local one, '' where only the person knows (an OpenAI-compatible cloud: the provider's
 * own default then). The settings form's model field shows it while empty; the runtime sends it.
 * @param {string} name  @returns {string}
 */
export function presetModelHint(name) {
  return CIRCLE_LLM_ROUTE_PRESETS[name]?.model ?? '';
}

/** Resolve a preset name (+ optional `{baseUrl, model}` overrides) → a concrete route config. */
export function resolveRoutePreset(name, overrides = {}) {
  const base = CIRCLE_LLM_ROUTE_PRESETS[name] || CIRCLE_LLM_ROUTE_PRESETS.off;
  return { ...base, ...overrides, preset: name in CIRCLE_LLM_ROUTE_PRESETS ? name : 'off' };
}

/**
 * Build the `{local, cloud}` providers map from one or more route configs (preset-resolved). A config
 * without an endpoint, or `mode:'off'`, contributes nothing — so an unconfigured route stays inert.
 * @param {Array<{mode?:string, baseUrl?:string|null, model?:string}>|object} routes
 */
export function buildProvidersFromRoutes(routes = []) {
  const list = Array.isArray(routes) ? routes : [routes];
  const cfg = {};
  for (const r of list) {
    if (!r || !r.baseUrl || r.mode === 'off') continue;
    // A confidential preset (either Privatemode proxy) PROMISES confidentiality (raw circle text → a TEE). Hold it to
    // that promise: refuse a non-loopback endpoint with no attestation, where plaintext would reach a
    // host that can read it. 'openai-compatible' is the user's explicit non-confidential opt-in, so it
    // is NOT gated here. (Shared SDK guard — same rule the feedback pipeline enforces.)
    assertConfidentialRouteSafe({
      confidential: isConfidentialPreset(r.preset),
      baseUrl:      r.baseUrl,
      attestation:  r.attestation,
      label:        `circle LLM route "${r.preset || r.mode}"`,
    });
    const model = r.model || presetModelHint(r.preset) || undefined;   // an empty override keeps the preset's model
    if (r.mode === 'local') { cfg.localBaseUrl = r.baseUrl; cfg.localModel = model; }
    else if (r.mode === 'cloud') { cfg.cloudBaseUrl = r.baseUrl; cfg.cloudModel = model; }
  }
  return buildCircleLlmProviders(cfg);
}
