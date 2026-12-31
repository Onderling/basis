import { describe, it, expect } from 'vitest';
import { circleLlmEnv, CIRCLE_LLM_TIMEOUT_MS, CIRCLE_LLM_ENV_NAMES } from '../../src/v2/circleLlmEnv.js';

describe('circleLlmEnv — the circle bot\'s model route from a shell\'s build variables', () => {
  it('unset: no provider, the one timeout default, the user posture, the assistant name', () => {
    const r = circleLlmEnv({});
    expect(r.baseUrl).toBeNull();
    expect(r.model).toBeUndefined();
    expect(r.timeoutMs).toBe(CIRCLE_LLM_TIMEOUT_MS);
    expect(CIRCLE_LLM_TIMEOUT_MS).toBe(120_000);
    expect(r.policy).toBe('user');
    expect(r.apps).toEqual([]);
    expect(r.embedBaseUrl).toBeNull();
    expect(r.apiKey).toBeNull();
    expect(r.botName).toBe('assistant');
  });

  it('an empty variable is unset, never an empty base or name', () => {
    const r = circleLlmEnv({ LLM_BASEURL: '', BOT_NAME: '  ', LLM_TIMEOUT_MS: '' });
    expect(r.baseUrl).toBeNull();
    expect(r.botName).toBe('assistant');
    expect(r.timeoutMs).toBe(CIRCLE_LLM_TIMEOUT_MS);
  });

  it('embeddings ride the LLM\'s base and key unless pointed elsewhere', () => {
    const r = circleLlmEnv({ LLM_BASEURL: 'http://127.0.0.1:8080', LLM_APIKEY: 'k' });
    expect(r.embedBaseUrl).toBe('http://127.0.0.1:8080');
    expect(r.embedApiKey).toBe('k');
    const own = circleLlmEnv({ LLM_BASEURL: 'http://127.0.0.1:8080', EMBED_BASEURL: 'http://127.0.0.1:9090', EMBED_APIKEY: 'e' });
    expect(own.embedBaseUrl).toBe('http://127.0.0.1:9090');
    expect(own.embedApiKey).toBe('e');
  });

  it('a timeout that is not a number falls back to the default; the app list is trimmed', () => {
    expect(circleLlmEnv({ LLM_TIMEOUT_MS: '45000' }).timeoutMs).toBe(45000);
    expect(circleLlmEnv({ LLM_TIMEOUT_MS: 'soon' }).timeoutMs).toBe(CIRCLE_LLM_TIMEOUT_MS);
    expect(circleLlmEnv({ LLM_APPS: ' household , tasks,,' }).apps).toEqual(['household', 'tasks']);
  });

  it('names every variable it reads', () => {
    const read = Object.keys({ LLM_BASEURL: 1, LLM_MODEL: 1, LLM_TIMEOUT_MS: 1, LLM_APIKEY: 1, LLM_POLICY: 1, LLM_APPS: 1, EMBED_BASEURL: 1, EMBED_MODEL: 1, EMBED_APIKEY: 1, BOT_NAME: 1 });
    expect([...CIRCLE_LLM_ENV_NAMES].sort()).toEqual(read.sort());
  });
});
