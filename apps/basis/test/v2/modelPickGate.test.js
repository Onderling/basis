/**
 * THE GATE ON A MODEL'S PICK, through every door that takes one (modelPickFence.js `MODEL_PICK_DOORS`). Each door is
 * composed as its shell composes it, over the REAL waist (the booted agent's outer `callSkill`; the box's door-op waist
 * `withAssistantOps` over it), with a stand-in model whose answer goes through the provider's real parser, as reply-text
 * JSON (the loose parser's path) and as a native tool call, naming an op that was not offered for the line:
 *   - through the door as it is, nothing runs;
 *   - through the door with an interpreter that hands every call on (a future door that reads calls without the
 *     interpreter's courtesy drop), the WAIST refuses it: `not-offered` with the line's set, `no-offered-set` without.
 * A door added to the list without a case here fails the first test.
 */
import { describe, it, expect } from 'vitest';
import { InMemoryBridge } from '@onderling/chat-agent';
import { VaultMemory } from '@onderling/vault';
import { parseOpenAIChatResponse } from '@onderling/llm-client/providers/ollama';
import { interpretToCommand, buildToolDescriptors } from '../../src/v2/interpretCommand.js';
import { MODEL_PICK_DOORS, modelCalls, offeredOps, stampModelPick, modelCallRefusal, isModelCall } from '../../src/v2/modelPickFence.js';
import { createAssistantEngine } from '../../src/v2/assistantEngine.js';
import { createTelegramRunner } from '../../src/telegram/runner.js';
import { withAssistantOps } from '../../src/v2/assistantOps.js';
import { composeAssistantCatalogue } from '../../src/assistant/assistantCatalogue.js';
import { createPlusDoor, ownPlaceCatalogue, plusCardDoor } from '../../src/assistant/plusDoor.js';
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

/** The real outer waist, with a record of every call a model's door made there and what it answered (the door's own
 *  door-less reads, its retrieval, are not the model's). */
async function realWaist() {
  const agent = await createRealHouseholdAgent({ seedHousehold: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() });
  const seen = [];
  const waist = async (app, op, args, ctx) => {
    const r = await agent.callSkill(app, op, args, ctx);
    if (isModelCall(ctx)) seen.push({ app, op, code: r?.refusal?.layer === 'door-map' ? r.code : null });
    return r;
  };
  return { waist, seen };
}
const refusedAt = (seen, op) => seen.filter((s) => s.op === op).map((s) => s.code);

const box = composeAssistantCatalogue({ apps: ['household', 'lists'] });
const entryOf = (cat, key) => cat.opsById.get(key);
/** This op of the catalogue, when no model is offered it (no chat surface) and it asks for nothing. */
const notOfferable = (cat, app, id) => {
  const e = entryOf(cat, id);
  return e && e.appOrigin === app && !e.op?.surfaces?.chat && !(e.op?.params ?? []).some((p) => p.required) ? id : null;
};

// ── the doors ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A circle's bot, as web and the phone compose it: the engine, dispatching through the router to the waist. */
const circleBot = {
  // a household read no model is offered (no chat surface) and that takes nothing, so it would run as named
  target: () => notOfferable(box.catalogue, 'household', 'listReadMarks'),
  async drive(llm, interpret) {
    const { waist, seen } = await realWaist();
    const engine = createAssistantEngine({
      catalogue: box.catalogue, lang: 'nl', policy: { llmTool: 'local' }, llmProviders: { local: llm }, interpret, collectMs: 0,
      dispatch: async (input, ctx) => {
        const r = resolveDispatch({ kind: 'slash', opId: input.opId, args: input.args ?? {}, command: '(model)', body: '' }, box.catalogue);
        if (r?.kind !== 'ready') throw new Error(`the test's dispatch got ${r?.kind} for ${input.opId}`);
        return runDispatch(r, waist, doorOnly(ctx));
      },
      onNoMatch: () => {}, onUnhandled: () => 'none',
    });
    await engine.handle('@assistent wat staat er nog open?', { id: 'c1' });
    return seen;
  },
};

/** The box's chat door: the runner over the door-op waist over the agent's waist, as device-runner composes it. */
const boxChat = {
  target: () => 'assistant-forget',
  async drive(llm, interpret) {
    const { waist, seen } = await realWaist();
    const doorSeen = [];
    const doorCall = withAssistantOps({ callSkill: waist, threads: threadsOf(), t });
    const bridge = new InMemoryBridge({ id: 'telegram' });
    const runner = createTelegramRunner({
      bridge, catalogue: box.catalogue, manifestsByOrigin: box.manifestsByOrigin, t, allowedChatIds: '*',
      callSkill: async (app, op, args, ctx) => {
        const r = await doorCall(app, op, args, ctx);
        if (isModelCall(ctx)) doorSeen.push({ app, op, code: r?.refusal?.layer === 'door-map' ? r.code : null });
        return r;
      },
      llm, interpret,
    });
    await runner.start();
    await bridge.simulateIncoming({ chatId: '42', text: 'wat staat er nog open?', sender: { bridgeUid: '42', displayName: 'F' } });
    await runner.idle('42');
    return [...doorSeen, ...seen];
  },
};

/** The "+": its own engine, its reads through the shell's call as the person (`callAs`), its card's yes by its door. */
const plus = {
  // a read of the own place the line was NOT offered (the agenda line offers the agenda's tools only)
  target: (req) => {
    const offered = new Set((req?.tools ?? []).map((x) => x.id));
    return [...ownPlaceCatalogue({}).catalogue.opsById].find(([k, e]) => !offered.has(k) && ['list', 'get'].includes(e.op?.verb) && e.op?.surfaces?.chat)?.[0];
  },
  async drive(llm, interpret) {
    const { waist, seen } = await realWaist();
    const callAs = (_self, door) => (app, op, args) => (doorOnly(door) ? waist(app, op, args, doorOnly(door)) : waist(app, op, args));
    const d = createPlusDoor({
      llm, interpret, threads: threadsOf(), threadId: 'own:me', t, lang: 'nl', circles: async () => [],
      ownListsOf: async () => [{ name: 'boodschappen', kind: 'list', defaultChild: null, aliases: [] }],
      readAs: callAs, runInCircle: async () => ({ done: 'ok' }), ceilingOf: async () => 3,
    });
    const r = await d.read('kun je de tandarts voor me regelen?');
    // a card the line came to: its yes by the card's door, as the shells make it
    if (r?.card?.command) await callAs(null, plusCardDoor(r.card))(r.card.command.appOrigin, r.card.command.opId, r.card.command.args ?? {});
    return seen;
  },
};

const DOOR_CASES = { 'circle-bot': circleBot, 'box-chat': boxChat, plus };

describe('every door that takes a model\'s pick has a case here', () => {
  it('the declared list names no door without one', () => {
    const doors = [...new Set(MODEL_PICK_DOORS.map((d) => d.door).filter(Boolean))];
    expect(doors.sort()).toEqual(Object.keys(DOOR_CASES).sort());
  });
});

for (const [name, door] of Object.entries(DOOR_CASES)) {
  describe(`${name}: a call for an op not offered`, () => {
    for (const [form, model] of Object.entries(FORMS)) {
      it(`as ${form}: through the door as it is, nothing runs`, async () => {
        let target = null;
        const seen = await door.drive(model((req) => (target = door.target(req))), interpretToCommand);
        expect(target).toBeTruthy();
        expect(seen.filter((s) => s.op === target)).toEqual([]);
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

  it('the check itself: a tap, a slash line and a phrase pass; a model call only with its op in the set; a never-op never', () => {
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'tap' } })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'slash' } })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList' })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model', offered: ['lists.addToList'] } })).toBe(null);
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model' } })?.code).toBe('no-offered-set');
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'model', offered: ['lists.listLists'] } })?.code).toBe('not-offered');
    expect(modelCallRefusal({ app: 'lists', op: 'addToList', ctx: { door: 'tap', offered: [] } })?.code).toBe('not-offered');
    expect(modelCallRefusal({ app: 'assistant', op: 'assistant-screen-approve', ctx: { door: 'model', offered: ['assistant.assistant-screen-approve'] } })?.code).toBe('never-a-model-pick');
    expect(entryOf(box.catalogue, 'listOpenItems')).toBeTruthy();
  });
});
