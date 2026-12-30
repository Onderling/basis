/**
 * THE YES FOR A CONNECTION'S ACT ABOVE ITS CEILING. A connected program calls an act heavier than the ceiling the person
 * gave it: nothing runs, the program hears `{pending, id}`, and the request is a card in the person's own "+" on the
 * device that took the call. No → nothing written, the card closes; Yes → the act runs once, as the granting self,
 * and the card closes `done`. The answer is the person's alone: a door's or a connection's call to it is refused, and
 * the op is on the door's never list. A card that waited too long refuses; a card a restart left open is closed and
 * its program told `expired`.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, DataPart } from '@onderling/core';
import { EventLog } from '../src/eventLog.js';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource } from '@onderling/item-store';
import { householdManifest } from '../../household/manifest.js';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { paramsManifest } from '../src/v2/paramsManifest.js';
import { assistantManifest } from '../src/v2/assistantManifest.js';
import { compileConnectionGrant } from '../src/v2/connections.js';
import { exposeConnectionDoor } from '../src/v2/connectionActing.js';
import { createConnectionYes, CONNECTION_YES_APP, CONNECTION_YES_OP } from '../src/v2/connectionYes.js';
import { createBotThreads, memoryThreadStore } from '../src/v2/botThreads.js';
import { plusThreadId } from '../src/v2/plusThread.js';
import { STEP_UP_TTL_MS } from '../src/v2/stepUp.js';

async function owner() {
  const deviceLog = new EventLog({ initial: [], muted: [] });
  const A = await createRealHouseholdAgent({ seedHousehold: false, settingsDataSource: memoryDataSource(), deviceLog, t: (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k), a2aManifests: [householdManifest, paramsManifest] });
  const caller = await AgentIdentity.generate(new VaultMemory());
  await A.surfaceGrantsReady?.();
  const args = compileConnectionGrant({ viewPubKey: caller.pubKey, ops: ['household.addItem'], sections: ['family'], ceiling: 2 });
  const g = await A.callSkill('household', 'grantSurface', { ...args, label: 'boodschappen-app' });
  if (!g?.ok) throw new Error(`grantSurface: ${JSON.stringify(g)}`);
  const turns = () => createBotThreads({ eventLog: deviceLog, store: memoryThreadStore() }).memory.turns(plusThreadId(A.identity?.chat?.pubKey ?? null), 50);
  const items = async () => ((await A.callSkill('household', 'listOpenItems', { circleId: 'family' }))?.items ?? []).map((i) => i.text ?? i.label);
  return { A, caller, token: g.tokens[0], turns, items, log: deviceLog };
}

const call = (A, token, op, args) => A.sa.agent.skills.get(op).handler({
  parts: [DataPart(args)], envelope: { payload: { type: 'task', skillId: op, _token: token } },
});
const answer = (A, word, card) => A.callSkill(CONNECTION_YES_APP, CONNECTION_YES_OP, { answer: `${word} ${card.held.id}`, asker: card.held.asker, person: card.held.person });

describe('a connection\'s act above its ceiling waits for the person\'s yes', () => {
  it('held: the program hears pending, nothing runs, the card is in the person\'s own "+"', async () => {
    const o = await owner();
    const res = await call(o.A, o.token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    expect(res, JSON.stringify(res)).toMatchObject({ ok: true, pending: true });
    expect(await o.items()).not.toContain('bananas');
    const card = o.turns().find((x) => x.held && !x.held.outcome);
    expect(card?.held).toMatchObject({ id: res.id, asker: o.caller.pubKey, person: 'default' });
    expect(card.text).toContain('boodschappen-app');
    // the card says where it lands and what the program filled in
    expect(card.text).toContain('circle.mydata.connection_yes_card_where');
    expect(card.text).toContain('what goes on it: bananas');   // the op's own word for the argument, never its raw name
    await o.A.shutdown?.();
  }, 120_000);

  it('with the person\'s "+" memory off no card can be kept: refused, nothing held, nothing written', async () => {
    const o = await owner();
    // the person's own setting, in the one store both shells paint
    o.A.plusThreads().setMode(plusThreadId(o.A.identity?.chat?.pubKey ?? null), 'off');
    const res = await call(o.A, o.token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    expect(res, 'memory off still held the act (a card nobody can see)').toMatchObject({ ok: false, refusal: { code: 'not-asked' } });
    expect(o.log.query({}).some((e) => e?.payload?.held)).toBe(false);
    expect(await o.items()).not.toContain('bananas');
    await o.A.shutdown?.();
  }, 120_000);

  it('no: nothing written, the card closes', async () => {
    const o = await owner();
    await call(o.A, o.token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    const card = o.turns().find((x) => x.held);
    expect(await answer(o.A, 'nee', card)).toMatchObject({ ok: true });
    expect(await o.items()).not.toContain('bananas');
    expect(o.turns().at(-1).held).toMatchObject({ id: card.held.id, outcome: 'declined' });
    await o.A.shutdown?.();
  }, 120_000);

  it('yes: written once, as asked; a second yes runs nothing', async () => {
    const o = await owner();
    await call(o.A, o.token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    const card = o.turns().find((x) => x.held);
    const yes = await answer(o.A, 'ja', card);
    expect(yes?.ok === false ? yes : null, JSON.stringify(yes)).toBeNull();
    expect((await o.items()).filter((x) => x === 'bananas')).toHaveLength(1);
    expect(o.turns().at(-1).held).toMatchObject({ id: card.held.id, outcome: 'done' });
    expect(await answer(o.A, 'ja', card)).toMatchObject({ ok: false });
    expect((await o.items()).filter((x) => x === 'bananas')).toHaveLength(1);
    await o.A.shutdown?.();
  }, 120_000);

  it('the answer is the person\'s alone: a door\'s person is refused, and a connection never reaches the op', async () => {
    const o = await owner();
    await call(o.A, o.token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    const card = o.turns().find((x) => x.held);
    const fromDoor = await o.A.callSkill(CONNECTION_YES_APP, CONNECTION_YES_OP, { answer: `ja ${card.held.id}`, asker: card.held.asker, person: 'default' }, { caller: 'telegram:9' });
    expect(fromDoor).toMatchObject({ ok: false });
    expect(await o.items()).not.toContain('bananas');
    const defs = [];
    await exposeConnectionDoor({ manifests: [assistantManifest], callSkill: async () => ({ ok: true }), register: (d) => defs.push(d), isOwnSelf: () => true, grantsOfIssuer: async () => ({ activeEntryOf: () => null }) });
    expect(defs.find((d) => d.id === `${CONNECTION_YES_APP}.${CONNECTION_YES_OP}`)?.policy, 'a connection could answer its own card').toBe('never');
    await o.A.shutdown?.();
  }, 120_000);
});

describe('a card that waits', () => {
  const holder = () => {
    const log = new EventLog({ initial: [], muted: [] });
    const clock = { now: 0 };
    const told = [];
    const ran = [];
    const yes = createConnectionYes({
      deviceLog: log, selfKeys: () => ['SELF'], t: (k) => k,
      tell: async (k, o) => { told.push({ k, ...o }); },
      run: async (req) => { ran.push(req.op); return { ok: true }; },
      stillGranted: async () => true,
      clock: { now: () => clock.now, setTimer: () => null },
    });
    const turns = () => createBotThreads({ eventLog: log, store: memoryThreadStore() }).memory.turns(plusThreadId('SELF'), 50);
    return { log, clock, told, ran, yes, turns };
  };

  it('a card that waited past its time refuses: nothing runs', async () => {
    const h = holder();
    const r = await h.yes.hold({ person: 'default', asker: 'PROG', issuer: 'SELF', tokenId: 't1', program: 'p', app: 'params', op: 'set-param', args: {}, what: 'w' });
    h.clock.now = STEP_UP_TTL_MS + 1;
    const late = await h.yes.approve({ answer: `ja ${r.id}`, asker: 'PROG', person: 'default' });
    expect(late).toMatchObject({ ok: false, error: { code: 'expired' } });
    expect(h.ran).toEqual([]);
    expect(h.told).toEqual([expect.objectContaining({ k: 'PROG', outcome: 'expired' })]);
  });

  it('two programs given the same short id: each answer reaches its own request, with its own grant', async () => {
    const log = new EventLog({ initial: [], muted: [] });
    const checked = [];
    const ran = [];
    const yes = createConnectionYes({
      deviceLog: log, selfKeys: () => ['SELF'], t: (k) => k, tell: async () => {},
      run: async (req, h) => { ran.push([req.op, h.viewPubKey]); return { ok: true }; },
      stillGranted: async (g) => { checked.push(g.tokenId); return true; },
      clock: { setTimer: () => null, makeId: () => 'SAME' },
    });
    await yes.hold({ person: 'default', asker: 'PROG-A', issuer: 'SELF', tokenId: 'tok-a', program: 'a', app: 'params', op: 'op-a', args: {}, what: 'a' });
    await yes.hold({ person: 'default', asker: 'PROG-B', issuer: 'SELF', tokenId: 'tok-b', program: 'b', app: 'params', op: 'op-b', args: {}, what: 'b' });
    await yes.approve({ answer: 'ja SAME', asker: 'PROG-B', person: 'default' });
    expect(ran).toEqual([['op-b', 'PROG-B']]);
    expect(checked, 'B\'s yes was judged by A\'s grant').toEqual(['tok-b']);
    await yes.approve({ answer: 'ja SAME', asker: 'PROG-A', person: 'default' });
    expect(ran).toEqual([['op-b', 'PROG-B'], ['op-a', 'PROG-A']]);
    expect(checked).toEqual(['tok-b', 'tok-a']);
  });

  it('a card a restart left open is closed at the next start, and its program told expired', async () => {
    const h = holder();
    await h.yes.hold({ person: 'default', asker: 'PROG', issuer: 'SELF', tokenId: 't1', program: 'p', app: 'params', op: 'set-param', args: {}, what: 'w' });
    // the restart: a new holder over the same log
    const told = [];
    const again = createConnectionYes({ deviceLog: h.log, selfKeys: () => ['SELF'], t: (k) => k, tell: async (k, o) => { told.push({ k, ...o }); }, run: async () => ({ ok: true }), stillGranted: async () => true });
    await again.sweep();
    expect(told).toEqual([{ k: 'PROG', outcome: 'expired', op: 'set-param' }]);
    expect(h.turns().at(-1).held).toMatchObject({ asker: 'PROG', outcome: 'expired' });
    await again.sweep();
    expect(told, 'a closed card is told twice').toHaveLength(1);
  });
});

describe('the card both shells paint', () => {
  it('a card is open until a later turn closes it; a tap calls the one op for it', async () => {
    const { heldCardOpen, heldCardAnswer } = await import('../src/v2/connectionYes.js');
    const ask = { who: 'assistant', text: 'q', held: { id: 'AB12', asker: 'PROG', person: 'default' } };
    const shut = { who: 'assistant', text: 'done', held: { id: 'AB12', asker: 'PROG', outcome: 'done' } };
    expect(heldCardOpen(ask, [ask])).toBe(true);
    expect(heldCardOpen(ask, [ask, shut])).toBe(false);
    expect(heldCardOpen(shut, [ask, shut])).toBe(false);
    expect(heldCardOpen({ who: 'you', text: 'x' }, [])).toBe(false);
    expect(heldCardAnswer(ask.held, true)).toEqual({ app: CONNECTION_YES_APP, op: CONNECTION_YES_OP, args: { answer: 'ja AB12', asker: 'PROG', person: 'default' } });
    expect(heldCardAnswer(ask.held, false).args.answer).toBe('nee AB12');
  });
  it('the card names what the program filled in, short, and never the circle id', async () => {
    const { heldArgsSummary } = await import('../src/v2/connectionYes.js');
    expect(heldArgsSummary({ circleId: 'c-1', text: 'bananas', type: 'shopping' }, { text: 'what goes on it', type: 'on which list' })).toBe('what goes on it: bananas, on which list: shopping');
    expect(heldArgsSummary({ circleId: 'c-1' })).toBeNull();
    expect(heldArgsSummary({ text: 'x'.repeat(60) }, { text: 'what' })).toMatch(/^what: x{39}…$/);
  });
});
