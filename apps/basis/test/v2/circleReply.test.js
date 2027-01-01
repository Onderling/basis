import { describe, it, expect } from 'vitest';
import { circleReplyText } from '../../src/v2/circleReply.js';
import { runDispatch } from '../../src/dispatch.js';

const t = (k, p) => (p ? `${k}:${JSON.stringify(p)}` : k);

describe('circleReplyText', () => {
  it('distinguishes add vs complete by verb (the bug: both were "✓ X")', () => {
    const reply = { payload: { task: { text: 'buy milk' } } };
    expect(circleReplyText(reply, { verb: 'add', t })).toBe('circle.bot.added:{"label":"buy milk"}');
    expect(circleReplyText(reply, { verb: 'complete', t })).toBe('circle.bot.completed:{"label":"buy milk"}');
  });
  it('other verbs fall back to the generic ✓ label', () => {
    expect(circleReplyText({ payload: { title: 'X' } }, { verb: 'claim', t })).toBe('circle.bot.ok:{"label":"X"}');
  });
  it('reads the label across payload shapes', () => {
    expect(circleReplyText({ payload: { name: 'N' } }, { verb: 'add', t })).toBe('circle.bot.added:{"label":"N"}');
    expect(circleReplyText({ payload: 'just text' }, { verb: 'x', t })).toBe('circle.bot.ok:{"label":"just text"}');
  });
  it('surfaces an error via circle.bot.failed with the message', () => {
    expect(circleReplyText({ error: { message: 'boom' } }, { t })).toBe('circle.bot.failed:{"msg":"boom"}');
  });
  it('a list payload with labels → enumerated bullets; empty → listEmpty; no labels → listed(n)', () => {
    expect(circleReplyText({ payload: { items: [{ label: 'bread' }, { text: 'milk' }] } }, { t })).toBe('• bread\n• milk');
    expect(circleReplyText({ payload: { items: [] } }, { t })).toBe('circle.bot.listEmpty');
    expect(circleReplyText({ payload: { items: [1, 2, 3] } }, { t })).toBe('circle.bot.listed:{"n":3}');  // no labels → count
    expect(circleReplyText({ payload: {} }, { t })).toBe('circle.bot.done');
    expect(circleReplyText(null, { t })).toBe('circle.bot.done');
  });

  it('§1b: unwraps a GENERIC capability reply {via:generic, result} — add shows the note body, list enumerates', () => {
    // add·note → dispatchCapability envelope around the stored item (content field is `body`)
    const add = { payload: { ok: true, via: 'generic', atom: 'add', result: { ok: true, item: { type: 'note', body: 'buy stamps' } } } };
    expect(circleReplyText(add, { verb: 'add', t })).toBe('circle.bot.added:{"label":"buy stamps"}');
    // list·note → the items live under result.items; bodies are enumerated
    const list = { payload: { ok: true, via: 'generic', atom: 'list', result: { items: [{ type: 'note', body: 'stamps' }, { type: 'note', body: 'milk' }] } } };
    expect(circleReplyText(list, { verb: 'list', t })).toBe('• stamps\n• milk');
  });
});

describe('circleReplyText — the household families read as on the bot', () => {
  // the reply as the waist hands it to the web and mobile circle composer (`runDispatch`), with the op that ran
  const ran = (opId, payload) => runDispatch({ kind: 'ready', opId, appOrigin: 'lists', args: {} }, async () => payload);

  it('an add to a list names the list and the thing — not "Klaar."', async () => {
    const reply = await ran('addToList', { ok: true, itemId: 'i1', kind: 'list-item', entry: 'melk', list: 'Boodschappen', message: 'x' });
    expect(circleReplyText(reply, { verb: 'add', t })).toBe('circle.lists.added:{"text":"melk","name":"Boodschappen"}');
  });

  it('a claimed chore says it is taken, with its day — not "✓ label"', async () => {
    const reply = await ran('claimTask', { ok: true, message: 'x', itemId: 'c1', task: { id: 'c1', text: 'lamp vervangen', assignees: ['me'] } });
    expect(circleReplyText(reply, { verb: 'claim', t })).toBe('circle.reply.chore_claimed:{"title":"lamp vervangen","when":""}');
  });

  it('an op the bot does not reach keeps the bubble it had', async () => {
    const reply = await ran('someOtherOp', { title: 'X' });
    expect(circleReplyText(reply, { verb: 'claim', t })).toBe('circle.bot.ok:{"label":"X"}');
  });
  it('a payload that says it failed is worded as a failure, never as done — a known code in its own sentence', () => {
    // a two-self device, a grant naming no self: the op answers granted:false + a code, it did not throw
    expect(circleReplyText({ payload: { granted: false, error: 'self-required' } }, { verb: 'update', t })).toBe('circle.errors.self_required');
    expect(circleReplyText({ payload: { ok: false, error: 'self-required', installed: false } }, { verb: 'add', t })).toBe('circle.errors.self_required');
    // a code without a sentence of its own: the failed line, with the code
    expect(circleReplyText({ payload: { ok: false, error: 'card-parse-failed' } }, { verb: 'add', t })).toBe('circle.bot.failed:{"msg":"card-parse-failed"}');
  });

  // L2207 — folio's file ops: a refusal in its own sentence, a pod act in its own words, a read never "Klaar."
  it('folio: no pod, not built, not on the pod — each in its own sentence; what was done, in its words', async () => {
    expect(circleReplyText(await ran('deleteFromPod', { ok: false, error: 'folio-no-pod' }), { verb: 'remove', t })).toBe('circle.errors.folio_no_pod');
    expect(circleReplyText(await ran('saveToMyPod', { ok: false, error: 'folio-not-built' }), { verb: 'add', t })).toBe('circle.errors.folio_not_built');
    expect(circleReplyText(await ran('deleteFromPod', { ok: false, error: 'folio-not-on-pod' }), { verb: 'remove', t })).toBe('circle.errors.folio_not_on_pod');
    expect(circleReplyText(await ran('deleteFromPod', { ok: true, name: 'a.md', message: 'x' }), { verb: 'remove', t })).toBe('circle.folio.deleted:{"name":"a.md"}');
    expect(circleReplyText(await ran('verifyPodState', { ok: true, name: 'a.md', onPod: true, sameSize: false }), { verb: 'read', t })).toBe('circle.folio.on_pod_other_size:{"name":"a.md"}');
    expect(circleReplyText(await ran('verifyPodState', { ok: true, name: 'a.md', onPod: false }), { verb: 'read', t })).toBe('circle.folio.not_on_pod:{"name":"a.md"}');
    expect(circleReplyText(await ran('readNote', { name: 'a.md', textShown: false, message: 'x' }), { verb: 'list', t })).toBe('circle.folio.text_not_shown:{"name":"a.md"}');
    expect(circleReplyText(await ran('shareFolder', { ok: true, sent: false, share: { sharePath: '/notes' }, message: 'x' }), { verb: 'add', t })).toBe('circle.folio.token_made:{"folder":"/notes"}');
  });
});
