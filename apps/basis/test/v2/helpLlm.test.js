import { describe, it, expect, afterEach, vi } from 'vitest';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };
import { dumpLogs, clearLogs } from '@onderling/logger';
import { PRIVATEMODE_DEFAULT_MODEL } from '@onderling/llm-client/providers/privatemodeModel';
import { answerHelpViaLlm, forwardHelpQuestion, HELP_FORWARD_ACT, HELP_ANSWER_SYSTEM } from '../../src/v2/help/helpLlm.js';
import { buildUserLlmRuntime } from '../../src/v2/userLlmRuntime.js';
import { resolveCircleLlm } from '../../src/v2/llmPicker.js';
import { rankHelpCards } from '../../src/v2/help/helpAnswer.js';
import { helpLlmLabelKeys } from '../../src/v2/helpChat.js';
import { helpCardsDeck as helpDeck } from '../../src/v2/help/helpCards.js';   // every reader's deck: the site's cards + the app's

// A fake @onderling/llm-client: records the last invoke() request and returns a scripted reply.
function fakeClient(reply, sink = {}) {
  return {
    invoke: async (req) => { sink.req = req; return { replyText: reply, toolCall: null, raw: {} }; },
  };
}

describe('help RAG · rankHelpCards', () => {
  it('ranks the related cards first, localized, best score first', () => {
    const ranked = rankHelpCards('Wat kost het?', { lang: 'nl', limit: 4 });
    expect(ranked.length).toBeGreaterThan(0);
    // The cost card should win for a cost question.
    expect(ranked[0].id).toBe('praktisch.kosten');
    expect(ranked[0].kop).toBe('Wat kost het?');
    expect(ranked[0].text).toBe(helpDeck.kaartjes.find((k) => k.id === 'praktisch.kosten').nl);
    // sorted descending by score.
    for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1].score).toBeGreaterThanOrEqual(ranked[i].score);
  });

  it('an off-topic query overlaps nothing → empty (the digest-fallback trigger)', () => {
    expect(rankHelpCards('xyzzy quux frobnicate', { lang: 'nl' })).toEqual([]);
  });

  it('empty / non-string query → empty', () => {
    expect(rankHelpCards('', { lang: 'nl' })).toEqual([]);
    expect(rankHelpCards(null, { lang: 'nl' })).toEqual([]);
  });
});

describe('help LLM · answerHelpViaLlm', () => {
  it('builds a grounded HELP prompt (voice + related cards) and returns the model text', async () => {
    const sink = {};
    const client = fakeClient('Het is gratis en open source.', sink);
    const out = await answerHelpViaLlm({ query: 'Wat kost het?', lang: 'nl', client, deck: helpDeck });
    expect(out).toEqual({ text: 'Het is gratis en open source.' });
    // The system prompt carries the HELP voice + the grounding block (the cost card text), NOT a tool list.
    expect(sink.req.system).toContain(HELP_ANSWER_SYSTEM);
    expect(sink.req.system).toContain('Reference cards');
    expect(sink.req.system).toContain(helpDeck.kaartjes.find((k) => k.id === 'praktisch.kosten').nl);
    expect(sink.req.system).toContain('Antwoord in het Nederlands.');
    // A plain chat call — no tools handed to the model.
    expect(sink.req.tools).toBeUndefined();
    expect(sink.req.messages).toEqual([{ role: 'user', content: 'Wat kost het?' }]);
  });

  it('grounds an off-topic ask on the full-deck digest (still no tools, honest voice)', async () => {
    const sink = {};
    const client = fakeClient('Daar heb ik geen vast antwoord op.', sink);
    const out = await answerHelpViaLlm({ query: 'xyzzy quux frobnicate', lang: 'nl', client, deck: helpDeck });
    expect(out).toEqual({ text: 'Daar heb ik geen vast antwoord op.' });
    // Digest fallback → the block references multiple cards' text (more than a single top-N hit).
    const basis = helpDeck.kaartjes.find((k) => k.id === 'product.basis').nl;
    const circles = helpDeck.kaartjes.find((k) => k.id === 'werking.kringen').nl;
    expect(sink.req.system).toContain(basis);
    expect(sink.req.system).toContain(circles);
  });

  it('answers in English for lang=en', async () => {
    const sink = {};
    const client = fakeClient('It is free and open source.', sink);
    await answerHelpViaLlm({ query: 'What does it cost?', lang: 'en', client, deck: helpDeck });
    expect(sink.req.system).toContain('Answer in English.');
    expect(sink.req.system).toContain(helpDeck.kaartjes.find((k) => k.id === 'praktisch.kosten').en);
  });

  it('returns null on an empty model reply (never faked)', async () => {
    const out = await answerHelpViaLlm({ query: 'Wat kost het?', lang: 'nl', client: fakeClient('   '), deck: helpDeck });
    expect(out).toBeNull();
  });

  it('returns null on an empty query or a missing client', async () => {
    expect(await answerHelpViaLlm({ query: '', lang: 'nl', client: fakeClient('x') })).toBeNull();
    expect(await answerHelpViaLlm({ query: 'hi', lang: 'nl', client: null })).toBeNull();
    expect(await answerHelpViaLlm({ query: 'hi', lang: 'nl', client: {} })).toBeNull();
  });

  it('a client error is a FAILED route, not "no answer": it rethrows, with one help/llm.failed line (status + class, no question)', async () => {
    clearLogs();
    const throwing = { invoke: async () => { throw Object.assign(new Error('cloud: 401 {"error":"bad key"}'), { status: 401 }); } };
    await expect(answerHelpViaLlm({ query: 'my secret question', lang: 'nl', client: throwing, deck: helpDeck })).rejects.toMatchObject({ status: 401 });
    const lines = dumpLogs().filter((r) => r.tag === 'help' && r.code === 'llm.failed');
    expect(lines).toHaveLength(1);
    expect(lines[0].f).toEqual({ status: 401, cause: 'key', class: 'refused' });
    expect(JSON.stringify(dumpLogs())).not.toContain('my secret question');
  });

  it('defaults to helpDeck when no deck is passed', async () => {
    const sink = {};
    await answerHelpViaLlm({ query: 'Wat kost het?', lang: 'nl', client: fakeClient('ok', sink) });
    expect(sink.req.system).toContain(helpDeck.kaartjes.find((k) => k.id === 'praktisch.kosten').nl);
  });
});

// The composition both shells run in runHelpLlm: forward the CONSENTED query to the dedicated help path,
// then stamp the ROUTE-CONDITIONAL badge on a produced answer, or fall back honestly on null. This mirrors
// the shell wiring (circleApp.js / CircleLauncherScreen.js) without a DOM, so the contract can't drift.
describe('help LLM · shell composition (consent-gated forward + route-conditional badge)', () => {
  it('only forwards on a MISS + "ja, doorsturen"; a produced answer stamps the route-honest badge', async () => {
    // A deterministic HIT never reaches the LLM (routeHelpMessage owns the gate — see helpChat.test.js);
    // here we assert the post-consent branch. Confidential route → the confidential badge key.
    const client = fakeClient('Je kiest zelf het taalmodel.');
    const reply = (await answerHelpViaLlm({ query: 'hoe zit het met AI?', lang: 'nl', client, deck: helpDeck }))?.text;
    expect(reply).toBe('Je kiest zelf het taalmodel.');
    expect(helpLlmLabelKeys({ confidential: true }).badgeKey).toBe('circle.help.provenance_llm');
    expect(helpLlmLabelKeys({ confidential: false }).badgeKey).toBe('circle.help.provenance_llm_plain');
  });

  it('a null answer means the shell shows the honest no-answer fallback (never a faked badge)', async () => {
    const reply = (await answerHelpViaLlm({ query: 'hoe zit het met AI?', lang: 'nl', client: fakeClient(''), deck: helpDeck }))?.text ?? null;
    expect(reply).toBeNull();   // → shell posts circle.help.llm_no_answer + topics, no provenance badge
  });
});

// What the person reads after "yes, forward it", decided once for both shells (forwardHelpQuestion).
describe('help LLM · forwardHelpQuestion (the outcome both shells paint)', () => {
  it('an answer carries the route-honest badge', async () => {
    const out = await forwardHelpQuestion({ answer: async () => 'Het is gratis.', confidential: () => true }, 'wat kost het?');
    expect(out).toEqual({ kind: 'answer', text: 'Het is gratis.', badgeKey: 'circle.help.provenance_llm' });
  });
  it('nothing to say → the honest no-answer line', async () => {
    const out = await forwardHelpQuestion({ answer: async () => null }, 'x');
    expect(out).toEqual({ kind: 'no_answer', textKey: 'circle.help.llm_no_answer' });
  });
  it('a failed route says which: refused (4xx, key, limit) · too slow · not reachable', async () => {
    const fail = (err) => forwardHelpQuestion({ answer: async () => { throw err; } }, 'x');
    expect(await fail(Object.assign(new Error('401'), { status: 401 }))).toEqual({ kind: 'failed', textKey: 'circle.help.llm_refused' });
    expect(await fail(Object.assign(new Error('402'), { status: 402 }))).toEqual({ kind: 'failed', textKey: 'circle.help.llm_refused' });
    expect(await fail(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toEqual({ kind: 'failed', textKey: 'circle.help.llm_slow' });
    expect(await fail(new Error('fetch failed'))).toEqual({ kind: 'failed', textKey: 'circle.help.llm_unavailable' });
  });
  it('the call runs inside the shell\'s act strip (its pending line), which says neither end: the bubble does', async () => {
    const seen = [];
    const trackAct = (meta, p) => { seen.push(meta); return p; };
    await forwardHelpQuestion({ answer: async () => 'ok', trackAct }, 'x');
    expect(seen).toEqual([HELP_FORWARD_ACT]);
    expect(HELP_FORWARD_ACT).toMatchObject({ failureSaid: true, endSaid: true });
  });
  it('every word it can answer with exists in both locales', async () => {
    for (const k of ['llm_refused', 'llm_slow', 'llm_unavailable', 'llm_no_answer']) {
      expect(en.help[k]?.text, `en ${k}`).toBeTruthy();
      expect(nl.help[k]?.text, `nl ${k}`).toBeTruthy();
    }
  });
});

// The help door's binding exactly as both shells build it (circleApp.js circleHelpLlm · CircleDetailScreen.js
// circleHelpLlm): the person's own route through buildUserLlmRuntime + resolveCircleLlm, a real LlmClient, fetch stubbed.
describe('help LLM · through the person\'s own confidential route', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const cfg = (over = {}) => ({ preset: 'confidential-proxy-remote', llmBaseUrl: 'http://100.64.0.1:8080', llmModel: '', apiKey: 'k', attestation: true, ...over });
  function helpBinding(userCfg) {
    const rt = buildUserLlmRuntime(userCfg, { env: { timeoutMs: 120000 } });
    const resolve = () => resolveCircleLlm({ circlePolicy: { llmTool: 'user' }, userDefault: { mode: rt.mode }, providers: rt.llmProviders });
    return {
      ready: () => resolve() != null,
      answer: async (q) => { const llm = resolve(); if (!llm) return null; const a = await answerHelpViaLlm({ query: q, lang: 'en', client: llm, deck: helpDeck }); return a && a.text ? a.text : null; },
    };
  }

  it('a route the proxy refuses reaches the shell as a failure (the refused line), not as "no answer"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"model not found"}', { status: 400 })));
    const h = helpBinding(cfg({ llmModel: 'gpt-oss-120b' }));
    expect(h.ready()).toBe(true);
    await expect(h.answer('how do you earn money?')).rejects.toBeTruthy();
    expect(await forwardHelpQuestion({ answer: h.answer }, 'how do you earn money?')).toEqual({ kind: 'failed', textKey: 'circle.help.llm_refused' });
  });

  it('an empty model field on a confidential preset sends the Privatemode default, not the Ollama one', async () => {
    const seen = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { seen.push(JSON.parse(init.body).model); return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }); }));
    await helpBinding(cfg()).answer('how do you earn money?');
    expect(seen).toEqual([PRIVATEMODE_DEFAULT_MODEL]);
  });

  it('control: a working route answers through the same binding', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'We are funded by…' } }] }), { status: 200 })));
    expect(await helpBinding(cfg({ llmModel: 'gpt-oss-120b' })).answer('how do you earn money?')).toBe('We are funded by…');
  });
});
