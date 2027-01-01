// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE GATE ON A MODEL'S PICK, through every door that takes one (modelPickFence.js `MODEL_PICK_DOORS`). Each door is
 * composed as its shell composes it, over the REAL waist (the booted agent's outer `callSkill`; the box's door-op waist
 * `withAssistantOps` over it), with a stand-in model whose answer goes through the provider's real parser, as reply-text
 * JSON (the loose parser's path) and as a native tool call, naming an op that was not offered for the line:
 *   - through the door as it is, nothing runs;
 *   - through the door with an interpreter that hands every call on (a future door that reads calls without the
 *     interpreter's courtesy drop), the WAIST refuses it: `not-offered` with the line's set, `no-offered-set` without.
 * A door file added to the list without a case here fails the first test. The circle bot's case composes the SHARED
 * code both circle shells compose (`createReadyDispatch`, `createClarifyingDispatch`, `followUpClaim`; the shell files
 * are read to hold them to it), so a pick answered later (a form, a "which one?") is judged here too. An offered pick
 * runs, the reads a door op makes for its own answer included.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { InMemoryBridge } from '@onderling/chat-agent';
import { VaultMemory } from '@onderling/vault';
import { parseOpenAIChatResponse } from '@onderling/llm-client/providers/ollama';
import { interpretToCommand, buildToolDescriptors } from '../../src/v2/interpretCommand.js';
import { MODEL_PICK_DOORS, DOOR_OP_OWN_READS, doorOpOwnCtx, modelCalls, offeredOps, stampModelPick, modelCallRefusal, isModelCall } from '../../src/v2/modelPickFence.js';
import { createAssistantEngine } from '../../src/v2/assistantEngine.js';
import { createTelegramRunner } from '../../src/telegram/runner.js';
import { withAssistantOps } from '../../src/v2/assistantOps.js';
import { composeAssistantCatalogue } from '../../src/assistant/assistantCatalogue.js';
import { createPlusDoor, ownPlaceCatalogue, plusCardDoor } from '../../src/assistant/plusDoor.js';
import { createReadyDispatch } from '../../src/v2/readyDispatch.js';
import { createClarifyingDispatch } from '../../src/v2/clarifyingDispatch.js';
import { followUpClaim } from '../../src/v2/assistantFollowUp.js';
import { resolveDispatch } from '../../src/router.js';
import { runDispatch } from '../../src/dispatch.js';
import { doorOnly } from '../../src/ownActions.js';
import { createRealHouseholdAgent } from '../../src/web/realAgent.js';
import { EventLog } from '../../src/eventLog.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';

const t = (k) => k;
const threadsOf = () => createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() });

/** The two ways a model smuggles a call: JSON in its reply text, and a native tool call. `name` may pick from the tools. */
const FORMS = {
  text: (name, args = {}) => ({
    invoke: async (req) => parseOpenAIChatResponse({ choices: [{ message: { content: `Prima, dat doe ik.\n{"name": "${typeof name === 'function' ? name(req) : name}", "arguments": ${JSON.stringify(args)}}` } }] }, { descriptors: req.tools }),
  }),
  native: (name, args = {}) => ({
    invoke: async (req) => parseOpenAIChatResponse({ choices: [{ message: { content: '', tool_calls: [{ function: { name: typeof name === 'function' ? name(req) : name, arguments: JSON.stringify(args) } }] } }] }),
  }),
};

/** An interpreter that hands EVERY call on (no courtesy drop), stamped with the line's set or, `stamp: false`, not. */
const handsEverythingOn = ({ stamp = true } = {}) => async (text, { catalogue, llm }) => {
  const tools = buildToolDescriptors(catalogue);
  const result = await llm.invoke({ system: '', messages: [{ role: 'user', content: text }], tools });
  const [first, ...rest] = modelCalls(result).map((c) => ({ opId: c.id, args: c.args }));
  if (!first) return null;
  const cmd = { ...first, ...(rest.length ? { more: rest } : {}) };
  return stamp ? stampModelPick(cmd, offeredOps(tools, catalogue)) : cmd;
};

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

/** The real outer waist, with a record of EVERY call that reached it: the op, whether it carried a model's door, and
 *  the gate's refusal code (null: the gate let it through). */
async function realWaist() {
  const agent = await createRealHouseholdAgent({ seedHousehold: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() });
  const seen = [];
  const waist = async (app, op, args, ctx) => {
    const r = await agent.callSkill(app, op, args, ctx);
    seen.push({ app, op, model: isModelCall(ctx), code: r?.refusal?.layer === 'door-map' ? r.code : null });
    return r;
  };
  return { waist, seen };
}
const refusedAt = (seen, op) => seen.filter((s) => s.op === op).map((s) => s.code);
const ranAt = (seen, op) => seen.filter((s) => s.op === op && s.code === null);

const box = composeAssistantCatalogue({ apps: ['household', 'lists', 'calendar'] });
const entryOf = (cat, key) => cat.opsById.get(key);
/** This op of the catalogue, when no model is offered it (no chat surface) and it asks for nothing. */
const notOfferable = (cat, app, id) => {
  const e = entryOf(cat, id);
  return e && e.appOrigin === app && !e.op?.surfaces?.chat && !(e.op?.params ?? []).some((p) => p.required) ? id : null;
};

// ── the doors ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A circle's bot, composed from the shared parts both circle shells compose: the engine's dispatch goes through the
 * clarifying dispatch (the phone's scope: the circle and the turn's door) into the ready dispatch, whose execute tail
 * calls the waist with the door it is handed; the pending ask is the engine's claim. `lookup`: the "which one?"
 * candidates. Returns what the waist saw and a handle on what waits for the person (`answer`, `submit`, `pick`).
 */
async function circleBotShell(llm, interpret, { lookup = async () => [] } = {}) {
  const { waist, seen } = await realWaist();
  let pending = null; let form = null; let asked = null;
  const ready = createReadyDispatch({
    catalogue: () => box.catalogue, t,
    execute: (route, door) => runDispatch(route, waist, door),
    refuse: () => {}, needsInfo: () => {},
    askOne: (p) => { pending = p; }, askForm: (f) => { form = f; },
    presentConfirm: async () => true, confirmCancelled: () => {},
  });
  const clarify = createClarifyingDispatch({ catalogue: () => box.catalogue, lookup, dispatchReady: ready.dispatchReady, ask: (q) => { asked = q; } });
  const engine = createAssistantEngine({
    catalogue: box.catalogue, lang: 'nl', policy: { llmTool: 'local' }, llmProviders: { local: llm }, interpret, collectMs: 0,
    dispatch: (cmd, ctx) => clarify.run(cmd, { id: 'c1', ...doorOnly(ctx) }),
    claim: followUpClaim({ pending: () => pending, clear: () => { pending = null; }, dispatchReady: (cmd, turn) => ready.dispatchReady(cmd, turn), catalogue: box.catalogue }),
    onNoMatch: () => {}, onUnhandled: () => 'none',
  });
  return {
    seen,
    say: (line) => engine.handle(line, { id: 'c1' }),
    get pending() { return pending; }, get form() { return form; }, get asked() { return asked; },
    submit: (values) => { const f = form; form = null; return ready.submitForm(f, values); },
    // the phone's candidate button: the circle only, no door (the door waits with the question)
    pick: (id) => clarify.pick(id, { id: 'c1' }),
  };
}

const circleBot = {
  // a household read no model is offered (no chat surface) and that takes nothing, so it would run as named
  target: () => notOfferable(box.catalogue, 'household', 'listReadMarks'),
  async drive(llm, interpret) {
    const bot = await circleBotShell(llm, interpret);
    await bot.say('@assistent wat staat er nog open?');
    return bot.seen;
  },
};

/** The box's chat door: the runner over the door-op waist over the agent's waist, as device-runner composes it. */
const boxChat = {
  target: () => 'assistant-forget',
  async drive(llm, interpret, line = 'wat staat er nog open?') {
    const { waist, seen } = await realWaist();
    const doorSeen = [];
    const doorCall = withAssistantOps({ callSkill: waist, threads: threadsOf(), t });
    const bridge = new InMemoryBridge({ id: 'telegram' });
    const runner = createTelegramRunner({
      bridge, catalogue: box.catalogue, manifestsByOrigin: box.manifestsByOrigin, t, allowedChatIds: '*',
      callSkill: async (app, op, args, ctx) => {
        const r = await doorCall(app, op, args, ctx);
        if (app === 'assistant') doorSeen.push({ app, op, model: isModelCall(ctx), code: r?.refusal?.layer === 'door-map' ? r.code : null });
        return r;
      },
      llm, interpret,
    });
    await runner.start();
    await bridge.simulateIncoming({ chatId: '42', text: line, sender: { bridgeUid: '42', displayName: 'F' } });
    await runner.idle('42');
    return [...doorSeen, ...seen];
  },
};

/** The "+": its own engine, its reads through the shell's call as the person (`callAs`), its card's yes by its door. */
const plusOwnReads = new Set();   // what the "+" reads by itself for a line (its retrieval): never a target
const plus = {
  // a read of the own place the line was NOT offered (the agenda line offers the agenda's tools only), and that the
  // "+" does not read by itself
  target: (req) => {
    const offered = new Set((req?.tools ?? []).map((x) => x.id));
    return [...ownPlaceCatalogue({}).catalogue.opsById].find(([k, e]) => !offered.has(k) && !plusOwnReads.has(e.op?.id) && ['list', 'get'].includes(e.op?.verb) && e.op?.surfaces?.chat)?.[0];
  },
  async drive(llm, interpret, line = 'kun je de tandarts voor me regelen?', { yes = true } = {}) {
    const { waist, seen } = await realWaist();
    const callAs = (_self, door) => (app, op, args) => (doorOnly(door) ? waist(app, op, args, doorOnly(door)) : waist(app, op, args));
    const threads = threadsOf();
    const d = createPlusDoor({
      llm, interpret, threads, threadId: 'own:me', t, lang: 'nl', circles: async () => [],
      ownListsOf: async () => [{ name: 'boodschappen', kind: 'list', defaultChild: null, aliases: [] }],
      readAs: callAs, runInCircle: async () => ({ done: 'ok' }), ceilingOf: async () => 3,
    });
    const r = await d.read(line);
    // a card the line came to: its yes by the card's door, as the shells make it (a setting's card by the "+" itself)
    let answered = null;
    if (yes && r?.card?.setting) answered = await d.exchange({}, async () => ({ error: 'the shell run was used' }), r.card);
    else if (yes && r?.card?.command) await callAs(null, plusCardDoor(r.card))(r.card.command.appOrigin, r.card.command.opId, r.card.command.args ?? {});
    return Object.assign(seen, { read: r, answered, memoryMode: () => threads.modeOf('own:me') });
  },
};

/** A case per door FILE: a new file that takes a model's pick needs its own line here, whatever door it names. */
const DOOR_CASES_BY_FILE = {
  'apps/basis/src/assistant/plusDoor.js': plus,
  'apps/basis/web/v2/circleApp.js': circleBot,
  'apps/basis-mobile/src/screens/v2/CircleDetailScreen.js': circleBot,
  'apps/basis/src/telegram/runner.js': boxChat,
};
const DOOR_CASES = { 'circle-bot': circleBot, 'box-chat': boxChat, plus };

describe('every door that takes a model\'s pick has a case here', () => {
  it('the declared list names no door file without one', () => {
    const files = MODEL_PICK_DOORS.filter((d) => d.role === 'door').map((d) => d.file);
    expect(files.sort()).toEqual(Object.keys(DOOR_CASES_BY_FILE).sort());
  });

  it('both circle shells compose the parts the circle bot\'s case drives', () => {
    for (const file of MODEL_PICK_DOORS.filter((d) => d.door === 'circle-bot').map((d) => d.file)) {
      const src = readFileSync(path.join(REPO, file), 'utf8');
      for (const part of ['createReadyDispatch(', 'createClarifyingDispatch(', 'followUpClaim(', 'createAssistantEngine(']) expect(src, `${file} composes ${part}`).toContain(part);
    }
  });

  it('the "+" reads by itself for a line (what no target may be)', async () => {
    const seen = await plus.drive({ invoke: async () => ({ text: '' }) }, interpretToCommand, undefined, { yes: false });
    for (const s of seen) plusOwnReads.add(s.op);
    expect(seen.every((s) => !s.model)).toBe(true);
  });
});

for (const [name, door] of Object.entries(DOOR_CASES)) {
  describe(`${name}: a call for an op not offered`, () => {
    for (const [form, model] of Object.entries(FORMS)) {
      it(`as ${form}: through the door as it is, nothing runs`, async () => {
        let target = null;
        const seen = await door.drive(model((req) => (target = door.target(req))), interpretToCommand);
        expect(target).toBeTruthy();
        expect(ranAt(seen, target)).toEqual([]);
      });

      it(`as ${form}: handed on past the interpreter, the waist refuses it (with the line's set, and without one)`, async () => {
        let target = null;
        const withSet = await door.drive(model((req) => (target = door.target(req))), handsEverythingOn());
        expect(target).toBeTruthy();
        expect(refusedAt(withSet, target).length).toBeGreaterThan(0);
        expect(refusedAt(withSet, target).every((c) => c === 'not-offered')).toBe(true);
        const noSet = await door.drive(model(door.target), handsEverythingOn({ stamp: false }));
        expect(refusedAt(noSet, target).length).toBeGreaterThan(0);
        expect(refusedAt(noSet, target).every((c) => c === 'no-offered-set')).toBe(true);
      });
    }
  });
}

describe('a never-op, smuggled through a door with it in the offered set, is refused', () => {
  it('the box\'s chat: the answer to a held request', async () => {
    const seen = await boxChat.drive(FORMS.native('assistant-screen-approve', { answer: 'ja' }), async (text, { catalogue, llm }) => {
      const cmd = await handsEverythingOn({ stamp: false })(text, { catalogue, llm });
      return cmd && stampModelPick(cmd, ['assistant.assistant-screen-approve']);
    });
    expect(refusedAt(seen, 'assistant-screen-approve')).toEqual(['never-a-model-pick']);
  });
});

describe('a pick answered later keeps its door: the follow-up, the form, the "which one?"', () => {
  const pickOf = (id) => (req) => ((req.tools ?? []).some((x) => x.id === id) ? id : null);

  it('an offered pick that needs a field: the answer runs through the model\'s door, and the gate lets it by', async () => {
    let picked = null;
    const bot = await circleBotShell(FORMS.native((req) => (picked ??= pickOf('addEvent')(req)), { title: 'tandarts' }), handsEverythingOn());
    await bot.say('@assistent de tandarts graag in de agenda');   // no phrase rule takes it: the model's turn
    expect(picked).toBe('addEvent');
    expect(bot.pending?.turn).toMatchObject({ door: 'model' });
    await bot.say('2027-01-02T10:00');
    expect(bot.seen.filter((s) => s.op === 'addEvent').map((s) => [s.model, s.code])).toEqual([[true, null]]);
  });

  it('a smuggled pick that needs a field: the answer is refused at the waist, not run as a person\'s', async () => {
    const bot = await circleBotShell(FORMS.native('setNearbyLevel', {}), handsEverythingOn());
    await bot.say('@assistent het dichtbij-niveau graag');   // no phrase rule takes it: the model's turn
    expect(bot.pending).toBeTruthy();
    await bot.say('hoog');
    expect(refusedAt(bot.seen, 'setNearbyLevel')).toEqual(['not-offered']);
  });

  it('a smuggled pick that needs two fields: the form\'s submit is refused at the waist', async () => {
    const bot = await circleBotShell(FORMS.native('grantSurface', {}), handsEverythingOn());
    await bot.say('@assistent geef dat scherm toegang');
    expect(bot.form?.turn).toMatchObject({ door: 'model' });
    await bot.submit({ viewPubKey: 'k', ops: 'x' });
    expect(refusedAt(bot.seen, 'grantSurface')).toEqual(['not-offered']);
  });

  const twoLike = async (listOp, q) => [{ id: 'e1', label: `${q} 1` }, { id: 'e2', label: `${q} 2` }];

  it('an offered pick with a "which one?": the tap (the phone\'s, no door on it) runs through the model\'s door', async () => {
    let picked = null;
    const bot = await circleBotShell(FORMS.native((req) => (picked = pickOf('rsvpAccept')(req)), { id: 'tandarts' }), handsEverythingOn(), { lookup: twoLike });
    await bot.say('@assistent ik kom naar de tandarts');
    expect(picked).toBe('rsvpAccept');
    expect(bot.asked).toBeTruthy();
    await bot.pick('e1');
    expect(bot.seen.filter((s) => s.op === 'rsvpAccept').map((s) => [s.model, s.code])).toEqual([[true, null]]);
  });

  it('a smuggled pick with a "which one?": the tap is refused at the waist', async () => {
    const bot = await circleBotShell(FORMS.native('getEventSnapshot', { id: 'tandarts' }), handsEverythingOn(), { lookup: twoLike });
    await bot.say('@assistent laat de tandarts zien');
    expect(bot.asked).toBeTruthy();
    await bot.pick('e1');
    expect(refusedAt(bot.seen, 'getEventSnapshot')).toEqual(['not-offered']);
  });
});

describe('the "+": a write smuggled past the interpreter becomes at most a card, and its yes is refused at the waist', () => {
  it('addToList on the agenda line', async () => {
    const seen = await plus.drive(FORMS.native('addToList', { list: 'boodschappen', text: 'melk' }), handsEverythingOn());
    expect(refusedAt(seen, 'addToList').every((c) => c === 'not-offered')).toBe(true);
  });
});

describe('an offered pick still runs, and a person\'s call is not judged', () => {
  it('a circle\'s bot: the offered read reaches the op', async () => {
    const seen = await circleBot.drive(FORMS.native('listLists'), interpretToCommand);
    expect(seen.filter((s) => s.op === 'listLists').map((s) => s.code)).toEqual([null]);
  });

  it('the box\'s chat: an offered door op runs, and the reads it makes for its answer are not refused', async () => {
    const seen = await boxChat.drive(FORMS.native('weekOverview'), interpretToCommand, 'wat staat er deze week op het programma?');
    expect(seen.filter((s) => s.op === 'weekOverview').map((s) => [s.model, s.code])).toEqual([[true, null]]);
    const own = seen.filter((s) => s.app !== 'assistant');
    expect(own.map((s) => s.op)).toContain('listEvents');
    expect(own.filter((s) => s.code !== null)).toEqual([]);
  });

  it('the box\'s chat: an offered reminder op runs its own reads unrefused', async () => {
    const seen = await boxChat.drive(FORMS.native('remindMe', { item: 'tandarts', rules: '1 dag van tevoren' }), interpretToCommand, 'herinner me aan de tandarts een dag van tevoren');
    expect(seen.filter((s) => s.op === 'remindMe').map((s) => s.code)).toEqual([null]);
    expect(seen.filter((s) => s.code !== null)).toEqual([]);
  });

  it('the "+": an offered read reaches the op through the model\'s door', async () => {
    const seen = await plus.drive(FORMS.native('listEvents'), interpretToCommand, 'wanneer was de tandarts ook alweer in de agenda?', { yes: false });   // no phrase rule takes it
    const picked = seen.filter((s) => s.op === 'listEvents' && s.model).map((s) => s.code);
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.every((c) => c === null)).toBe(true);
  });

  it('the "+": a setting the line was offered becomes a card with the set, and its yes changes it', async () => {
    const seen = await plus.drive(FORMS.native('assistant-memory', { mode: 'off' }), interpretToCommand, 'onthoud voortaan niets meer van dit gesprek');
    expect(seen.read?.card?.setting).toBe('assistant-memory');
    expect(seen.read.card.offered).toContain('assistant.assistant-memory');
    expect(seen.answered?.error ?? null).toBe(null);
    expect(seen.memoryMode()).toBe('off');
  });

  it('the "+": a setting card smuggled past the interpreter (no set) is refused on its yes', async () => {
    const seen = await plus.drive(FORMS.native('assistant-memory', { mode: 'off' }), handsEverythingOn({ stamp: false }), 'onthoud voortaan niets meer van dit gesprek');
    expect(seen.read?.card?.setting).toBe('assistant-memory');
    expect(seen.answered?.error).toBeTruthy();
    expect(seen.memoryMode()).not.toBe('off');
  });

  it('the check itself: a tap, a slash line and a phrase pass; a model call only with its op in the set; a never-op never', () => {
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'tap' } })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'slash' } })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList' })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model', offered: ['lists.addToList'] } })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model' } })?.code).toBe('no-offered-set');
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model', offered: ['lists.listLists'] } })?.code).toBe('not-offered');
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'tap', offered: [] } })?.code).toBe('not-offered');
    // a door op's own read passes only for the pairs that op declares; never a write, never a never-op, never a
    // mark copied onto another call or naming an op with no declared reads
    const line = { door: 'model', offered: ['assistant.weekOverview'] };
    const own = doorOpOwnCtx(line, 'assistant', 'weekOverview');
    for (const pair of DOOR_OP_OWN_READS['assistant.weekOverview']) {
      const [app, op] = pair.split('.');
      expect(modelCallRefusal({ app, op, ctx: own })).toBe(null);
      expect(modelCallRefusal({ app, op, ctx: line })?.code).toBe('not-offered');
    }
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: own })?.code).toBe('no-offered-set');
    expect(modelCallRefusal({ app: 'assistant', op: 'assistant-screen-approve', ctx: own })?.code).toBe('never-a-model-pick');
    expect(modelCallRefusal({ app: 'assistant', op: 'assistant-screen-approve', ctx: { ...own, offered: ['assistant.assistant-screen-approve'] } })?.code).toBe('never-a-model-pick');
    const [mark] = Object.getOwnPropertySymbols(own);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model', [mark]: 'lists.addToList' } })?.code).toBe('no-offered-set');
    expect(modelCallRefusal({ app: 'calendar', op: 'listEvents', ctx: doorOpOwnCtx(line, 'assistant', 'assistant-toolbox') })?.code).toBe('no-offered-set');
    expect(modelCallRefusal({ app: 'tasks', op: 'listOpen', ctx: doorOpOwnCtx(line, 'assistant', 'remindMe') })?.code).toBe('no-offered-set');
    expect(doorOpOwnCtx({ door: 'tap' }, 'assistant', 'weekOverview')).toEqual({ door: 'tap' });
    // a bare op id never stands in for an app's op
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model', offered: ['addToList'] } })?.code).toBe('not-offered');
    expect(modelCallRefusal({ app: 'assistant', op: 'assistant-screen-approve', ctx: { door: 'model', offered: ['assistant.assistant-screen-approve'] } })?.code).toBe('never-a-model-pick');
    expect(entryOf(box.catalogue, 'listOpenItems')).toBeTruthy();
  });
});
