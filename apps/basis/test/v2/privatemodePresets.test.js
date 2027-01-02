/**
 * TWO PRIVATEMODE PRESETS (Frits 2026-12-31: "A is convenient for some users, B is safer"). A: the Privatemode proxy on
 * this device, at its loopback address (as before). B: the proxy on another machine of the person's, at an address
 * they fill in once: empty by default, never an address shipped in the app. Each says in one line which is safer and
 * why. Both are confidential routes, so the guard holds for both: B's own-machine address is accepted only on the
 * person's word that it is their machine with the proxy (the same `attestation` the guard already takes).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };
import {
  USER_LLM_PRESETS, isConfidentialPreset, presetAddressHint, presetAddressPlaceholder, presetChoiceNoteKey, presetAttestationKey,
  presetModelHint, buildProvidersFromRoutes, resolveRoutePreset,
} from '../../src/v2/circleLlmRoutes.js';
import { PRIVATEMODE_DEFAULT_MODEL } from '@onderling/llm-client/providers/privatemodeModel';
import { validateUserLlmConfig, buildUserLlmRuntime, circleRoutesOf } from '../../src/v2/userLlmRuntime.js';
import { normalizeUserLlmDefault } from '../../src/v2/userLlmDefault.js';

const A = 'confidential-proxy';
const B = 'confidential-proxy-remote';
const MINE = 'http://192.0.2.10:8080';   // documentation range: a machine of the person's, in a test only
const at = (tree, key) => key.split('.').reduce((n, k) => n?.[k], tree);
const words = (tree, key) => { const v = at(tree, key.replace(/^circle\./, '')); return typeof v === 'string' ? v : v?.text; };

describe('the two Privatemode presets', () => {
  it('both are offered, both are confidential', () => {
    expect(USER_LLM_PRESETS).toEqual(expect.arrayContaining([A, B]));
    expect(isConfidentialPreset(A) && isConfidentialPreset(B)).toBe(true);
    expect(isConfidentialPreset('openai-compatible') || isConfidentialPreset('local-ollama')).toBe(false);
  });

  it('A suggests the proxy on this device; B suggests no address at all (the person fills theirs in)', () => {
    expect(presetAddressHint(A)).toBe('http://127.0.0.1:8080');
    expect(presetAddressHint(B)).toBe('');
    const t = (k) => `T:${k}`;
    expect(presetAddressPlaceholder(B, t)).toBe('T:circle.userLlm.remoteAddress_ph');
    expect(presetAddressPlaceholder(A, t)).toBe('http://127.0.0.1:8080');
    expect(normalizeUserLlmDefault({ preset: B }).llmBaseUrl ?? '', 'saved empty unless filled in').toBe('');
  });

  it('each says in a line which is safer and why, in English and Dutch, with no address in it', () => {
    for (const p of [A, B]) {
      const key = presetChoiceNoteKey(p);
      expect(key, p).toBeTruthy();
      for (const tree of [en, nl]) {
        const line = words(tree, key);
        expect(line, `${key} in ${tree === en ? 'en' : 'nl'}`).toBeTruthy();
        expect(line).not.toMatch(/\d+\.\d+\.\d+\.\d+|localhost|https?:/);
      }
    }
    expect(words(en, presetChoiceNoteKey(B))).toMatch(/^Safer/);
    expect(words(nl, presetChoiceNoteKey(B))).toMatch(/^Veiliger/);
    expect(presetChoiceNoteKey('off')).toBeNull();
    for (const tree of [en, nl]) {
      expect(words(tree, `circle.userLlm.preset.${B}`)).toBeTruthy();
      expect(words(tree, 'circle.userLlm.remoteAddress_ph')).toBeTruthy();
      expect(words(tree, presetAttestationKey(B))).toBeTruthy();
    }
    expect(presetAttestationKey(A)).toBe('circle.userLlm.attestation');
  });

  it('B at the person\'s machine is refused until they say it is theirs; then the route is confidential', () => {
    expect(validateUserLlmConfig({ preset: B, llmBaseUrl: MINE }), 'not on an address alone').toBeTruthy();
    const cfg = { preset: B, llmBaseUrl: MINE, attestation: true };
    expect(validateUserLlmConfig(cfg)).toBeNull();
    expect(buildUserLlmRuntime(cfg).confidential).toBe(true);
    expect(circleRoutesOf(cfg).llm.confidential).toBe(true);
  });

  it('A as before: the proxy on this device passes without a word', () => {
    expect(validateUserLlmConfig({ preset: A, llmBaseUrl: presetAddressHint(A) })).toBeNull();
    expect(buildUserLlmRuntime({ preset: A, llmBaseUrl: presetAddressHint(A) }).confidential).toBe(true);
  });
});

describe('an empty model field on a Privatemode preset', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('the form shows Privatemode\'s default model (not the Ollama one), and only where a preset has one', () => {
    expect(presetModelHint(A)).toBe(PRIVATEMODE_DEFAULT_MODEL);
    expect(presetModelHint(B)).toBe(PRIVATEMODE_DEFAULT_MODEL);
    expect(presetModelHint('openai-compatible')).toBe('');
  });
  it('a circle route on the preset with an empty model sends what the form shows', async () => {
    const seen = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { seen.push(JSON.parse(init.body).model); return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }); }));
    const providers = buildProvidersFromRoutes([resolveRoutePreset(A, { baseUrl: presetAddressHint(A), model: '' })]);
    await Object.values(providers)[0].invoke({ system: 's', messages: [{ role: 'user', content: 'q' }] });
    expect(seen).toEqual([PRIVATEMODE_DEFAULT_MODEL]);
  });
});
