/**
 * The Telegram runner — basis's third shell, over a MessagingBridge.
 *
 * A shell does composition and paint: a turn that arrives on the bridge goes through the SAME
 * compilers the web and mobile shells use — `parseInput` → `resolveDispatch` → `runDispatch` →
 * `renderReply` — and the rendered reply is painted as bridge messages (text + inline buttons).
 * A button tap comes back as its `callbackData` (`opId:itemId`) and is dispatched like a typed
 * `/command item`. A command missing a required field asks for it and completes on the next line;
 * a command that must be confirmed offers two buttons. There is no command table here and no verb.
 *
 * Pairing: a chat must be on the allow-list; any other chat is told its id and refused. Free text
 * takes the SAME assistant as a typed circle line (`createAssistantEngine`): the deterministic gate
 * first (an "add X" / "done X" verb routes without any model), retrieval over the node's items, the
 * last turns of this chat re-sent as memory, then the interpreter when an LLM route is wired; with
 * no route, the help hint — never silence.
 *
 * Pure over its deps: any `MessagingBridge` (`@onderling/chat-agent`'s Telegram bridge in
 * production, the in-memory one in tests), any `callSkill`.
 */
import { parseInput }      from '../parser.js';
import { commandForBareOffer } from '../v2/doorOffers.js';
import { resolveDispatch } from '../router.js';
import { runDispatch }     from '../dispatch.js';
import { doorDisclosure } from '../v2/turnLog.js';
import { confirmPreview } from '../v2/confirmGate.js';
import { renderReply }     from '../renderer.js';
import { thingCardGroups } from '../v2/thingCards.js';
import { beginFollowUp, beginFormFollowUp, completeFollowUp, completeMultiFieldFollowUp } from '@onderling/kring-host/followUp';
import { createAssistantEngine } from '../v2/assistantEngine.js';
import { circleAssistantReply } from '../assistant/circleWords.js';
import { householdListType, coerceListArgs } from '../v2/circleGate.js';
import { replyFact, replyLines, isReadFamily } from '../v2/replyLine.js';
import { saidOfFact } from '../v2/circleReply.js';
import { createLastReads } from '../v2/lastRead.js';
import { telegramPlain } from './telegramPlain.js';
import { scrubSecrets } from '@onderling/logger';
import { modelDownClass } from '../v2/modelWatch.js';
import { redactPairingSecrets } from '../v2/connectionPairing.js';
import { DEFAULT_CIRCLE_ORIGINS } from '../v2/circleSources.js';
import { DOOR_MANIFESTS } from '../v2/manifestSources.js';
import { doorOnly } from '../ownActions.js';

/** The door a call hands down from this door's engine: a model's door and its offered set only (this door names no
 *  other door to the waist, as before). */
const modelDoorOf = (ctx) => (ctx?.door === 'model' ? doorOnly(ctx) : undefined);

/** The line a person gets when the model did not answer, by cause class. */
const MODEL_DOWN_LINE = { refused: 'circle.bot.model_refused', slow: 'circle.bot.model_slow', unreachable: 'circle.bot.model_down' };

// What an error may say in a chat, a note or the console: its message without credentials (a fetch error's message is
// the request URL, and a bot's URL carries its token).
const errorText = (err) => scrubSecrets(err?.message ?? err);

const CONFIRM_YES = '__confirm:yes';
const CONFIRM_NO  = '__confirm:no';
/** A door without buttons (the bot's inbox, a circle) answers a confirm in words. */
const YES_WORDS = new Set(['ja', 'j', 'yes', 'y', 'ok', 'oké', 'oke', 'doe maar', 'ja, doe maar']);
const NO_WORDS = new Set(['nee', 'n', 'no', 'laat maar', 'nee, laat maar']);

/**
 * @param {object} a
 * @param {object} a.bridge              a MessagingBridge (start/stop/onMessage/sendReply)
 * @param {(app:string, op:string, args:object) => Promise<any>} a.callSkill
 * @param {object} a.catalogue           the merged catalogue (`mergeManifests`)
 * @param {Object<string, object>} [a.manifestsByOrigin]  appOrigin → manifest (list buttons need it)
 * @param {Array<string>|'*'} [a.allowedChatIds]  the paired chats; `'*'` (or an empty list) admits EVERY chat — the
 *   open-door mode for a first try; a list pairs exactly those chats and tells any other chat its id
 * @param {(key:string, params?:object) => string} a.t
 * @param {(chatId:string) => string} [a.threadFor]  the thread id a chat maps to (default: the chat id)
 * @param {(who:{channel:string, uid:string, displayName:string|null}) => Promise<string|null>} [a.admit]  the host's
 *   door: admits the person behind a message and returns their caller id. Every call the turn makes then carries it
 *   (`callSkill(app, op, args, {caller})`) and the host's gate checks it. A door without it calls as the host.
 * @param {{evaluate:Function}|null} [a.gate]        (tests) an engine override — see `engine` below
 * @param {Function|null} [a.interpret]              the NL→op interpreter (`interpretToCommand`) — only with an LLM route
 * @param {object|null} [a.llm]                      the LlmClient the interpreter runs on (the confidential route); null → basic mode
 * @param {{kind?: string, host?: string|null}|null} [a.llmRoute]  the route `llm` answers by (`buildAssistantLlm`'s `route`). Where
 *                                                   somebody outside can read it (`routeAsksFirst`; absent counts as such),
 *                                                   the circle's items and other people's words stay on this device
 * @param {Function} [a.loadItems]                   the items retrieval may draw on (`loadAssistantItems`)
 * @param {object} [a.engine]                        (tests) a pre-built assistant engine
 * @param {number} [a.collectMs]                     the engine's collect window (default `assistant.collectMs`)
 * @param {string} [a.botName]
 * @param {(a: {threadId: string, role: string|null, ops: Set<string>}) => Promise<string[]>|string[]} [a.welcomeFor]  the lines a new person's welcome adds: what this door does for them
 * @param {(entry: object) => void} [a.walkLog]  a sink for one record per turn — what came in, which path
 *   the turn took (slash · tap · form · confirm · gate rule · llm · hint), what was dispatched, what went
 *   back, how long it took — so a walk can be read afterwards instead of retold. Chat ids are shortened.
 */
export function createTelegramRunner({ bridge, callSkill, catalogue: catalogueIn, manifestsByOrigin: manifestsIn = {}, allowedChatIds = [], t, threadFor = (chatId) => `tg:${chatId}`, gate = null, interpret = null, llm = null, llmRoute = null, botName = 'assistant', walkLog = null, loadItems = null, engine: engineIn = null, lang = 'nl', collectMs, admit = null, threads = null, turnLogMode, promptLines = null, roleFor = null, scopeToRole = null, gateRules = null, hintsFor = null, expand = null, welcomeFor = null, basicHelpFor = null, helpLines = null } = {}) {
  if (!bridge || typeof bridge.onMessage !== 'function' || typeof bridge.sendReply !== 'function') throw new TypeError('createTelegramRunner: a MessagingBridge is required');
  if (typeof callSkill !== 'function') throw new TypeError('createTelegramRunner: callSkill is required');
  if (!catalogueIn) throw new TypeError('createTelegramRunner: a catalogue is required');
  // Static, or a getter: a door whose admin switches apps recomposes its catalogue, and every surface reads the new one.
  const catalogueOf = () => (typeof catalogueIn === 'function' ? catalogueIn() : catalogueIn);
  const manifestsOf = () => (typeof manifestsIn === 'function' ? manifestsIn() : manifestsIn);
  if (typeof t !== 'function') throw new TypeError('createTelegramRunner: t is required');

  const open = allowedChatIds === '*' || !Array.isArray(allowedChatIds) || allowedChatIds.length === 0;
  const allowed = new Set(open ? [] : allowedChatIds.map(String));
  /** threadId → a pending follow-up (single/multi field) or a pending confirmation — on the thread's row when the
   *  door keeps its threads (it survives a restart), else for this process. */
  const pending = threads
    ? { get: (id) => threads.pendingOf(id), set: (id, v) => threads.setPending(id, v), delete: (id) => threads.setPending(id, null) }
    : new Map();

  /** The turn under way (one per chat at a time) — the walk log's record in the making. */
  const turns = new Map();
  /** What each thread just read, handed to the model for the one turn after it (never for a thread that keeps no memory). */
  const lastReads = createLastReads({ keeps: (id) => threads?.modeOf?.(id) !== 'off' });
  /** The translator for this chat's person: their fixed `/taal` language, else the bot's own. */
  const tc = (chatId) => {
    const lang = threads?.langOf?.(turns.get(chatId)?.thread ?? threadFor(chatId)) ?? null;
    return lang ? (k, p) => t(k, p, lang) : t;
  };
  const note = (chatId, patch) => { const t0 = turns.get(chatId); if (t0) Object.assign(t0, patch); };
  // The quick replies the bot's LAST message to a chat offered (a button whose tap is a slash line): the next line the
  // person TYPES that is exactly one of their labels is that tap — a person who types "Zoals altijd" under the button
  // that says it means the button (a household's chat, 2026-10-08: the line went to the model instead). One line only.
  const quickOffer = new Map();
  const labelKey = (s) => String(s ?? '').toLowerCase().replace(/[\p{P}\p{S}]/gu, '').replace(/\s+/g, ' ').trim();
  const spendQuickOffer = (chatId, text) => {
    const offer = quickOffer.get(chatId);
    quickOffer.delete(chatId);
    if (!offer || String(text).startsWith('/')) return null;
    const said = labelKey(text);
    return said ? (offer.find((b) => labelKey(b.label) === said)?.id ?? null) : null;
  };
  // `fact`: the one reply fact the line words (`saidOfFact`), handed to the bridge beside the words: a circle's door
  // signs it with the line, so a member's tile words it as the answering device's does; Telegram ignores it
  const speak = (chatId, said, buttons, fact = null) => {
    // Telegram shows plain text: the model's markdown leaves here without its marks ("**Taken**" arrived with the stars).
    // And no credential leaves here: whatever path an error's message took into a reply, its URL's token stays behind.
    const text = scrubSecrets(telegramPlain(said));
    const slashButtons = (buttons ?? []).filter((b) => typeof b?.id === 'string' && b.id.startsWith('/') && b.label);
    if (slashButtons.length) quickOffer.set(chatId, slashButtons); else quickOffer.delete(chatId);
    const t0 = turns.get(chatId); if (t0) (t0.replies ??= []).push({ text, ...(buttons?.length ? { buttons: buttons.map((b) => b.id) } : {}) });
    const saidFact = saidOfFact(fact);
    return bridge.sendReply({ chatId, text, ...(buttons?.length ? { buttons } : {}), ...(saidFact ? { said: saidFact } : {}) });
  };
  // A turn's op lines that fold (three adds to one list, two ticks) wait for the turn to end, and are said as one line;
  // anything else the turn says goes after them, so the order stays the turn's.
  const say = async (chatId, text, buttons, fact = null) => { await sayLines(chatId); return speak(chatId, text, buttons, fact); };
  async function sayLines(chatId) {
    const t0 = turns.get(chatId);
    if (!t0?.lines?.length) return;
    const facts = t0.lines.splice(0);
    const lines = replyLines(facts, { t: tc(chatId) });
    // one fact, one line: the line is that fact (folded lines are several facts, and say none of them alone)
    for (const line of lines) await speak(chatId, line, undefined, facts.length === 1 && lines.length === 1 ? facts[0] : null);
  }

  /** Paint a RenderedReply as bridge messages. */
  /**
   * The ops this chat's person may be OFFERED: their role's map (the same scoping their tools get), or null — no map,
   * everything the catalogue holds. A button for an op off the map would be refused on tap; it is never shown.
   */
  function offeredOps(chatId) {
    if (typeof roleFor !== 'function' || typeof scopeToRole !== 'function') return null;
    const rec = turns.get(chatId);
    const scoped = scopeToRole(catalogueOf(), roleFor(rec?.caller ?? rec?.thread ?? threadFor(chatId)));
    const ops = new Set();
    for (const [key, entry] of scoped?.opsById ?? []) ops.add(entry?.op?.id ?? key);
    return ops;
  }

  async function paint(chatId, rendered, { readAgain = false } = {}) {
    if (!rendered) return;
    const offered = offeredOps(chatId);
    const onMap = (b) => !offered || offered.has(String(b?.callbackData ?? '').split(':')[0]);
    if (rendered.kind === 'list') {
      const items = Array.isArray(rendered.items) ? rendered.items : [];
      // the list read, for the model's next turn ("en nu?" is about it)
      lastReads.saw(turns.get(chatId)?.thread ?? threadFor(chatId), { title: rendered.title ?? null, lines: items.map((it) => it?.label) });
      // A read of a named list says which list, always — one list or five in a turn.
      const head = rendered.title ? [`${rendered.title}:`] : [];
      // "Ververs": the same read again, as a new message — a list message goes stale the moment someone ticks a line
      // elsewhere (asked for by a household member). A quick reply: the read's own slash line, decided by the gate like
      // a typed one. Telegram carries a button's data in 64 bytes; a list whose name does not fit simply has none.
      // Only a lists read is read again by it (`readAgain`): another app's titled list (a toolbox's things) is no list of
      // the household's, and its title would read the household's list of that name.
      const refreshLine = readAgain && rendered.title && (!offered || offered.has('listEntries')) ? `/list-entries ${rendered.title}` : null;
      const refresh = refreshLine && new TextEncoder().encode(refreshLine).length <= 64
        ? [{ id: refreshLine, label: tc(chatId)('circle.telegram.refresh') }] : [];
      if (!items.length) { await say(chatId, [...head, rendered.text ?? tc(chatId)('circle.telegram.empty_list')].join('\n'), refresh.length ? refresh : undefined); return; }
      // things with a picture (the box fetched it; `thumb`), at a door that shows a group of pictures: per shop the
      // pictures side by side and ONE message with the numbered lines and the buttons, as `thingCardGroups` decides
      // (shared); this door only sends. A door without pictures gets the words below.
      const canAlbum = typeof bridge.sendAlbum === 'function' && (typeof bridge.canSendPhoto !== 'function' || bridge.canSendPhoto(chatId));
      if (canAlbum && items.some((it) => it.thumb)) {
        if (head.length) await say(chatId, head.join('\n'));
        for (const group of thingCardGroups(rendered, { t: tc(chatId), offered: onMap })) {
          // pictures Telegram will not take (too large, a bad picture, a hiccup): the message still comes, with every line
          if (group.pictures.length) {
            try { await sayLines(chatId); await bridge.sendAlbum({ chatId, pictures: group.pictures.map((p) => ({ photo: Buffer.from(p.thumb.data, 'base64'), caption: p.caption })) }); }
            catch (err) { note(chatId, { albumFailed: String(err?.message ?? err).slice(0, 80) }); }
          }
          await say(chatId, group.text, group.buttons.length ? group.buttons : undefined);
        }
        return;
      }
      // a list the op groups (`rendered.groups`, a toolbox's things per shop): a head line where the group changes; the
      // numbers run on across the heads (they are what a tap or a typed '2' picks)
      const lines = [...head];
      items.forEach((it, i) => {
        if (rendered.groups && it.group && it.group !== items[i - 1]?.group) lines.push(`${it.group}:`);
        lines.push(`${i + 1}. ${it.label}`);
      });
      const buttons = [];
      // A button names the ITEM, not its row number ("Done: melk", not "Done 1") — read from a phone, the
      // number was a puzzle (walk 2). Long labels are cut; the row number stays as a tiebreaker.
      items.forEach((it, i) => {
        const name = String(it.label ?? '').trim();
        const short = name.length > 18 ? `${name.slice(0, 17)}…` : name;
        for (const b of (it.buttons ?? []).filter(onMap)) buttons.push({ id: b.callbackData, label: items.length > 1 ? `${b.label}: ${short || i + 1}` : b.label });
      });
      await say(chatId, lines.join('\n'), [...buttons, ...refresh]);
      return;
    }
    const text = rendered.text ?? (rendered.error ? errorText(rendered.error) : '');
    // a reply's quick replies (a settings menu) are buttons; a tap sends the button's slash line, which the person's
    // own gate decides like a typed one
    const quick = (rendered.quickReplies ?? []).map((q) => ({ id: q.slash, label: q.label }));
    if (text) await say(chatId, text, quick.length ? quick : undefined, rendered.fact ?? null);
  }

  /** Run a ready route and paint its reply. */
  /** The call for this chat's turn: it carries the person, so the host's gate decides what they reach. */
  // `door`: the door a model's pick came through, with the ops its line was offered (`doorOnly`): the waist refuses a
  // model's call outside them (modelPickFence.js). A tap, a typed command or a form's answer hands none.
  function callFor(chatId, door = undefined) {
    const rec = turns.get(chatId);
    const caller = rec?.caller ?? null;
    const threadId = rec?.thread ?? null;
    // the person's own language (`/taal`) rides along too, so an app's own reply is worded in it, not only the bot's lines
    const lang = threadId ? (threads?.langOf?.(threadId) ?? null) : null;
    return caller || threadId || door
      // the chat the line came from rides along: an answer that counts only in the person's private chat reads it
      ? (app, op, args) => callSkill(app, op, args, { ...(caller ? { caller } : {}), ...(threadId ? { threadId } : {}), chatId, ...(lang ? { lang } : {}), ...(door ?? {}) })
      : callSkill;
  }

  /** A read the model asked for, run through the same gated call as any op but not shown (the turn acts on it). */
  async function peekOp(chatId, threadId, cmd, door = undefined) {
    const r = resolveDispatch(splitTypedMatch(opToParse(cmd, threadId)), catalogueOf());
    if (r?.kind !== 'ready') return null;
    note(chatId, { peeked: r.opId });
    return runDispatch(coerceEnums(r), callFor(chatId, door));
  }

  async function run(chatId, ready, { tryRule = false, door = undefined } = {}) {
    let reply;
    note(chatId, { opId: ready.opId, args: ready.args ?? {}, appOrigin: ready.appOrigin });
    // The person this turn is for: every call carries them, so the host's gate decides what they reach.
    try { reply = await runDispatch(ready, callFor(chatId, door)); }
    catch (err) { note(chatId, { error: errorText(err) }); await say(chatId, tc(chatId)('circle.telegram.error', { message: errorText(err) })); return; }
    // a greeting answered in the turn that already said the welcome (a first contact's "hoi"): said once, not twice
    if (reply?.payload?.greeting === true && turns.get(chatId)?.welcomed) { note(chatId, { welcomedOnce: true }); return; }
    // a rule that may fall back to the model, whose words named nothing: not said — the line goes to the model
    if (tryRule && (reply?.error?.reason === 'not-found' || (reply?.ok === false && reply?.code === 'not-found'))) { note(chatId, { fellBack: ready.opId }); return { notFound: true }; }
    const rendered = renderReply(reply, { t: tc(chatId), appOrigin: ready.appOrigin, opId: ready.opId, manifestsByOrigin: manifestsOf() });
    // An op of the families a person reads one line for (`replyLine`): that line, the same for the gate's pick and the
    // model's. A line that folds waits for the rest of its turn.
    // The people reads ("wie doet de lamp") are worded the same way: their line in place of the list they would paint.
    const fact = !reply?.error && (rendered.kind === 'text' || isReadFamily(ready.opId)) ? replyFact(reply?.payload, { opId: ready.opId, args: ready.args }) : null;
    if (fact?.fold && turns.has(chatId)) { (turns.get(chatId).lines ??= []).push(fact); return; }
    const line = fact ? replyLines([fact], { t: tc(chatId) })[0] : null;
    await paint(chatId, line ? { ...rendered, kind: 'text', text: line, fact } : rendered, { readAgain: ready.opId === 'listEntries' });
  }

  /** `/help` (and the `help` op): the commands this bot answers to, with their hints — from the catalogue as scoped to
   *  this person's role (a member is not shown the admin's commands). */
  function helpText(chatId, threadId) {
    const who = turns.get(chatId)?.caller ?? threadId;
    const scoped = typeof roleFor === 'function' && typeof scopeToRole === 'function' ? scopeToRole(catalogueOf(), roleFor(who)) : catalogueOf();
    // a door that words its own help (a household bot: the person's language, grouped, the admin's last); else the hints
    const lines = typeof helpLines === 'function'
      ? helpLines({ commandMenu: scoped?.commandMenu ?? [], opsById: catalogueOf().opsById, t: tc(chatId) })
      : (scoped?.commandMenu ?? []).map((e) => {
        const op = catalogueOf().opsById?.get?.(e.opId)?.op;
        const hint = op?.surfaces?.chat?.hint ?? op?.description ?? '';
        return hint ? `${e.command} — ${hint}` : e.command;
      });
    // How to turn memory off, always; and, when turns are logged, that they are.
    const disclosure = doorDisclosure(turnLogMode, tc(chatId));
    return [...lines, '', tc(chatId)('circle.bot.help_memory'), ...(disclosure ? [disclosure] : [])].join('\n');
  }

  /**
   * A typed body like `/add boodschappen olie`: when the op's first required param is an enum and the
   * body's first word names one of its values (in any language the gate knows), split it — the enum
   * takes the word, the next string param takes the rest. Otherwise the body stays whole.
   */
  function splitTypedMatch(parse) {
    const m = parse?.args?._match;
    if (typeof m !== 'string' || !m.includes(' ')) return parse;
    const op = catalogueOf().opsById?.get?.(parse.opId)?.op;
    const params = Array.isArray(op?.params) ? op.params : [];
    const enumP = params.find((p) => p?.required && p.kind === 'enum' && Array.isArray(p.of));
    const textP = params.find((p) => p !== enumP && p?.required && p.kind === 'string');
    if (!enumP || !textP) return parse;
    const [first, ...rest] = m.trim().split(/\s+/);
    const value = enumP.of.includes(first) ? first : (householdListType(first) && enumP.of.includes(householdListType(first)) ? householdListType(first) : null);
    if (!value) return parse;
    const { _match, ...others } = parse.args;
    return { ...parse, args: { ...others, [enumP.name]: value, [textP.name]: rest.join(' ') } };
  }

  /** An enum arg named the way people say it ("boodschappen") → the declared value ("shopping"). */
  const coerceEnums = (ready) => coerceListArgs(ready, catalogueOf());

  /**
   * A button tap arrives as its callbackData `opId:itemId` — dispatch it like `/command item`. Only an op OFFERED as a
   * button (`surfaces.ui.control === 'button'`, what the reply buttons are built from) can be tapped: the text of a tap
   * is typeable, and an op with no surface — the owner's recovery phrase, device enrolment — is on the manifest for the
   * host to call, never for a chat. Anything else falls through to the normal paths, which offer only what they offer.
   */
  function tapToParse(text, threadId) {
    const m = /^([A-Za-z][\w-]*):(.*)$/.exec(text);
    if (!m) return null;
    const op = catalogueOf().opsById?.get?.(m[1]);
    if (!op) return null;
    if ((op.op ?? op)?.surfaces?.ui?.control !== 'button') return null;
    return { kind: 'slash', opId: m[1], args: m[2] ? { _match: m[2] } : {}, threadId };
  }

  /** Route a compiled `{opId, args}` (a gate rule or the interpreter's pick) — like a button tap. */
  function opToParse({ opId, args, appOrigin }, threadId) {
    return { kind: 'slash', opId, args: args ?? {}, threadId, ...(appOrigin ? { appOrigin } : {}) };
  }

  async function route(chatId, threadId, text, { tryRule = false, door = undefined } = {}) {
    if (typeof text === 'string' && /^\/(help|hulp)$/i.test(text.trim())) { note(chatId, { via: 'slash', route: 'help' }); return say(chatId, helpText(chatId, threadId)); }
    let parse = typeof text === 'string'
      ? (tapToParse(text, threadId) ?? parseInput(text, catalogueOf(), { threadId }))
      : opToParse(text, threadId);
    if (typeof text === 'string') note(chatId, { via: tapToParse(text, threadId) ? 'tap' : 'slash' });
    if (parse?.kind === 'slash') parse = splitTypedMatch(parse);
    if (parse?.kind === 'slash' && parse.opId === 'help') { note(chatId, { route: 'help' }); return say(chatId, helpText(chatId, threadId)); }
    const r = resolveDispatch(parse, catalogueOf());
    note(chatId, { route: r?.kind });
    switch (r?.kind) {
      case 'ready':
        return run(chatId, coerceEnums(r), { tryRule, door });
      case 'needsForm': {
        const single = beginFollowUp({ dispatch: r, t });
        const p = single ?? beginFormFollowUp({ dispatch: r, t });
        if (!p) return say(chatId, tc(chatId)('circle.telegram.unknown'));
        if (p.kind === 'multi') p.values = {};
        // a form asked for a model's pick is answered with the same door: the waist still judges what the model named
        pending.set(threadId, { kind: 'form', p, ...(door ? { door } : {}) });
        const fields = p.kind === 'single' ? p.missingParam : p.fields.map((f) => f.name).join(', ');
        // An enum field asks with BUTTONS: the declared values, named the way people say them.
        const op = catalogueOf().opsById?.get?.(r.opId)?.op;
        const askName = p.kind === 'single' ? p.missingParam : p.fields[0].name;
        const enumP = (op?.params ?? []).find((q) => q?.name === askName && q.kind === 'enum' && Array.isArray(q.of));
        const buttons = enumP ? enumP.of.map((v) => ({ id: v, label: valueLabel(chatId, v) })) : undefined;
        return say(chatId, `${tc(chatId)('circle.telegram.needs_form', { fields })}\n${p.kind === 'single' ? p.promptText : p.fields[0].label}`, buttons);
      }
      case 'needsConfirm': {
        pending.set(threadId, { kind: 'confirm', ready: { ...r, kind: 'ready' }, ...(door ? { door } : {}) });
        // a confirm that declares a preview asks with what is there (asked as this person, through the same gate)
        const previewed = await confirmPreview({ route: r, catalogue: catalogueOf(), call: callFor(chatId, door) });
        // the preview refused (the act would be too): say why, and ask nothing
        if (previewed?.refused) { pending.delete(threadId); return say(chatId, previewed.refused); }
        const confirmMessage = previewed?.message ?? (r.messageKey ? tc(chatId)(r.messageKey, r.args ?? {}) : (r.message ?? ''));
        // a door without buttons asks for the word
        if (buttonless.has(String(chatId))) return say(chatId, tc(chatId)('circle.telegram.confirm_in_words', { message: confirmMessage }));
        return say(chatId, tc(chatId)('circle.telegram.confirm', { message: previewed?.message ?? (r.messageKey ? tc(chatId)(r.messageKey, r.args ?? {}) : (r.message ?? '')) }), [
          { id: CONFIRM_YES, label: tc(chatId)('circle.telegram.confirm_yes') },
          { id: CONFIRM_NO,  label: tc(chatId)('circle.telegram.confirm_no') },
        ]);
      }
      case 'ambiguous':
        return say(chatId, tc(chatId)('circle.telegram.unknown'), (r.choices ?? []).map((c) => ({ id: typeof c === 'string' ? c : c.command, label: typeof c === 'string' ? c : c.command })));
      case 'error':
        return say(chatId, tc(chatId)('circle.telegram.error', { message: r.message ?? r.code ?? '' }));
      default:
        return say(chatId, tc(chatId)('circle.telegram.unknown'));
    }
  }

  // Free text: the same assistant the circle composer uses — gate, retrieval, memory, interpreter — with
  // its dispatch pointed at this shell's router. A private Telegram chat IS addressed; the engine tags it.
  // Every line of a chat goes through the engine's lane, one turn at a time: a line this shell handles itself (an
  // answer to its ask, a confirmation, a command, a button tap) is CLAIMED, so it waits its turn instead of racing
  // the turn before it; quick free-text lines are gathered into one turn by the engine's collect window.
  const engine = engineIn ?? createAssistantEngine({
    catalogue: catalogueOf, lang, llm, interpret, loadItems, botName,
    // the apps this door's model is offered: a circle's default apps and the door's own (the assistant's: a reminder of
    // your own, the week's overview, the people reads; the toolbox), as the "+" names its own. With none named the
    // dispatcher kept only a circle's default apps, so the door's own ops were never offered, and a model that named
    // one anyway ran it, until a pick had to be offered (modelPickFence.js).
    policy: { llmTool: llm && typeof interpret === 'function' ? 'local' : 'off', apps: [...DEFAULT_CIRCLE_ORIGINS, ...DOOR_MANIFESTS.map((m) => m.app)] },
    // On a route somebody outside can read, the circle's items and other people's words stay here (the engine's rule,
    // the one web and the phone follow); this door searches by words only (it hands the engine no embedder).
    route: () => llmRoute,
    embedRoute: () => null,
    ...(threads ? { memory: threads.memory, threadLang: (id) => threads.langOf(id) } : {}),
    ...(promptLines ? { promptLines } : {}),
    ...(Array.isArray(gateRules) ? { gateRules } : {}),
    // a thread's own lines for the model: its role's (the door's), and the list it read the turn before
    threadHints: (threadId) => [...(typeof hintsFor === 'function' ? (hintsFor(threadId) ?? []) : []), ...lastReads.hintsFor(threadId)],
    ...(typeof expand === 'function' ? { expand } : {}),
    // Each person sees their own tools (a household bot: a member's, or an admin's): the thread is the person.
    ...(typeof roleFor === 'function' && typeof scopeToRole === 'function'
      ? { catalogueFor: (threadId) => scopeToRole(catalogueOf(), roleFor(threadId)) }
      : {}),
    ...(gate ? { gate } : {}),
    ...(collectMs !== undefined ? { collectMs } : {}),
    dispatch: (input, ctx) => route(ctx.chatId, ctx.id, input, { tryRule: Boolean(ctx?.tryRule), door: modelDoorOf(ctx) }),
    peek: (cmd, ctx) => peekOp(ctx.chatId, ctx.id, cmd, modelDoorOf(ctx)),
    onUnhandled: async (_text, ctx) => { await say(ctx.chatId, tc(ctx.chatId)('circle.telegram.unknown')); return 'hint'; },
    // A model that is slow is SAID: "even geduld" while it retries, and when it does not come back, that it is not
    // reachable now — never "I did not understand" for a model that did not answer.
    onSlow: (ctx) => say(ctx.chatId, tc(ctx.chatId)('circle.bot.slow')),
    // Without the model (off, or not answering) the person is told what DOES work — the word rules and the commands —
    // when the door can say it; else the old line. A model that does not answer is said by its cause, in plain words:
    // refused (the admin is told), too slow, or not reachable — never a status, never the key.
    onLlmUnavailable: async (_text, ctx, info) => {
      const cls = modelDownClass(info);
      const down = cls ? MODEL_DOWN_LINE[cls] : null;
      const lines = await basicHelp(ctx.id, ctx.chatId);
      if (lines.length) return say(ctx.chatId, [tc(ctx.chatId)(down ?? 'circle.bot.basic_head'), ...(down ? [tc(ctx.chatId)('circle.bot.basic_head')] : []), ...lines].join('\n'));
      return say(ctx.chatId, tc(ctx.chatId)(down ?? 'circle.telegram.unknown'));
    },
    // when words stayed here, the reply says so (the offer to send them once is the shells' button; this door has none)
    onNoMatch: (text, ctx, extra) => say(ctx.chatId, circleAssistantReply(extra, { line: text, route: llmRoute, t, fallbackKey: 'circle.telegram.unknown' }).text),
    claim: (text, ctx) => (claims(ctx.chatId, ctx.id, text) ? () => doorLine(ctx.chatId, ctx.id, text) : null),
    around: (turn, run) => aroundTurn(turn, run),
  });

  /** Does this shell take the line itself? Asked when the line's turn comes, so an ask the turn before made counts. */
  function claims(chatId, threadId, text) {
    const pend = pending.get(threadId);
    const said = confirmWord(chatId, text);
    if (pend && (pend.kind === 'form' || said === CONFIRM_YES || said === CONFIRM_NO)) return true;
    return text.startsWith('/') || Boolean(tapToParse(text, threadId));
  }
  /** A line this shell takes: the answer to its pending ask, else a command or a tap. */
  async function doorLine(chatId, threadId, text) {
    if (await continuePending(chatId, threadId, text)) return { via: 'door' };
    await route(chatId, threadId, text);
    return { via: 'door' };
  }

  /**
   * One turn's record and memory, inside the lane: what came in (the lines of a gathered turn, as one text), the path,
   * what went back — then what the model gets to remember: the turn as the member sent it and the replies.
   */
  async function aroundTurn({ threadId, lines, ctx, own }, run) {
    const chatId = ctx.chatId;
    const text = lines.map((l) => String(l ?? '').trim()).join('\n');
    // what the log keeps and the thread remembers: never a pasted pairing offer's or start link's body (its ticket)
    const kept = redactPairingSecrets(text);
    const started = Date.now();
    turns.set(chatId, { ts: new Date(started).toISOString(), chat: chatId.slice(-4), text: kept, ...(lines.length > 1 ? { lines: lines.length } : {}), ...(ctx.caller ? { caller: ctx.caller } : {}), thread: threadId });
    let r;
    try {
      await greetOnce(chatId, threadId);
      r = await run();
      if (!own) note(chatId, { via: r?.via === 'rule' ? 'gate' : (r?.via ?? 'hint'), ...(r?.cmd ? { picked: r.cmd } : {}) });
    } catch (err) {
      note(chatId, { error: errorText(err) });
      await say(chatId, tc(chatId)('circle.telegram.error', { message: errorText(err) }));
    } finally {
      // the turn's folded lines, said before the turn is remembered
      try { await sayLines(chatId); } catch { /* a reply that cannot be sent is the bridge's to report */ }
      const rec = turns.get(chatId); turns.delete(chatId);
      // a read lives one turn past the turn that made it
      lastReads.turnEnded(threadId);
      if (rec && !/^(__confirm:|[A-Za-z][\w-]*:)/.test(text)) engine.remember(threadId, 'you', kept);
      // An op's result is the SYSTEM speaking; only a model reply is the assistant's own words.
      const voice = rec?.opId || rec?.route === 'help' ? 'system' : 'assistant';
      for (const reply of rec?.replies ?? []) engine.remember(threadId, voice, reply.text);
      // The log keeps the chat's last digits, never the person's id.
      if (rec && typeof walkLog === 'function') { try { const { caller: _who, thread: _thread, ...logged } = rec; walkLog({ ...logged, ms: Date.now() - started }); } catch { /* a log must never break a turn */ } }
    }
    return r;
  }

  /** The ops this person's role reaches (their scoped catalogue), and their role. */
  function personOps(threadId) {
    const role = typeof roleFor === 'function' ? roleFor(threadId) : null;
    const scoped = typeof scopeToRole === 'function' ? scopeToRole(catalogueOf(), role) : catalogueOf();
    return { role, ops: new Set([...(scoped?.opsById ?? [])].map(([key, entry]) => entry?.op?.id ?? key)) };
  }

  /** What works without the model, for this person (the door derives it), or nothing. */
  async function basicHelp(threadId, chatIdOf = null) {
    if (typeof basicHelpFor !== 'function') return [];
    try { return (await basicHelpFor({ threadId, ...personOps(threadId), t: tc(chatIdOf ?? threadId) })) ?? []; } catch { return []; }
  }

  /** A person's first turn with this door: who it is and what it keeps — once. */
  // The chats that came in on a door without commands (the bot's contact inbox): their welcome does not say "typ /help".
  const slashless = new Set();
  // …and the chats whose door shows no buttons: a question with set answers is asked, and answered, in words
  const buttonless = new Set();
  async function greetOnce(chatId, threadId) {
    if (!threads || !threadId || threads.greeted(threadId)) return;
    const disclosure = doorDisclosure(turnLogMode, tc(chatId));
    const welcome = slashless.has(String(chatId)) ? tc(chatId)('circle.bot.welcome_talk') : tc(chatId)('circle.bot.welcome');
    // what this bot does for THIS person (their role's tools, the household's settings), when the door derives it
    let derived = [];
    if (typeof welcomeFor === 'function') {
      try { derived = (await welcomeFor({ threadId, ...personOps(threadId), t: tc(chatId) })) ?? []; } catch { derived = []; }
    }
    await say(chatId, [welcome, ...derived, ...(disclosure ? [disclosure] : [])].join('\n'));
    threads.markGreeted(threadId);
    note(chatId, { welcomed: true });
  }

  /**
   * A declared value named for a person: a list type ("boodschappen"), a setting's value ("aan"), or the value itself —
   * never a locale key.
   */
  function valueLabel(chatId, v) {
    const tr = tc(chatId);
    for (const key of [`circle.telegram.list_${v}`, `circle.bot.value_${v}`]) {
      const s = tr(key);
      if (typeof s === 'string' && s && s !== key) return s;
    }
    return String(v);
  }

  /** Does this line answer a waiting enum question: one of its values, or a value's name in the person's words? */
  function answersEnum(chatId, p, text) {
    const op = catalogueOf().opsById?.get?.(p.opId)?.op;
    const param = (op?.params ?? []).find((q) => q?.name === p.missingParam);
    if (!param || param.kind !== 'enum' || !Array.isArray(param.of)) return true;   // not an enum: any words answer it
    const w = String(text ?? '').trim().toLowerCase();
    if (param.of.some((v) => String(v).toLowerCase() === w || valueLabel(chatId, v).toLowerCase() === w)) return true;
    const coerced = coerceEnums({ opId: p.opId, args: { [p.missingParam]: text } }).args?.[p.missingParam];
    return param.of.includes(coerced);
  }

  /** A confirm's answer: the button's id, or — on a door without buttons — the word for it. */
  function confirmWord(chatId, text) {
    if (!buttonless.has(String(chatId))) return text;
    const w = String(text ?? '').trim().toLowerCase().replace(/[.!]+$/, '');
    return YES_WORDS.has(w) ? CONFIRM_YES : NO_WORDS.has(w) ? CONFIRM_NO : text;
  }

  /** Continue a pending follow-up or confirmation with this line; false when nothing was pending. */
  async function continuePending(chatId, threadId, textIn) {
    const pend = pending.get(threadId);
    if (!pend) return false;
    const text = pend.kind === 'confirm' ? confirmWord(chatId, textIn) : textIn;
    if (pend.kind === 'confirm') {
      if (text !== CONFIRM_YES && text !== CONFIRM_NO) return false;   // something else — leave the confirm standing
      pending.delete(threadId); note(chatId, { via: 'confirm', confirmed: text === CONFIRM_YES });
      if (text === CONFIRM_YES) await run(chatId, pend.ready, { door: pend.door });
      return true;
    }
    if (text.startsWith('/')) { pending.delete(threadId); return false; }   // a new command cancels the ask
    // A question with set answers takes only one of them: anything else ("Halloo 🥬", a new request) drops the question
    // and the line goes on as any other — it is never refused as a wrong answer to a question asked long ago.
    if (pend.p.kind === 'single' && !answersEnum(chatId, pend.p, text)) { pending.delete(threadId); note(chatId, { via: 'form', dropped: true }); return false; }
    pending.delete(threadId); note(chatId, { via: 'form' });
    // The answer is typed the way people say it ("boodschappen"): an enum field takes its declared value.
    if (pend.p.kind === 'single') { await run(chatId, coerceEnums(completeFollowUp({ pending: pend.p, text })), { door: pend.door }); return true; }
    // multi: one field per line, in order
    const p = pend.p;
    const next = p.fields[Object.keys(p.values).length];
    p.values[next.name] = text;
    if (Object.keys(p.values).length < p.fields.length) {
      pending.set(threadId, pend);
      await say(chatId, p.fields[Object.keys(p.values).length].label);
      return true;
    }
    await run(chatId, coerceEnums(completeMultiFieldFollowUp({ pending: p, values: p.values })), { door: pend.door });
    return true;
  }

  /** One incoming line: pairing, then the chat's lane. Resolves when the line's turn is done. */
  async function handle(msg) {
    const chatId = String(msg?.chatId ?? '');
    // an offer pasted alone (a screen's code, an app's link offer) is its command — the command word is not a second
    // thing a person must copy right
    const raw = String(msg?.text ?? '').trim();
    const text = commandForBareOffer(raw) ?? raw;
    if (!chatId || !text) return;
    // A door that admits people decides who may talk (a code, its bootstrap ids); without one, the chat allow-list.
    if (typeof admit !== 'function' && !open && !allowed.has(chatId)) { await say(chatId, tc(chatId)('circle.telegram.not_paired', { chatId })); return; }
    // Who is asking: the person, not the chat (a group chat holds several). No admission, no turn.
    let caller = null;
    if (typeof admit === 'function') {
      // A host that decided admission before keeping the turn hands its decision here: the door's admission ran once,
      // there, and a code is never consumed twice.
      let r = msg?.preAdmission ?? null;
      if (!r) try {
        r = await admit({
          channel: msg?.channel ?? 'telegram', uid: String(msg?.sender?.bridgeUid || chatId),
          displayName: msg?.sender?.displayName ?? null, text,
          ...(typeof msg?.admission === 'string' ? { admission: msg.admission } : {}),
          // the root a linked person's device statement chains to, as the door verified it (the inbox door only)
          ...(typeof msg?.linkedRoot === 'string' && msg.linkedRoot ? { linkedRoot: msg.linkedRoot } : {}),
        });
      } catch (err) {
        // A failing admission is SAID, never passed off as "I only understand commands": the reason on the console and
        // in the walk log (never the person's id), and the person hears that letting them in went wrong.
        const reason = errorText(err);
        console.warn(`telegram runner: admission failed (${reason})`);
        if (typeof walkLog === 'function') { try { walkLog({ kind: 'admission-error', error: reason }); } catch { /* a log must never break a turn */ } }
        await say(chatId, tc(chatId)('circle.bot.admission_failed'));
        return;
      }
      // Refused: the reason, and nothing else — never the chat's id.
      if (r && typeof r === 'object' && r.refused) {
        // A door that tells a stranger once (the bot's inbox): "you need a code" the first time, kept on their row, then
        // silence. A message that carried a code is told why it failed, every time: that is a new question.
        // (a host's pre-admission already told them once — in memory, never on a row)
        if (msg?.refuseOnce && !msg?.preAdmission && threads && r.id && (r.refused === 'needs-code' || r.refused === 'relink')) {
          if (threads.refused(r.id)) return;
          threads.markRefused(r.id);
        }
        await say(chatId, tc(chatId)(`circle.bot.admission_${String(r.refused).replace(/-/g, "_")}`));
        return;
      }
      caller = typeof r === 'string' ? r : (r && typeof r === 'object' ? r.id : null);
      if (!caller) { await say(chatId, tc(chatId)('circle.telegram.unknown')); return; }
      // The line was the code that admitted them: the welcome, and nothing to dispatch.
      if (r && typeof r === 'object' && r.consumed) {
        if (threads) await greetOnce(chatId, caller); else await say(chatId, tc(chatId)('circle.bot.welcome'));
        return;
      }
    }
    // A person who writes can be written to again: a kept refusal (the bot could not start a chat with them) is cleared.
    if (caller && threads && typeof threads.clearUnreachable === 'function') threads.clearUnreachable(caller);
    // The thread is the PERSON's when the door admits people (their contact id), so what one said is never another's
    // memory, in a group chat too; without admission, the chat's. A typed button label goes on as the button's line.
    const tapped = spendQuickOffer(chatId, text);
    await engine.ask(caller ?? threadFor(chatId), tapped ?? text, { chatId, ...(caller ? { caller } : {}) });
  }

  // The bridge is let go as soon as the line is in its lane: a long-polling bridge fetches the next updates only when
  // the handler returns, so holding it for the whole turn would keep the chat's next quick line (and every other
  // chat) waiting, and the lane could never gather or run anything side by side. Replies go out through `say`.
  // A line still being ADMITTED is not in a lane yet; `idle` waits for those too, or it would answer "nothing queued".
  const admitting = new Set();
  bridge.onMessage((msg) => {
    if (msg?.slash === false && msg?.chatId) slashless.add(String(msg.chatId));
    if (msg?.buttons === false && msg?.chatId) buttonless.add(String(msg.chatId));
    const p = handle(msg).catch(() => { /* a turn's error was already told to the chat */ });
    admitting.add(p);
    p.finally(() => admitting.delete(p));
  });
  return {
    handle,
    /** Resolves when every turn under way is done. */
    // Every lane, whatever the argument: a person's thread is keyed by who they are, not by the chat they wrote in.
    idle: async () => {
      while (admitting.size) await Promise.all([...admitting]);
      return engine.idle ? engine.idle() : undefined;
    },
    start: () => bridge.start(),
    stop:  () => bridge.stop(),
    /** test seam: the memory lines for a thread. */
    recentTurns: (threadId) => engine.recentTurns(threadId),
    /** test seam: is a follow-up or confirmation pending for this chat? */
    /** test seam: is a follow-up or confirmation pending — for a thread id, or a chat's own thread? */
    pendingFor: (id) => (pending.get(String(id)) ?? pending.get(threadFor(String(id))))?.kind ?? null,
  };
}
