/**
 * THE DEVICE OUTLIVES ITS MODEL.
 *
 * The always-on device is a device first and an assistant second: it holds the person's circles, takes
 * delivery of what arrives while their phone is in a drawer, and hands each turn on. The confidential LLM
 * route is the optional half of the Telegram half. On the first personal box (2026-09-18) a key was put in,
 * the SDK did not load (`openai` missing from the image), the boot threw, and the container crash-looped —
 * the DEVICE was down because a MODEL was unavailable. That order is wrong: a route that does not load is a
 * warning and a Telegram that answers without a model, never a device that is not there.
 */
import { describe, it, expect } from 'vitest';
import { buildAssistantLlm } from '../../src/telegram/assistantLlm.js';

describe('buildAssistantLlm — the confidential route is optional at every step', () => {
  it('no key → no model, no warning: that is the plain "device only" shape', async () => {
    const warned = [];
    const r = await buildAssistantLlm({ hasKey: () => false, makeProvider: async () => { throw new Error('must not be called'); }, warn: (m) => warned.push(m) });
    expect(r).toBeNull();
    expect(warned).toEqual([]);
  });

  it('a key and a provider that loads → a client on that provider, its model named', async () => {
    const provider = { id: 'privatemode', confidential: true, attested: true, model: 'kimi-k2.6', invoke: async () => ({ text: 'ok' }) };
    const r = await buildAssistantLlm({ hasKey: () => true, makeProvider: async () => provider, warn: () => {} });
    expect(r?.model).toBe('kimi-k2.6');
    expect(r?.llm).toBeTruthy();
  });

  it('the client comes with its route: confidential, checked here, so a circle\'s chat may hand it the circle\'s words', async () => {
    const provider = { id: 'privatemode', endpoint: 'https://enclave.example/v1', confidential: true, attested: true, model: 'm', invoke: async () => ({}) };
    const r = await buildAssistantLlm({ hasKey: () => true, makeProvider: async () => provider, warn: () => {} });
    expect(r?.route).toEqual({ kind: 'confidential', confidential: true, host: 'enclave.example' });
  });

  it('a key and a provider that fails to load → null and ONE warning that names the cause; nothing thrown', async () => {
    const warned = [];
    const r = await buildAssistantLlm({
      hasKey: () => true,
      makeProvider: async () => { throw Object.assign(new Error("Cannot find package 'openai'"), { code: 'ERR_MODULE_NOT_FOUND' }); },
      warn: (m) => warned.push(m),
    });
    expect(r).toBeNull();
    expect(warned.length).toBe(1);
    expect(warned[0]).toMatch(/confidential LLM route/i);
    expect(warned[0]).toContain("Cannot find package 'openai'");
    expect(warned[0]).toMatch(/without a model/i);
  });

  it('the model name from the environment reaches the provider', async () => {
    let seen = null;
    await buildAssistantLlm({ hasKey: () => true, makeProvider: async (o) => { seen = o; return { confidential: true, attested: true, model: o.model }; }, model: 'some-model', warn: () => {} });
    expect(seen?.model).toBe('some-model');
    expect(seen?.timeoutMs).toBeGreaterThan(0);
  });

  it('a timeout on the primary: the turn hears it is slow (its request\'s onSlow), then the fallback answers', async () => {
    const abort = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    const makeProvider = async ({ model }) => (model === 'second'
      ? { id: 'pm', confidential: true, attested: true, model, invoke: async () => ({ replyText: 'ok' }) }
      : { id: 'pm', confidential: true, attested: true, model: 'first', invoke: async () => { throw abort(); } });
    const r = await buildAssistantLlm({ hasKey: () => true, makeProvider, fallbackModel: 'second', warn: () => {} });
    let slow = 0;
    const out = await r.llm.invoke({ messages: [{ role: 'user', content: 'hoi' }], onSlow: () => { slow += 1; } });
    expect(slow).toBe(1);
    expect(out?.replyText ?? out?.text).toBe('ok');
  });

  it('the model has 15 s (above the slowest healthy reply measured, 11.5 s) before the turn is told it is slow and the fallback is tried — not a minute', async () => {
    let seen = null;
    await buildAssistantLlm({ hasKey: () => true, makeProvider: async (o) => { seen = o; return { id: 'pm', confidential: true, attested: true, model: 'm', invoke: async () => ({}) }; }, warn: () => {} });
    expect(seen.timeoutMs).toBe(15_000);
  });
});

describe('no question can be asked on Telegram, so the box uses no route that needs one', () => {
  const asked = [];
  const provider = (said) => ({ id: 'cloud', model: 'm', invoke: async (req) => { asked.push(req); return { text: 'ok' }; }, ...said });

  it.each([
    ['a route that says nothing about itself', {}],
    ['a route that is not confidential', { confidential: false, attested: true }],
    ['a route that calls itself confidential while nobody checked it', { confidential: true, attested: false }],
  ])('%s: no model, one warning, nothing sent', async (_what, said) => {
    asked.length = 0;
    const warned = [];
    const r = await buildAssistantLlm({ hasKey: () => true, makeProvider: async () => provider(said), warn: (m) => warned.push(m) });
    expect(r).toBeNull();
    expect(warned.length).toBe(1);
    expect(warned[0]).toMatch(/not confidential/i);
    expect(asked).toEqual([]);
  });

  it('a fallback that is not confidential is not used either: the turn fails, nothing goes to it', async () => {
    asked.length = 0;
    const slow = async () => { throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }); };
    const r = await buildAssistantLlm({
      hasKey: () => true, fallbackModel: 'second', warn: () => {},
      makeProvider: async ({ model }) => (model === 'second' ? provider({}) : provider({ confidential: true, attested: true, invoke: slow })),
    });
    await expect(r.llm.invoke({ messages: [{ role: 'user', content: 'mijn rekening' }] })).rejects.toThrow(/not confidential/i);
    expect(asked).toEqual([]);
  });
});
