// circle-post handler → drivers match→notify hook (#5). On ingest, the handler matches the post against
// MY drivers on-device (getProfileDrivers) and fires a SEPARATE resonance notification on an explainable
// match — working off the post's text/tags even without an explicit driverSignature.
import { describe, it, expect, vi } from 'vitest';
import { tEn } from './support/bundleTranslator.js';   // the words are the locale's; these tests read the English ones
import { createDriver } from '@onderling/agent-registry';
import { makeHandleCirclePost } from '../src/core/handlers/circlePost.js';
import { sealBoardWrites, boardPostOpener } from '../src/v2/sealedBoardCall.js';

function harness({ drivers }) {
  const events = [];
  const callSkill = vi.fn(async (app, op) => {
    if (op === 'getProfileDrivers') return { ok: true, drivers };
    return {};
  });
  const handler = makeHandleCirclePost({ t: tEn, callSkill, publishEvent: (e) => events.push(e), logger: { info() {}, warn() {}, error() {} } });
  return { handler, events, callSkill };
}

const SAILING = { sailing: createDriver({ kind: 'goal', text: 'learn to sail', tags: ['sailing'] }) };

describe('circle-post → driver match→notify (#5)', () => {
  it('fires a resonance notification when a post matches my drivers (via text/tags fallback)', async () => {
    const { handler, events } = harness({ drivers: SAILING });
    await handler('peer.addr', { groupId: 'circle-oost', payload: { requestId: 'r1', type: 'offer', text: 'sailing lessons?', tags: ['sailing'], from: 'anne' } });

    // the normal "post received" notification + the resonance nudge
    const resonance = events.find((e) => e.payload?.driverMatch);
    expect(resonance).toBeTruthy();
    expect(resonance.payload.topReason).toBe('you both name: sailing');
    expect(resonance.payload.postId).toBe('r1');
    expect(resonance.payload.message).toContain('sailing lessons');
  });

  it('a sealed post is opened on arrival: it meets my driver, and the notification says its words', async () => {
    const events = [];
    const strategy = { seal: (x) => `fp1:${x}`, open: (x) => x.replace(/^fp1:/, '') };
    const shell = { policyOf: async () => ({ storagePosture: 'p2' }), strategyFor: async () => strategy };
    let sent = null;
    await sealBoardWrites(async (_a, _o, args) => { sent = args; return { ok: true }; }, shell)('pinboard', 'postRequest', { text: 'sailing lessons?', requiredSkills: ['sailing'], groupId: 'oost' });
    const handler = makeHandleCirclePost({
      t: tEn, callSkill: async () => ({ ok: true, drivers: SAILING }), publishEvent: (e) => events.push(e),
      openPost: boardPostOpener(shell), logger: { info() {}, warn() {}, error() {} },
    });
    await handler('peer.addr', { groupId: 'oost', payload: { requestId: 'r9', type: 'offer', text: sent.text, requiredSkills: sent.requiredSkills, from: 'anne' } });
    const resonance = events.find((e) => e.payload?.driverMatch);
    expect(resonance?.payload.topReason).toBe('you both name: sailing');
    expect(resonance.payload.message).toContain('sailing lessons');
    expect(JSON.stringify(events)).not.toContain('fp1:');
  });

  it('no resonance notification when the post does not match any driver', async () => {
    const { handler, events } = harness({ drivers: SAILING });
    await handler('peer.addr', { groupId: 'b', payload: { requestId: 'r2', type: 'offer', text: 'cooking club', tags: ['cooking'], from: 'x' } });
    expect(events.find((e) => e.payload?.driverMatch)).toBeUndefined();
    // and no plain notification either: the post's landing entry is its one record on the log
    expect(events).toEqual([]);
  });

  it('no drivers ⇒ no resonance check, and nothing is ingested (the post is already in the circle store)', async () => {
    const { handler, events, callSkill } = harness({ drivers: {} });
    await handler('peer.addr', { groupId: 'b', payload: { requestId: 'r3', type: 'offer', text: 'sailing', tags: ['sailing'], from: 'x' } });
    expect(events.find((e) => e.payload?.driverMatch)).toBeUndefined();
    expect(callSkill).not.toHaveBeenCalledWith('pinboard', 'ingestRemotePost', expect.any(Object));
  });

  it('honours an explicit driverSignature over the post text/tags', async () => {
    const { handler, events } = harness({ drivers: SAILING });
    // text is about something else, but the authored signature says sailing
    await handler('peer.addr', { groupId: 'b', payload: { requestId: 'r4', type: 'offer', text: 'weekend plans', driverSignature: { tags: ['sailing'] }, from: 'x' } });
    expect(events.find((e) => e.payload?.driverMatch)?.payload.topReason).toBe('you both name: sailing');
  });
});
