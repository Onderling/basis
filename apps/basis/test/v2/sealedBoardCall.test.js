/**
 * Every write to a sealed circle's board is sealed or refused at the shell's one agent call (`sealBoardWrites`),
 * whichever door it came through; the board's own screen, which seals before it calls, is not sealed twice.
 */
import { describe, it, expect } from 'vitest';
import { sealBoardWrites, boardPostOpener } from '../../src/v2/sealedBoardCall.js';
import { scopePinboardCallSkill, SCOPED_WRITE_OPS, SEALED_WITH_THE_WORDS } from '../../src/v2/circlePinboardScope.js';

const strategy = { seal: (s) => `fp1:${s}`, open: (s) => s.replace(/^fp1:/, '') };
const POLICIES = { sealed: { storagePosture: 'p2' }, open: { storagePosture: 'p0' }, unread: { policyPending: true } };

function shell(o = {}) {
  const got = [];
  const agent = async (app, op, args, ctx) => { got.push({ app, op, args, ctx }); return { ok: true, message: `Posted: ${args?.text}` }; };
  const call = sealBoardWrites(agent, { policyOf: async (c) => POLICIES[c] ?? {}, strategyFor: async () => strategy, t: (k) => `t:${k}`, ...o });
  return { call, got };
}

describe('sealBoardWrites', () => {
  it('seals every board write with words, by the circle it names, however the door names it', async () => {
    for (const op of SCOPED_WRITE_OPS) {
      for (const where of [{ groupId: 'sealed' }, { circleId: 'sealed' }, { targets: [{ kind: 'group', groupId: 'sealed' }] }]) {
        const { call, got } = shell();
        await call('pinboard', op, { text: 'ladder', ...where });
        expect(got[0].args.text, `${op} by ${Object.keys(where)[0]}`).toBe('fp1:ladder');
      }
    }
  });

  it('the person reads their own words back, and which door it was travels on', async () => {
    const { call, got } = shell();
    const r = await call('pinboard', 'postRequest', { text: 'ladder', groupId: 'sealed' }, { door: 'tap' });
    expect(r.message).toBe('Posted: ladder');
    expect(got[0].ctx).toEqual({ door: 'tap' });
  });

  it('the board\'s own screen on top of it: sealed once, and still when the args were copied on the way', async () => {
    const { call, got } = shell();
    const copying = (app, op, args, ctx) => call(app, op, { ...args }, ctx);
    const screen = scopePinboardCallSkill(copying, 'sealed', async () => strategy, null, { sealed: () => true });
    await screen('pinboard', 'postRequest', { text: 'tent' });
    expect(got[0].args.text).toBe('fp1:tent');
    expect(JSON.stringify(got[0].args), 'the mark never reaches the wire').toBe('{"text":"fp1:tent","groupId":"sealed"}');
  });

  it('no key yet, a policy not read yet, or a shell that cannot seal: refused in words, nothing written', async () => {
    for (const [circle, o] of [['sealed', { strategyFor: async () => null }], ['unread', { strategyFor: async () => null }], ['sealed', { strategyFor: null }]]) {
      const { call, got } = shell(o);
      expect(await call('pinboard', 'postRequest', { text: 'x', groupId: circle })).toEqual({
        ok: false, code: 'sealed-circle-key-not-ready', error: 't:circle.noticeboard.key_not_ready',
      });
      expect(got).toEqual([]);
    }
  });

  it('leaves the rest alone: a circle that does not seal, a write that names no circle, a read, another app', async () => {
    const { call, got } = shell({ strategyFor: async (c) => (c === 'sealed' ? strategy : null) });
    await call('pinboard', 'postRequest', { text: 'a', groupId: 'open' });
    await call('pinboard', 'postRequest', { text: 'b' });
    await call('pinboard', 'listOpenRequests', { groupId: 'sealed' });
    await call('tasks', 'addTask', { text: 'c', circleId: 'sealed' });
    expect(got.map((g) => g.args.text)).toEqual(['a', 'b', undefined, 'c']);
  });

  it('a list read back is opened by each item\'s own circle; one this device has no key for stays sealed', async () => {
    const items = [
      { id: '1', text: 'fp1:ladder', label: 'fp1:ladder', groupId: 'sealed' },
      { id: '2', text: 'fp1:tent', source: { targets: [{ kind: 'group', groupId: 'other' }] } },
      { id: '3', text: 'plain', source: { groupId: 'open' } },
    ];
    const call = sealBoardWrites(async () => ({ items, n: 3 }), {
      policyOf: async (c) => (c === 'other' ? POLICIES.sealed : POLICIES[c]), strategyFor: async (c) => (c === 'sealed' ? strategy : null),
    });
    const r = await call('pinboard', 'listFeed', {});
    expect(r.n).toBe(3);
    expect(r.items.map((i) => i.text)).toEqual(['ladder', 'fp1:tent', 'plain']);
    expect(r.items[0].label).toBe('ladder');
  });

  it('a list with nothing sealed asks for no key: building a key reads lists through this same call', async () => {
    let asked = 0;
    const call = sealBoardWrites(async () => ({ items: [{ id: '1', text: 'a member', groupId: 'sealed' }] }), {
      policyOf: async () => POLICIES.sealed, strategyFor: async () => { asked += 1; return strategy; },
    });
    await call('pinboard', 'listOpenRequests', { type: 'membership-redemption' });
    expect(asked).toBe(0);
  });

  // WHAT IS MADE FROM THE WORDS IS SEALED WITH THEM. Every argument a board write takes is on one of these two lists: a
  // new one fails here until somebody says which it is.
  const STAYS_READABLE = {
    postRequest: { intent: 'ask, offer or lend: the person picks it', dueAt: 'a date the person picks' },
    respondToItem: { itemId: 'an id', body: 'an answer, sent to the one who posted and not to the circle' },
    cancelRequest: { requestId: 'an id' },
    markReturned: { requestId: 'an id' },
    assignLend: { itemId: 'an id', borrowerWebid: 'a member' },
    postAnnouncement: { groupId: 'the circle' },
  };

  it('every argument of every board write is either sealed or named here as not taken from the words', async () => {
    const { default: manifest } = await import('../../../pinboard/manifest.js').then((m) => ({ default: Object.values(m).find((x) => x?.operations) }));
    for (const op of SCOPED_WRITE_OPS) {
      const declared = (manifest.operations.find((o) => o.id === op)?.params ?? []).map((p) => p.name);
      const loose = declared.filter((n) => n !== 'text' && !SEALED_WITH_THE_WORDS.includes(n) && !STAYS_READABLE[op]?.[n]);
      expect(loose, `${op}: seal it (SEALED_WITH_THE_WORDS) or say why not`).toEqual([]);
    }
  });

  it('the labels, the category and the signature made from the words leave sealed, and come back', async () => {
    const { call, got } = shell();
    const made = {
      requiredSkills: ['ladder'], skillTags: ['ladder-tag'], tags: ['ladder-t'], skill: 'ladder-s', categoryId: 'ladder-cat',
      driverSignature: { text: 'ladder', tags: ['ladder'] },
    };
    expect(Object.keys(made).sort(), 'every sealed field is tried here').toEqual([...SEALED_WITH_THE_WORDS].sort());
    await call('pinboard', 'postRequest', { text: 'ladder', intent: 'ask', groupId: 'sealed', ...made });
    const sent = got[0].args;
    expect(sent.intent).toBe('ask');
    const readable = JSON.stringify(sent, (k, v) => (typeof v === 'string' && v.startsWith('fp1:') ? 'SEALED' : v));
    expect(readable, 'a word of the post is readable beside it').not.toContain('ladder');

    const stored = { id: '1', text: sent.text, requiredSkills: sent.requiredSkills, groupId: 'sealed', source: { from: 'anna' } };
    const read = sealBoardWrites(async () => ({ items: [stored] }), { policyOf: async () => POLICIES.sealed, strategyFor: async () => strategy });
    const [item] = (await read('pinboard', 'listFeed', {})).items;
    expect(item.text).toBe('ladder');
    expect(item.requiredSkills).toEqual(['ladder']);
    expect(item.source).toEqual({ from: 'anna', skillTags: ['ladder-tag', 'ladder-t', 'ladder-s'], categoryId: 'ladder-cat', driverSignature: made.driverSignature });
  });

  it('labels this device cannot open are no labels: the sealed form is never shown or matched as one', async () => {
    const wrong = { seal: strategy.seal, open: () => { throw new Error('not a recipient'); } };
    const read = sealBoardWrites(async () => ({ items: [{ id: '1', text: 'fp1:x', requiredSkills: ['fp1:y'], groupId: 'sealed' }] }), { policyOf: async () => POLICIES.sealed, strategyFor: async () => wrong });
    const [item] = (await read('pinboard', 'listFeed', {})).items;
    expect(item).toMatchObject({ text: 'fp1:x', requiredSkills: [] });
  });

  it('a failure that is not about the seal is passed on as it was', async () => {
    const call = sealBoardWrites(async () => { throw new Error('boom'); }, { policyOf: async () => POLICIES.sealed, strategyFor: async () => strategy });
    await expect(call('pinboard', 'postRequest', { text: 'x', groupId: 'sealed' })).rejects.toThrow('boom');
  });
});
