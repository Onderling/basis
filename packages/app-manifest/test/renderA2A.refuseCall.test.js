/**
 * A shell's own check of a verified call before the op runs (`refuseCall`): a refusal `{layer, code}` refuses it with
 * that code and the op never runs; nothing lets it go on. It sees the args the op would get (after `declaredOnly` when
 * the shell answers as a person), the op's declaration and the call's context (its token).
 */
import { describe, it, expect } from 'vitest';
import { renderA2A } from '../src/renderA2A.js';

const manifest = { appId: 'lists', operations: [{ id: 'listItems', verb: 'list', params: [{ name: 'list' }] }] };

describe('renderA2A — refuseCall', () => {
  it('refuses with the shell\'s code before the op; lets the call through when it answers nothing', async () => {
    const calls = [];
    const callSkill = async (app, op, args) => { calls.push(args); return { ok: true }; };
    const seen = [];
    const refuseCall = async (h, op, args) => {
      seen.push({ token: h.envelope?.payload?._token ?? null, op: op.id, args });
      return args.circleId === 'work' ? { layer: 'grant', code: 'circle-not-held' } : null;
    };
    const [list] = renderA2A(manifest, { callSkill }, { refuseCall });
    const out = await list.handler({ parts: [{ data: { circleId: 'work' } }], envelope: { payload: { _token: { id: 't1' } } } });
    expect(out).toEqual({ ok: false, error: 'circle-not-held', refusal: { layer: 'grant', code: 'circle-not-held' } });
    expect(calls).toHaveLength(0);
    expect(seen[0]).toEqual({ token: { id: 't1' }, op: 'listItems', args: { circleId: 'work' } });
    expect(await list.handler({ parts: [{ data: { circleId: 'family' } }] })).toEqual({ ok: true });
    expect(calls).toEqual([{ circleId: 'family' }]);
  });

  it('with ctxFor, it sees only the declared params', async () => {
    const seen = [];
    const [list] = renderA2A(manifest, { callSkill: async () => ({ ok: true }) }, {
      ctxFor: async () => ({ caller: 'telegram:1' }),
      refuseCall: async (h, op, args) => { seen.push(args); return null; },
    });
    await list.handler({ parts: [{ data: { list: 'B', circleId: 'work' } }] });
    expect(seen).toEqual([{ list: 'B' }]);
  });
});
