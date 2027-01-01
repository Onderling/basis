// THE GATE ON A MODEL'S PICK (Frits 2027-01-01: "a gate that cannot be circumvented, also not by future repo
// code"). A model-made `{opId, args}` runs only when that op was among the tools offered for that line, and the check
// sits AT THE WAIST, where every door's call lands, not in each door:
//
//   1. ONE PLACE turns provider output into calls: `modelCalls` below is the only code outside the provider package
//      (`@onderling/llm-client`) that reads a result's tool calls, and only the interpreter (`interpretCommand.js`)
//      calls it. The interpreter stamps its result: `origin: 'model'` and `offered`, the ops offered for the line.
//   2. The turn engine (`circleDispatch.js`) hands every model pick on with the door `model` and that set in the
//      call's context (`modelCtx`); the shells pass both down (`doorOnly` in ownActions.js).
//   3. THE WAIST refuses a model-origin call whose op is not in that set, and one that carries no set at all (deny by
//      default): `modelCallRefusal`, asked by the outer `callSkill` (realAgent.js) and the door-op waist
//      (`withAssistantOps`, assistantOps.js). A human call (a tap, a slash line, a phrase rule) names no model door and
//      carries no set: it is not judged here.
//   4. `scripts/lint-model-pick-gate.mjs` keeps it so: no other code reads provider tool calls, every door that takes
//      model picks is in `MODEL_PICK_DOORS`, and both waists ask this check. `modelPickGate.test.js` smuggles a call
//      through every door in that list and sees the waist refuse it.
//
// Why the tool list alone is no fence: the provider also recovers calls from the reply's TEXT (JSON naming any tool,
// `parseLooseToolCalls` in the ollama provider), and a native tool call can name any function.
//
// The limit, said plainly: repo code can always be changed. The guard and the test make a removal fail CI and show
// in review; they do not make it impossible.
//
// A few ops are never offered to a model at all, whatever surface a manifest gives them, and never run from one: the
// answer to a held request (`/bevestig`, a model must never answer its own card) and the acts that pair another screen
// (connecting a screen is never chosen by a model, 2026-12-27).
import { refuse } from './refusal.js';

/** Ops a model is never offered and never runs, as `<appOrigin>.<opId>`. */
export const NEVER_MODEL_PICKS = Object.freeze([
  'assistant.assistant-screen-approve',   // the yes or no to what a screen asked (`/bevestig`)
  'assistant.assistant-screen',           // pairing another screen
  'assistant.assistant-screen-paste',
  'assistant.assistant-screen-confirm',
]);
const NEVER = new Set(NEVER_MODEL_PICKS);

/**
 * EVERY DOOR THAT TAKES A MODEL'S PICK, and the parts of the one composition they share. A file that composes a model
 * door (it imports one of `MODEL_DOOR_PARTS`) is in this list, or the guard is red; `modelPickGate.test.js` drives
 * each `door` named here. `role`: `door` (a place a person talks to a model), `composer` (wires a door; its turns go
 * through that door), `engine` (the shared composition, an adapter over it included), `eval` (a developer's
 * measurement over a stand-in dispatch; reaches no waist), `package-door` (a `ChatAgent` over its own handlers, which
 * no shell composes).
 */
export const MODEL_PICK_DOORS = Object.freeze([
  { file: 'apps/basis/src/assistant/plusDoor.js', role: 'door', door: 'plus' },                          // the "+", web and phone
  { file: 'apps/basis/web/v2/circleApp.js', role: 'door', door: 'circle-bot' },                          // a circle's bot, web (and the web "+")
  { file: 'apps/basis-mobile/src/screens/v2/CircleDetailScreen.js', role: 'door', door: 'circle-bot' },  // a circle's bot, phone
  { file: 'apps/basis-mobile/src/screens/v2/CircleLauncherScreen.js', role: 'composer', door: 'plus' },  // the phone's "+"
  { file: 'apps/basis/src/telegram/runner.js', role: 'door', door: 'box-chat' },                         // the box's chat doors
  { file: 'apps/basis/src/telegram/circleRunner.js', role: 'composer', door: 'box-chat' },               // the box in a circle's chat
  { file: 'apps/basis/bin/device-runner.mjs', role: 'composer', door: 'box-chat' },
  { file: 'apps/basis/src/v2/assistantEngine.js', role: 'engine' },
  { file: 'apps/basis/src/v2/circleDispatch.js', role: 'engine' },
  { file: 'apps/basis/src/v2/interpretCommand.js', role: 'engine' },
  { file: 'apps/basis/src/v2/circleTurn.js', role: 'engine' },                                           // an adapter over the engine
  { file: 'apps/basis/scripts/assistant-eval.mjs', role: 'eval' },
  { file: 'apps/basis/scripts/circle-bot-smoke.mjs', role: 'eval' },                                    // a live smoke of the turn adapter
  // a ChatAgent over an app's own handlers (no Basis waist): a package's door, reached by no shell; a shell that
  // imports one names it here first (the guard), and it then needs a door case
  { file: 'apps/pinboard/src/chat/llmChat.js', role: 'package-door' },
  { file: 'examples/manifest-host-demo/scenario.js', role: 'package-door' },
].map(Object.freeze));

/** What a file imports when it composes a model door: the interpreter, the engine, or a door built on them. */
export const MODEL_DOOR_PARTS = Object.freeze(['interpretToCommand', 'createAssistantEngine', 'createCircleDispatch', 'createCircleTurn', 'createPlusDoor', 'createTelegramRunner', 'composeCircleRunner', 'createLlmChat']);

/** The op of a catalogue entry (an entry is `{op, appOrigin}` or the op itself). */
function opOf(entry) { return entry && entry.op ? entry.op : entry; }

/** Is this catalogue entry one no model is ever offered? */
function isNever(entry) { return NEVER.has(`${entry?.appOrigin ?? ''}.${opOf(entry)?.id}`); }

/** May this catalogue entry be offered to a model: it declares a chat surface, and it is not one of the never-ops. */
export function offerableToModel(entry) {
  const op = opOf(entry);
  if (!op || !op.surfaces || !op.surfaces.chat) return false;
  return !isNever(entry);
}

/**
 * THE ONE READER of a provider's tool calls in the app: every call of a result (`toolCalls`, or the single
 * `toolCall`), as `{id, args, truncated?}`. It judges nothing; the interpreter decides what is a pick, and the waist
 * what may run. Only `interpretCommand.js` calls it (the guard).
 * @param {object|null} result   an `@onderling/llm-client` invoke result
 * @returns {Array<{id: string, args: object, truncated?: true}>}
 */
export function modelCalls(result) {
  const all = Array.isArray(result?.toolCalls) && result.toolCalls.length ? result.toolCalls : (result?.toolCall ? [result.toolCall] : []);
  return all.filter((c) => c && c.id).map((c) => ({
    id: String(c.id),
    args: c.args && typeof c.args === 'object' ? c.args : {},
    ...(c.truncated ? { truncated: true } : {}),
  }));
}

/**
 * The ops offered for a line, as the waist reads them: `<appOrigin>.<opId>` per tool handed to the model. The waist
 * compares that pair and nothing else, so an entry without an app is offered as `.<opId>` and matches only a call that
 * names no app either (a bare op id never stands in for an app's op).
 * @param {Array<{id: string}>} tools   the tools handed to the model (their ids are the catalogue's keys)
 * @param {{opsById?: Map<string, object>}} catalogue
 * @returns {readonly string[]}
 */
export function offeredOps(tools, catalogue) {
  const opsById = catalogue && catalogue.opsById;
  const out = [];
  for (const tool of Array.isArray(tools) ? tools : []) {
    const entry = opsById && typeof opsById.get === 'function' ? opsById.get(tool.id) : null;
    const op = opOf(entry);
    if (!op || !op.id) continue;
    out.push(`${entry?.appOrigin ?? ''}.${op.id}`);
  }
  return Object.freeze([...new Set(out)]);
}

/**
 * Stamp an interpreter's result as a model's: `origin` and `offered`, unlisted (a door that copies the pick does not
 * carry them on by accident, and a test comparing the pick sees the same object as before).
 * @template T
 * @param {T} cmd @param {readonly string[]} offered
 * @returns {T}
 */
export function stampModelPick(cmd, offered) {
  if (!cmd || typeof cmd !== 'object') return cmd;
  return Object.defineProperties(cmd, {
    origin: { value: 'model' },
    offered: { value: Object.freeze([...(Array.isArray(offered) ? offered : [])]) },
  });
}

/**
 * The context a model's pick is dispatched with: the door `model`, and the set the line was offered when the pick
 * carries one. A pick that carries none goes on without a set, and the waist refuses it (deny by default).
 * @param {object} [ctx] @param {object} [cmd]   the interpreter's result the pick came from
 */
export function modelCtx(ctx, cmd) {
  const base = ctx && typeof ctx === 'object' ? ctx : {};
  const { offered: _ignored, ...rest } = base;
  return { ...rest, door: 'model', ...(Array.isArray(cmd?.offered) ? { offered: cmd.offered } : {}) };
}

/**
 * THE READS A DOOR OP MAKES FOR ITS OWN ANSWER, per door op (`<app>.<op>`), as the exact `<app>.<op>` pairs. A door op
 * the model picked was judged at the door-op waist against the line's set; these reads are its own code, not picks. A
 * pair that is not here is judged as any model call is, and a door op that writes through a nested call is not here
 * at all (its nested calls go through the gate as they are).
 */
export const DOOR_OP_OWN_READS = Object.freeze({
  'assistant.weekOverview': Object.freeze(['calendar.listEvents', 'lists.listLists', 'lists.listEntries', 'tasks.listOpen']),   // the week, and one day of it
  'assistant.remindMe': Object.freeze(['calendar.listEvents', 'lists.listLists', 'lists.listEntries']),                       // what to set a reminder on
});

// A door op's own reads (`doorOpOwnCtx`): marked with the door op they are made for. The mark names a door op, never
// the pairs: the waist reads the pairs from `DOOR_OP_OWN_READS`, so a mark copied onto another call (a spread, a
// reflection) lets through at most those reads, and a mark naming anything else lets through nothing.
const DOOR_OP_OWN = Symbol('a door op\'s own read');

/**
 * The context for a read a door op makes ITSELF (the week overview reading the agenda). The door stays `model` (the
 * person's own record reads it as before) and the call carries the door op it is made for; the waist lets it through
 * only for a pair in `DOOR_OP_OWN_READS` for that op. A call that is no model's passes unchanged. Only `assistantOps.js`
 * makes one (the guard).
 * @param {object} [ctx] @param {string} app @param {string} op   the door op the read is made for
 */
export function doorOpOwnCtx(ctx, app, op) {
  if (!isModelCall(ctx)) return ctx;
  const { offered: _set, ...rest } = ctx;
  return { ...rest, [DOOR_OP_OWN]: `${app ?? ''}.${op ?? ''}` };
}

/** Does this call come from a model: it names the model door, or it carries an offered set. */
export const isModelCall = (ctx) => Boolean(ctx && typeof ctx === 'object' && (ctx.door === 'model' || ctx.offered !== undefined));

/**
 * THE WAIST'S CHECK. `null` for a call that may go on; a refusal (`door-map`: the op is not on this door for a model)
 * for a model-origin call whose op was not offered for its line, for one that carries no offered set, and for a
 * never-op whatever the set or a door op's mark says. A door op's own read passes only for its declared pairs.
 * @param {{app: string, op: string, ctx?: object}} a
 * @returns {{layer: string, code: string}|null}
 */
export function modelCallRefusal({ app, op, ctx } = {}) {
  if (!isModelCall(ctx)) return null;
  const pair = `${app ?? ''}.${op ?? ''}`;
  if (NEVER.has(pair)) return refuse('door-map', 'never-a-model-pick');
  // a door op's own read: only a pair that op is declared to read (the op itself was judged at the door-op waist)
  const own = ctx[DOOR_OP_OWN];
  if (typeof own === 'string' && Object.prototype.hasOwnProperty.call(DOOR_OP_OWN_READS, own) && DOOR_OP_OWN_READS[own].includes(pair)) return null;
  const offered = ctx.offered;
  if (!Array.isArray(offered)) return refuse('door-map', 'no-offered-set');
  return offered.includes(pair) ? null : refuse('door-map', 'not-offered');
}

/** The words key a door says for a refusal of this check. */
export const MODEL_PICK_REFUSED_KEY = 'circle.gate.notOffered';
