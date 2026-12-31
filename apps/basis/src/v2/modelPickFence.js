// THE MODEL'S PICK IS FENCED AT DISPATCH: a model-made `{opId, args}` runs only when that op was among the tools
// offered for that line. The tool list alone is no fence: the provider also recovers calls from the reply's TEXT (JSON
// naming any tool, `parseLooseToolCalls` in @onderling/llm-client's ollama provider), and a native tool call can name
// any function too. So the interpreter records the ids it offered (`offered` on its result) and the turn engine
// (`circleDispatch.js`, which every door that takes a model's pick composes: the "+", a circle's bot on web and phone,
// the box's chat doors) refuses a pick outside them before anything runs, its read-before-act included.
//
// A few ops are never offered to a model at all, whatever surface a manifest gives them: the answer to a held request
// (`/bevestig`, a model must never answer its own card) and the acts that pair another screen (connecting a screen is
// never chosen by a model, 2026-12-27).

/** Ops a model is never offered and never runs, as `<appOrigin>.<opId>`. */
export const NEVER_MODEL_PICKS = Object.freeze([
  'assistant.assistant-screen-approve',   // the yes or no to what a screen asked (`/bevestig`)
  'assistant.assistant-screen',           // pairing another screen
  'assistant.assistant-screen-paste',
  'assistant.assistant-screen-confirm',
]);
const NEVER = new Set(NEVER_MODEL_PICKS);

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
 * Keep only the model's picks that were offered for this line. `cmd` is the interpreter's result (`{opId, args, more?,
 * partial?, offered?}`, `{reply}`, or null); `catalogue` the one handed to the interpreter. A pick runs only when its
 * id is in `cmd.offered`, the ids the interpreter offered for this line (never a never-op). An interpreter that names
 * no offered set is held to the catalogue: an op there that a model may be offered. With neither, nothing runs.
 *
 * @returns {{cmd: object|null, refused: string[]}}  `cmd` with the refused picks taken out (null when none is left
 *          and there is no reply), `refused` the ids taken out, in order
 */
export function fenceModelPicks(cmd, catalogue) {
  if (!cmd || typeof cmd !== 'object' || !cmd.opId) return { cmd: cmd ?? null, refused: [] };
  const offered = Array.isArray(cmd.offered) ? new Set(cmd.offered.map(String)) : null;
  const opsById = catalogue && catalogue.opsById;
  const entryOf = (key) => (opsById && typeof opsById.get === 'function' ? opsById.get(key) : null);
  const allowed = (id) => {
    const key = String(id ?? '');
    if (!key) return false;
    const entry = entryOf(key);
    // what the interpreter offered decides (it offered only what a model may be offered); a never-op never runs
    if (offered) return offered.has(key) && !(entry && isNever(entry));
    return Boolean(entry) && offerableToModel(entry);
  };
  const picks = [{ opId: cmd.opId, args: cmd.args }, ...(Array.isArray(cmd.more) ? cmd.more : [])].filter((p) => p && p.opId);
  const kept = picks.filter((p) => allowed(p.opId));
  const refused = picks.filter((p) => !allowed(p.opId)).map((p) => String(p.opId));
  if (!refused.length) return { cmd, refused };
  const { opId: _o, args: _a, more: _m, ...rest } = cmd;
  if (!kept.length) return { cmd: null, refused };
  const [first, ...others] = kept;
  return { cmd: { ...rest, opId: first.opId, args: first.args, ...(others.length ? { more: others } : {}) }, refused };
}
