/**
 * The door's branch for the tasks app: the `tasks` app's ops as `callSkillOnce` reaches them, moved here from
 * realAgent.js as it stood (a move, no change of behaviour). The ops go to the real tasks circle agent
 * (`tasksCircle`), with the chat shell's names and args adapted on the way; on a household bot
 * (`opts.tasksInCircle`) the chores are the task noun's verbs over the circle's one store instead.
 *
 * What it needs is HANDED IN as three holders, never kept at module level: several agents share one process in tests
 * and on the box (invariant 6), so each agent makes its own door, and the bot's chores (`circleTasks`, made on first
 * use) live in that door.
 * - `engine`: the tasks circle agent, the chat agent and its identity, the per-circle sync and the reply adapter.
 * - `late`: the household service, read through the holder at each use, never copied.
 * - `host`: the agent's `opts`, whether this is a household bot (`choresInHousehold`), its outer `callSkill` and
 *   `resolveCircleId`.
 * Per call: the op, its args, and `{ ctx, tr, namedTask, givenTo }` (the call's context and words, and what the
 * door's preamble found for a task named by its words).
 *
 * The returned function always answers: the door returns what it returns.
 */
import { DataPart, parseUntrustedJson, decodeInviteUri } from '@onderling/core';
import { isCircleIdRequired } from '@onderling-app/tasks/browser';
import { buildStandardRolePolicy } from '@onderling-app/tasks';
import { makeTasksOps, TASKS_IN_CIRCLE_OPS } from '../../v2/tasksOps.js';
import { circleRequired } from '../../v2/householdBucketGone.js';

/**
 * Some opIds are renamed across the boundary (the chat surface uses `myInbox` historically; the real tasks circle
 * exposes `listMyInbox`). These SEMANTIC aliases are product decisions (NOT drift); adapt here so the chat-shell
 * renderer stays stable.
 */
const TASKS_OP_ALIAS = {
  myInbox:  'listMyInbox',                  // basis → real tasks circle
  // listMine is NOT aliased: tasks-v0's own listMine is the person's own open tasks (the ones they hold), which is
  // what "what do I still have to do" asks; mapping it to listOpen answered with every open task in the circle.
  // F1 circle content (5.3) — `loadCircleItems` reads a circle's
  // tasks via the unique source op `getMyTasks` (no app defines it,
  // so `makeResolvingCallSkill` probes past pinboard/household and lands
  // here).  Map to listOpen scoped to the resolved circle (= circle).
  getMyTasks: 'listOpen',
  // briefSummary / searchTasks: tasks-v0 doesn't expose these as
  // own skills today; basis derives them from listOpen below.
};

/** Slugify a name → safe circleId for provisionMyCircle. */
function _slugifyCircleId(name) {
  const slug = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30) || 'circle';
  return /^[a-z0-9]/.test(slug) ? slug : `c-${slug}`;
}

export function createTasksDoor({ engine, late, host }) {
  let circleTasks = null;      // the bot's chores over the circle store, made on first use
  return async function tasksDoor(opId, args, { ctx, tr, namedTask, givenTo } = {}) {
    const { tasksCircle, chatAgent, chatId, ensureCircleSync, adaptTasksReply } = engine;
    const { opts, choresInHousehold, callSkill, resolveCircleId } = host;
    // Derived ops (not in the real circle agent): build the reply
    // from listOpen (every open task in the circle) + a small shape adapter.
    if (opId === 'briefSummary' || opId === 'tasks_briefSummary') {
      const list = await callSkill('tasks', 'listOpen', args?.actor ? { actor: args.actor } : {});
      const items = (list?.items ?? []).filter((t) => t.state === 'open');
      if (items.length === 0) return { ok: true };   // empty → /brief skips
      return {
        items:   items.map((t) => ({ id: t.id, label: t.text ?? t.title })),
        message: tr('circle.tasks.brief', { count: items.length }),
      };
    }
    if (opId === 'searchTasks') {
      const q = String(args?.query ?? '').toLowerCase();
      if (!q) return { items: [] };
      const list = await callSkill('tasks', 'listOpen', args?.actor ? { actor: args.actor } : {});
      const hits = (list?.items ?? []).filter((t) =>
        String(t.text ?? t.title ?? '').toLowerCase().includes(q),
      );
      return {
        items: hits.map((t) => ({ id: t.id, label: t.text ?? t.title, type: 'task' })),
      };
    }
    // A household bot (`opts.tasksInCircle`): the chores are the task noun's verbs over the circle's ONE store, beside
    // the lists and the calendar — not the separate tasks agent, its op aliases and arg shims. The bot's key is the
    // authority (the door's role gate ran first); the person a call is for is who the chore records.
    if (opts.tasksInCircle && TASKS_IN_CIRCLE_OPS.includes(opId)) {
      const ops = (circleTasks ??= makeTasksOps({
        storeFor: (circleId) => late.householdService.stores.getStore(circleId),
        activeCircle: () => resolveCircleId({}),
        hostActor: chatId.pubKey,
        rolePolicy: buildStandardRolePolicy({ [chatId.pubKey]: 'admin' }),
        // paused and archived are the tasks engine's (its pause and archive ops), read where it holds them
        liveCircleOf: (circleId) => tasksCircle.circlesMap?.get(circleId)?.liveCircle ?? null,
      }));
      await ensureCircleSync(resolveCircleId(args ?? {}));
      const data = await ops[opId](args ?? {});
      return adaptTasksReply(opId, data, { actor: args?.actor ?? null, named: namedTask, givenTo, args: args ?? {}, tr });
    }
    const realOpId = TASKS_OP_ALIAS[opId] ?? opId;
    // Per-op arg normalisation between the chat-shell vocabulary
    // and tasks-v0's real skill arg names.  NB the rejectTask
    // `reason→note` rewrite + the submitTask note-default were REMOVED
    // in the Part G dissolve (2026-06-17): the manifest now declares
    // the real `note` param directly, so no shell-side vocab bridge.
    let realArgs = args ?? {};
    if (realOpId === 'provisionMyCircle' && !realArgs.circleId && realArgs.name) {
      // /circle-new sends a human name; real skill demands a slug.
      realArgs = { ...realArgs, circleId: _slugifyCircleId(realArgs.name) };
    }
    // Pass through any reject note so the adapter can append it
    // to the chat-shell reply message.
    const noteHint = (realOpId === 'rejectTask') ? realArgs.note : undefined;
    if (realOpId === 'issueInvite') {
      // Chat-shell flag `ttl-hours` → real arg `ttlMs`.  Default 24h
      // when omitted.
      const hours = Number.isFinite(Number(realArgs['ttl-hours']))
        ? Number(realArgs['ttl-hours']) : 24;
      realArgs = { ...realArgs, ttlMs: hours * 60 * 60 * 1000 };
    }
    // 2026-05-24 — listCircleMembers is a derived op (no real skill);
    // dispatch to getCircleConfig + the adapter unpacks members[].
    if (realOpId === 'listCircleMembers') {
      // one circle's members: the named one, else the open one, else refused
      const circleId = realArgs.circleId || (ctx?.caller || ctx?.atDoor ? null : resolveCircleId({}));
      if (!circleId) return circleRequired(tr);
      realArgs = { ...realArgs, circleId, _derivedFromGetCircleConfig: true };
      await ensureCircleSync(circleId);
      await tasksCircle.ensureCircle(circleId);
      // Swap to the real skill name; adapter inspects opId (not
      // realOpId) so it still hits the listCircleMembers branch.
      const parts = [DataPart({ circleId: realArgs.circleId })];
      const result = await chatAgent.invoke(tasksCircle.address, 'getCircleConfig', parts);
      const first = Array.isArray(result) ? result[0] : null;
      return adaptTasksReply('listCircleMembers', first?.data ?? null);
    }
    if (realOpId === 'archiveCircle' && realArgs.confirm !== true) {
      // two-step confirm.
      return { ok: false, error: tr('circle.tasks.state.archive_confirm') };
    }
    if (realOpId === 'suggestSchedule' && realArgs['lookahead-days']) {
      realArgs = {
        ...realArgs,
        lookaheadDays: Number(realArgs['lookahead-days']),
      };
    }
    if (realOpId === 'acceptSchedule' && realArgs.slotKey) {
      // decode "taskId|slotStart|slotEnd" packed into row id.
      const parts = String(realArgs.slotKey).split('|');
      if (parts.length === 3) {
        realArgs = {
          ...realArgs,
          taskId:    parts[0],
          slotStart: Number(parts[1]),
          slotEnd:   Number(parts[2]),
        };
      }
    }
    if (realOpId === 'setMyAvailability' && realArgs.cellKey) {
      // decode "week|day|half|state" packed into the cell id.
      // day: 0-6 (Mon-Sun); half: 'AM'|'PM'; state cycles
      // unknown → open → tight → unavailable → unknown.
      const parts = String(realArgs.cellKey).split('|');
      if (parts.length === 4) {
        realArgs = {
          ...realArgs,
          week:  parts[0],
          day:   Number(parts[1]),
          half:  parts[2],
          state: parts[3],
        };
      }
    }
    if (realOpId === 'setAvailabilityOptIn' && typeof realArgs.on === 'string') {
      // Chat-shell enum 'on'/'off' → real arg {optedIn: boolean}.
      realArgs = {
        ...realArgs,
        optedIn: realArgs.on.toLowerCase() === 'on',
      };
    }
    if (realOpId === 'redeemInvite' && typeof realArgs.invite === 'string') {
      // User pastes either a QR URL (`onderling-invite://<base32>`, read by core's inviteWire.js) or
      // raw JSON.  Decode the URL form back to the invite object that
      // the real skill expects.  Pass JSON through unchanged.
      let inv = realArgs.invite.trim();
      if (/^onderling-invite[:/]/i.test(inv)) {
        const decoded = decodeInviteUri(inv);
        if (!decoded) return { ok: false, error: tr('circle.tasks.invite.bad_url', { error: 'cut, altered or not an invite' }) };
        realArgs = { ...realArgs, invite: decoded };
      } else if (inv.startsWith('{')) {
        try {
          realArgs = { ...realArgs, invite: parseUntrustedJson(inv) };
        } catch (err) {
          return { ok: false, error: tr('circle.tasks.invite.bad_json', { error: err.message ?? String(err) }) };
        }
      }
    }
    // F1 multi-circle (5.3) — a call in a circle (named, or injected by scopeReadyDispatch) makes sure that circle is
    // open in the engine before routing; ensureCircle is idempotent.
    const openInEngine = async (circleId) => {
      // ORDER IS LOAD-BEARING: sync FIRST, then the tasks circle.
      //
      // `ensureCircleSync` provisions this circle's pod-cache MEDIUM, and the store is bound to
      // its data source AT BUILD TIME (`dataSourceFor`). `ensureCircle` builds that store through
      // the injected `circleStoreFor`. Run the other way round — as this did — and a pod-backed
      // circle whose first touch is a task op gets a store on the LOCAL backing, permanently: the
      // medium is then provisioned and used for nothing, so writes never reach the pod and the
      // peer mirror is skipped as "pod-carried". Content goes nowhere (F-007).
      //
      // One-store-per-circle (G-C1): this circle's tasks live in the SAME CircleItemStore as its
      // other items, so the household store<->mirror sync is the single fan-out path — no separate
      // tasks mirror. Both calls are idempotent per circle.
      await ensureCircleSync(circleId);
      await tasksCircle.ensureCircle(circleId);
    };
    const ask = async () => (await chatAgent.invoke(tasksCircle.address, realOpId, [DataPart(realArgs)]))?.[0]?.data ?? null;
    if (typeof realArgs.circleId === 'string' && realArgs.circleId) await openInEngine(realArgs.circleId);
    let data = await ask();
    // A call that named no circle and needs one (an op that picks its own, an invite's or a list across circles,
    // answers at once): the circle that is open, as for every other circle call (`resolveCircleId`), else refused.
    // A person's node has no default circle of its own, and a door's call never borrows the open one.
    if (!realArgs.circleId && !realArgs._scope && isCircleIdRequired(data)) {
      const open = ctx?.caller || ctx?.atDoor ? null : resolveCircleId({});   // a door's call, also re-run as the host
      if (!open) return circleRequired(tr);
      realArgs = { ...realArgs, circleId: open };
      await openInEngine(open);
      data = await ask();
    }
    if (data && noteHint) data.noteHint = noteHint;
    const adapted = adaptTasksReply(opId, data, { actor: realArgs?.actor ?? args?.actor ?? null, named: namedTask, givenTo, args: realArgs ?? args ?? {} });
    // On a household bot "wat moet ik nog doen" is MINE: the open chores this person claimed, by the person the door
    // named (the host's own listMine would answer for the host's key).
    const mineOf = choresInHousehold && opId === 'listMine' ? (args?.actor ?? null) : null;
    if (mineOf && Array.isArray(adapted?.items)) {
      const holds = (it) => [...(Array.isArray(it?.assignees) ? it.assignees : []), it?.assignee].filter(Boolean).includes(mineOf);
      return { ...adapted, items: adapted.items.filter(holds) };
    }
    return adapted;
  };
}
