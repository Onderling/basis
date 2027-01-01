/**
 * The tasks and pinboard skills' answers, in the shape the chat shells render.
 *
 * The real skills answer in rich shapes (`{task: {id, text, …}}`, a feed of posts, a member list); the chat shells were
 * built against the plain shapes (`{ok, message, itemId, _sync}`, `{items: [{id, label, state}]}`). These two adapters
 * bridge the one to the other, in the person's words. `realAgent.js` composes them and calls them from its skill
 * dispatch; everything they read of the agent is handed in here.
 */
import { circleArg } from '@onderling/app-manifest';
import { memberFrom, memberToChatItem } from '@onderling/kring-host/circleMembers';
import { contactIdOf } from '../../v2/contactId.js';
import { memberShown } from '../../v2/personLabel.js';

/**
 * @param {object} deps
 * @param {Function|undefined} deps.shellT  the shell's own translator, when it handed one (some replies word themselves only with it)
 * @param {Function} deps.defaultTr  the translator a call without a language of its own is worded in
 * @param {string|undefined} deps.pinboardGroup  the circle a profile reply names when the skill names none
 * @param {() => object} deps.simulateSync  the `_sync` stamp a reply carries
 * @param {Function|undefined} deps.publishEvent  where a failed after-claim hook is told
 * @param {{hook: Function|null}} deps.claimRouterRef  the after-claim hook, read at each claim (it can be set later)
 * @param {Map} deps.provisionedCircles  circles provisioned on this device and not yet listed by the skill
 * @param {(status: string, task: object) => string} deps.statusToChatState  a task's status as a chat row's state
 * @param {(item: object) => string|null} deps.groupIdFromTargets  the circle a post was sent to
 * @param {(circleId: string) => Promise} deps.clearCirclePeers  forget a left circle's sync peers
 * @returns {{adaptTasksReply: Function, adaptPinboardReply: Function}}
 */
export function createChatReplyAdapters({
  shellT, defaultTr, pinboardGroup, simulateSync, publishEvent, claimRouterRef,
  provisionedCircles, statusToChatState, groupIdFromTargets, clearCirclePeers,
}) {
  /**
   * Bridge real tasks-v0 reply shapes → basis's chat-shell
   * expectations.  Real skills return rich shapes
   * (e.g. `{task: {id, text, ...}}`); basis's renderer expects
   * the mock-era shapes (`{ok, message, itemId, _sync}`).
   *
   * Adapters keep the chat-shell stable while we run with real
   * tasks-v0 underneath.  Eventually the chat-shell renderer
   * absorbs the richer shape natively + these adapters fall away.
   */
  /**
   * @param {string} opId
   * @param {object|null} data  the tasks skill's answer
   * @param {{actor?: string|null, named?: string|null}} [who]  the person the call was for, and the task's words when
   *        the door named it by its words (the reply names the task FOUND, never the words it was asked by)
   */
  /** The chore actions whose bare `{ok}` the door words itself (see `adaptTasksReply`). */
  const WORDED_BY_DOOR = Object.freeze({ reassignTask: 'reassigned', removeTask: 'removed', editTask: 'edited' });
  function adaptTasksReply(opId, data, { actor = null, named = null, givenTo = null, args = {}, tr = defaultTr } = {}) {
    if (data == null) return null;
    // In the person's words: every shell hands the agent its translator; a call's language (a door's `/taal`) wins.
    // (B8) — DAG hard-dep blocking surface. Real skill returns
    // {error: 'has-open-dependencies', openDeps: [...]} when the user
    // tries to complete a task whose subtasks aren't done.  Translate
    // to a clear chat-shell message + structured payload the UI can
    // render the dep IDs from.
    if ((opId === 'completeTask' || opId === 'approveTask')
        && data?.error === 'has-open-dependencies') {
      const deps = Array.isArray(data.openDeps) ? data.openDeps : [];
      return {
        ok:    false,
        error: tr('circle.tasks.blocked', { count: deps.length, deps: `${deps.slice(0, 3).join(', ')}${deps.length > 3 ? '…' : ''}` }),
        openDeps: deps,
      };
    }
    // Skill returned an error envelope — pass through unchanged.
    if (data.ok === false) return data;

    // Real task skills variously return {task: ...} (addTask /
    // submitTask) OR {result: ...} (claimTask / completeTask) — the
    // field name differs by skill.  Normalise to a task variable.
    const task = data.task ?? data.result ?? null;
    // A claim that LOST comes back as its result (`{error: 'already-claimed', current}`) — never a "✓": someone else has
    // the task, or this person had it already.
    if (task && typeof task.error === 'string' && task.error) {
      const cur = task.current ?? {};
      const title = cur.text || cur.title || named || '';
      if (task.error === 'already-claimed') {
        const holders = [...(Array.isArray(cur.assignees) ? cur.assignees : []), cur.assignee].filter(Boolean);
        const yours = Boolean(actor && holders.includes(actor));
        // In the person's words: every shell hands the agent its translator; a bare agent (a test) keeps the English.
        if (typeof shellT !== 'function') return { ok: false, error: yours ? `You had already claimed: ${title}` : `Already claimed: ${title}` };
        return { ok: false, error: tr(yours ? 'circle.tasks.already_yours' : 'circle.tasks.already_claimed', { title }) };
      }
      return { ok: false, error: task.error };
    }

    // addTask: {task} → {ok, message, itemId, _sync}
    if (opId === 'addTask' && task) {
      return {
        ok:      true,
        message: tr('circle.tasks.reply.added', { title: task.text ?? task.title ?? task.id }),
        itemId:  task.id,
        // S6.A — carry the mock-era `state` + `type` the manifest's appliesTo gates
        // on (the real circle uses `status`), so inline buttons compute on the reply.
        task:    { ...task, type: 'task', state: statusToChatState(task.status, task) },
        _sync:   simulateSync(),
      };
    }
    // claimTask / completeTask / submitTask / approveTask / rejectTask:
    // shape adapter — emit the chat-shell ok/message envelope.
    const verbMap = {
      claimTask:   'Claimed',
      completeTask:'Completed',
      submitTask:  'Submitted',
      approveTask: 'Approved',
      rejectTask:  'Rejected',
      // editTask returns {task}; chat-shell needs
      // the ok/message envelope to render the confirmation bubble.
      editTask:    'Edited',
    };
    // Moving, removing or editing a chore can come back as a bare `{ok}` — and a bare ok is painted as "✓", which tells a
    // person neither what happened nor to what. Say it, with the chore's words the door read before the call (an edit:
    // the new words).
    // an edit sent as it stood changes nothing: said, with the chore's words — not an error, and never a bare "✓"
    if (opId === 'editTask' && data?.error === 'no fields to update') {
      const title = named || args?.id || '';
      const message = typeof shellT === 'function' ? shellT('circle.tasks.reply.unchanged', { title, note: '' }) : `Nothing changed: ${title}`;
      return { ok: true, unchanged: true, message, ...(args?.id ? { itemId: args.id } : {}), _sync: simulateSync() };
    }
    if (WORDED_BY_DOOR[opId] && !(verbMap[opId] && task) && data && !data.error && data.ok !== false) {
      const title = (opId === 'editTask' && (args?.text || args?.title)) || task?.text || task?.title || named || args?.id || '';
      const key = WORDED_BY_DOOR[opId];
      const message = typeof shellT === 'function' ? shellT(`circle.tasks.reply.${key}`, { title, note: '' }) : `✓ ${key}: ${title}`;
      // the chore's words, and who it went to: the door words the line (`replyLine`). A household bot read the person
      // from the words (`givenTo`: as the asker may see them); elsewhere the words as they were said.
      const to = opId !== 'reassignTask' ? {}
        : givenTo ? { chore: { title, ...givenTo, ...(task?.dueAt ? { dueAt: task.dueAt } : {}) } }
          : (typeof args?.newAssignee === 'string' && args.newAssignee.trim() ? { to: args.newAssignee.trim() } : {});
      return { ok: true, message, title, ...to, ...(task ? { task: { ...task, type: 'task', state: statusToChatState(task.status, task) } } : {}), ...(args?.id ? { itemId: args.id } : {}), _sync: simulateSync() };
    }
    if (verbMap[opId] && task) {
      const title = task.text || task.title || named || task.id;
      // Reject path: surface the audit-log note in the message so
      // the chat-shell + user see WHY the task was rejected.
      const noteSuffix = (opId === 'rejectTask' && data.noteHint)
        ? ` — ${data.noteHint}` : '';
      // claim router: when the override has
      // flowThrough.tasksToPersonal, mirror the claimed task into the
      // personal circle so it shows up in "Mijn dingen".  Fire-and-forget;
      // the chat-shell envelope returns immediately.  Default hook is a
      // no-op so existing tests keep their behaviour.
      if (opId === 'claimTask' && typeof claimRouterRef.hook === 'function') {
        // the call's own args (handed in: this adapter is not inside the call's scope)
        const circleId = circleArg(args);
        if (circleId) {
          Promise.resolve(claimRouterRef.hook({ task, circleId, args }))
            .catch((err) => publishEvent?.({
              app: 'basis', type: 'claim-router-error',
              payload: { circleId, taskId: task.id, error: err?.message ?? String(err) },
            }));
        }
      }
      // In the person's words: every shell hands the agent its translator; a bare agent (a test) keeps the English.
      const message = typeof shellT === 'function'
        ? shellT(`circle.tasks.reply.${verbMap[opId].toLowerCase()}`, { title, note: noteSuffix })
        : `✓ ${verbMap[opId]}: ${title}${noteSuffix}`;
      return {
        ok:      true,
        message,
        itemId:  task.id,
        // S6.A — enrich with mock-era state/type so the post-action reply also
        // carries the right inline buttons (e.g. a claimed task → Mark complete).
        task:    { ...task, type: 'task', state: statusToChatState(task.status, task) },
        _sync:   simulateSync(),
      };
    }
    // Task-less base — a circle with no tasks circle yet.  bundleResolver
    // returns null, so the read-only list skills answer {error:'circleId
    // required'}.  For a LIST op that's not a failure: there's simply
    // nothing to list.  Normalise to an empty result so loadCircleItems /
    // /mytasks render "no tasks" instead of an error bubble.  (Write ops
    // like addTask keep the error — you can't add to a circle that isn't there.)
    if ((opId === 'listMine' || opId === 'listOpen' || opId === 'listMyInbox'
         || opId === 'myInbox' || opId === 'getMyTasks' || opId === 'listClaimable')
        && data?.error === 'circleId required') {
      return { items: [], _sync: simulateSync() };
    }
    // listMine / listOpen: real returns {items: [...]} of task records.
    // Real items carry `status` (ready/claimed/submitted/rejected/
    // complete/blocked) but the chat-shell renderer + most tests
    // expect a mock-era `state` field (open/claimed/done).  Add the
    // mapped `state` alongside the original status. (B8): also
    // surface a `blockedBy` label when the task has openDeps so the
    // user sees the gate without clicking [Mark complete] first.
    if ((opId === 'listMine' || opId === 'listOpen' || opId === 'listMyInbox'
         || opId === 'myInbox' || opId === 'getMyTasks')
        && Array.isArray(data.items)) {
      return {
        ...data,
        items: data.items.map((t) => {
          const openDeps = Array.isArray(t.openDeps) ? t.openDeps : [];
          const baseRow = { ...t, state: statusToChatState(t.status, t) };
          if (openDeps.length > 0) {
            baseRow.blockedBy = openDeps;
            baseRow.label = tr('circle.tasks.blocked_label', { title: t.text ?? t.title ?? t.id, count: openDeps.length });
          }
          return baseRow;
        }),
        _sync: simulateSync(),
      };
    }
    // getTaskSnapshot: real returns {task: {...}} → flatten to embed-card shape
    if (opId === 'getTaskSnapshot' && data.task) {
      const t = data.task;
      return {
        id:    t.id,
        type:  'task',
        state: t.state ?? 'open',
        title: t.text ?? t.title ?? t.id,
        fields: { state: t.state ?? 'open', assignee: t.assignee ?? 'unassigned' },
      };
    }
    // issueInvite: real returns {invite: {...JWT-shaped token...}} →
    // record-shape reply with a `qr` URI the chat-shell renders as
    // an actual scannable QR canvas (see classifyFieldKind + the
    // 'qr' branch in domAdapter.renderRecordPanel).  Inviter can
    // [Copy] the URL fallback or have the invitee scan the QR.
    if (opId === 'issueInvite' && data.invite) {
      const inv = data.invite;
      const json = typeof inv === 'string' ? inv : JSON.stringify(inv);
      // Browser-safe base64url encode (no Buffer dep).
      const b64url = typeof globalThis.btoa === 'function'
        ? globalThis.btoa(json)
            .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
        : json;
      const qrUri = `onderling-invite://${b64url}`;
      const expires = inv?.expiresAt
        ? new Date(inv.expiresAt).toISOString()
        : tr('circle.tasks.invite.no_expiry');
      return {
        title:    tr('circle.tasks.invite.title'),
        role:     inv?.role ?? 'member',
        expires,
        invite:   qrUri,   // classified as kind:'qr' by classifyFieldKind
        message:  tr('circle.tasks.invite.minted'),
      };
    }
    // redeemInvite: real returns {groupProof, members, ...} → friendly text.
    if (opId === 'redeemInvite' && (data.groupProof || data.members)) {
      const memberCount = Array.isArray(data.members) ? data.members.length : '?';
      return {
        ok: true,
        message: tr('circle.tasks.invite.joined', { members: memberCount }),
        circle:   data,
        _sync:  simulateSync(),
      };
    }
    // (B7) — getMyAvailability: {enabled, optedIn, week,
    //   grid: {0: {AM, PM}, 1: {AM, PM}, ...}} → record reply with a
    // 'grid' field the chat-shell renders as a 7×2 clickable table.
    if (opId === 'getMyAvailability') {
      if (data.enabled === false) {
        return {
          title:   tr('circle.availability.title'),
          status:  'disabled-for-circle',
          message: tr('circle.tasks.availability.disabled'),
        };
      }
      const week = data.week ?? tr('circle.tasks.availability.this_week');
      // 2026-05-24 — pad with a default blank 7×2 grid so the renderer
      // always has a structural grid to draw.  Real cells overlay
      // 'unknown' defaults; empty `data.grid` no longer renders as
      // the unreadable JSON `{}`.
      const blankGrid = {};
      for (let d = 0; d < 7; d++) {
        blankGrid[d] = { AM: 'unknown', PM: 'unknown' };
      }
      const merged = { ...blankGrid };
      for (const [day, halves] of Object.entries(data.grid ?? {})) {
        merged[day] = { ...blankGrid[day], ...halves };
      }
      return {
        title:   tr('circle.tasks.availability.title_week', { week }),
        optedIn: !!data.optedIn,
        week,
        // classifyFieldKind detects {0-6: {AM, PM}} shape as 'grid' →
        // renderGridField in domAdapter draws clickable cells.
        grid:    merged,
        message: data.optedIn
          ? tr('circle.tasks.availability.cycle_hint')
          : tr('circle.tasks.availability.not_opted_in'),
      };
    }
    // setMyAvailability: {ok, week, day, half, state} → text.
    if (opId === 'setMyAvailability' && data.ok) {
      const STATE_GLYPH = { open: '🟢', tight: '🟡', unavailable: '🔴', unknown: '⚪' };
      const dayName = Number.isInteger(data.day) && data.day >= 0 && data.day <= 6 ? tr(`circle.tasks.availability.day.${data.day}`) : '?';
      const half = data.half === 'AM' || data.half === 'PM' ? tr(`circle.tasks.availability.half.${data.half}`) : data.half;
      const state = STATE_GLYPH[data.state] ? tr(`circle.tasks.availability.state.${data.state}`) : data.state;
      return {
        ok: true,
        message: `${STATE_GLYPH[data.state] ?? '⚪'} ${dayName} ${half}: ${state}`,
        _sync: simulateSync(),
      };
    }
    // setAvailabilityOptIn: {ok, optedIn} → friendly text.
    if (opId === 'setAvailabilityOptIn' && data.ok) {
      return {
        ok: true,
        message: data.optedIn
          ? tr('circle.tasks.availability.opted_in')
          : tr('circle.tasks.availability.opted_out'),
        _sync: simulateSync(),
      };
    }
    // (B6) — suggestSchedule: {lookaheadDays, suggestions: [
    //   {taskId, slots: [{start, end, reasons: [...]}], ...}
    // ]} → chat-shell list with each row = ONE clickable slot
    // (top 3 per task).  Row label inlines date/time + reason chips.
    // slotKey packs (taskId|start|end) into the row id so the [Pick]
    // button dispatches all three to acceptSchedule.
    if (opId === 'suggestSchedule' && Array.isArray(data.suggestions)) {
      if (data.suggestions.length === 0) {
        return {
          items:   [],
          message: tr('circle.tasks.schedule.none'),
        };
      }
      const items = [];
      for (const s of data.suggestions) {
        const slots = Array.isArray(s.slots) ? s.slots.slice(0, 3) : [];
        for (let i = 0; i < slots.length; i++) {
          const slot = slots[i];
          const start = new Date(slot.start);
          const end   = new Date(slot.end);
          const fmt   = (d) => `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
          const reasonChips = (slot.reasons ?? []).map((r) => `[${r}]`).join(' ');
          const taskLabel = s.taskText ?? s.title ?? s.taskId;
          items.push({
            id:        `${s.taskId}|${slot.start}|${slot.end}`,
            type:      'schedule-slot',
            label:     `#${i + 1} ${taskLabel}: ${fmt(start)} – ${fmt(end).split(' ')[1]} ${reasonChips}`,
            taskId:    s.taskId,
            slotStart: slot.start,
            slotEnd:   slot.end,
            reasons:   slot.reasons ?? [],
          });
        }
      }
      return {
        items,
        message: tr('circle.tasks.schedule.found', { count: data.suggestions.length, days: data.lookaheadDays }),
        _sync:   simulateSync(),
      };
    }
    // acceptSchedule: {ok, task} → friendly text.
    if (opId === 'acceptSchedule' && data?.task) {
      const t = data.task;
      const when = Number.isFinite(t.scheduledAt)
        ? new Date(t.scheduledAt).toLocaleString()
        : tr('circle.tasks.schedule.no_time');
      return {
        ok:      true,
        message: tr('circle.tasks.schedule.scheduled', { title: t.text ?? t.title ?? t.id, when }),
        task:    t,
        _sync:   simulateSync(),
      };
    }
    // (B5) — getMyCircles: {circles: [{circleId, name, kind, counts}]}
    // → chat-shell list with circle-shape rows.  Each row's label
    // surfaces counters inline so the user sees the dashboard at a
    // glance without expanding rows.
    if (opId === 'getMyCircles' && Array.isArray(data.circles)) {
      // 2026-05-24 — fold in provisionedCircles (pending entries from
      // /circle-new since boot) so the user sees feedback even though
      // the dashboard's circlesProvider doesn't auto-pick them up.
      const knownIds = new Set(data.circles.map((c) => c.circleId));
      const pendingItems = [];
      for (const [circleId, info] of provisionedCircles.entries()) {
        if (knownIds.has(circleId)) continue;   // active now (after reload)
        pendingItems.push({
          id:    circleId,
          type:  'circle',
          label: tr('circle.tasks.circles.pending_row', { name: info.name, kind: info.kind }),
          circleId,
          name:  info.name,
          kind:  info.kind,
          pending: true,
          counts: { open: 0, overdue: 0, mine: 0, awaitingApproval: 0 },
        });
      }
      if (data.circles.length === 0 && pendingItems.length === 0) {
        return {
          items:   [],
          message: tr('circle.tasks.circles.none'),
        };
      }
      let totalOpen = 0, totalOverdue = 0, totalMine = 0, totalApproval = 0;
      const items = data.circles.map((c) => {
        const cnt = c.counts ?? {};
        totalOpen     += cnt.open ?? 0;
        totalOverdue  += cnt.overdue ?? 0;
        totalMine     += cnt.mine ?? 0;
        totalApproval += cnt.awaitingApproval ?? 0;
        const stats = [
          tr('circle.tasks.circles.stat_open', { n: cnt.open ?? 0 }),
          cnt.overdue ? tr('circle.tasks.circles.stat_overdue', { n: cnt.overdue }) : null,
          cnt.mine    ? tr('circle.tasks.circles.stat_mine', { n: cnt.mine }) : null,
          cnt.awaitingApproval ? tr('circle.tasks.circles.stat_awaiting', { n: cnt.awaitingApproval }) : null,
        ].filter(Boolean).join(' · ');
        return {
          id:    c.circleId,
          type:  'circle',
          label: `${c.name} (${c.kind}) — ${stats}`,
          circleId: c.circleId,
          name:   c.name,
          kind:   c.kind,
          counts: cnt,
        };
      });
      const allItems = [...items, ...pendingItems];
      const pendingSuffix = pendingItems.length > 0
        ? ` + ${tr('circle.tasks.circles.pending', { n: pendingItems.length })}` : '';
      return {
        items: allItems,
        message: tr('circle.tasks.circles.summary', {
          n: data.circles.length, pending: pendingSuffix,
          open: totalOpen, overdue: totalOverdue, mine: totalMine, awaiting: totalApproval,
        }),
        _sync: simulateSync(),
      };
    }
    // (B3) — getCircleConfig: {circle: {...}} or {circle: null} →
    // record reply with members + paused/archived state.
    if (opId === 'getCircleConfig') {
      const circle = data.circle;
      if (!circle) {
        return {
          title:   tr('circle.tasks.config.title'),
          status:  'not-found',
          message: tr('circle.tasks.config.not_found'),
        };
      }
      // 2026-05-24 — DON'T inline members[] here.  The record renderer
      // JSON-stringifies arrays of objects (unreadable).  Use the
      // separate /circle-members list reply (see listCircleMembers below).
      return {
        title:       tr('circle.tasks.config.title'),
        circleId:      circle.circleId,
        name:        circle.name ?? circle.circleId,
        kind:        circle.kind ?? 'household',
        memberCount: Array.isArray(circle.members) ? circle.members.length : 0,
        paused:      !!circle.paused,
        archived:    !!circle.archived,
        hint:        tr('circle.tasks.config.members_hint'),
      };
    }
    // 2026-05-24 — listCircleMembers (derived from getCircleConfig): list
    // reply with one row per member, role surfaced inline.
    if (opId === 'listCircleMembers') {
      const circle = data?.circle;
      if (!circle || !Array.isArray(circle.members)) {
        return { items: [], message: tr('circle.tasks.config.members_none') };
      }
      return {
        items: circle.members.map((m) => ({
          id:    m.webid,
          type:  'member',
          webid: m.webid,
          label: `${memberShown(m, tr)} (${m.role ?? 'member'})`,   // their name or handle, else "someone" — never the key
          role:  m.role ?? 'member',
        })),
        message: tr('circle.tasks.config.members_count', { count: circle.members.length, circle: circle.name ?? circle.circleId }),
        _sync: simulateSync(),
      };
    }
    // pauseCircle / unpauseCircle / archiveCircle / unarchiveCircle:
    // real returns {ok, paused?, archived?} → friendly text reply.
    if (opId === 'pauseCircle' && data.ok) {
      return {
        ok: true,
        message: data.paused
          ? tr('circle.tasks.state.paused')
          : tr('circle.tasks.state.not_paused'),
        _sync: simulateSync(),
      };
    }
    if (opId === 'unpauseCircle' && data.ok) {
      return {
        ok: true,
        message: data.paused
          ? tr('circle.tasks.state.still_paused')
          : tr('circle.tasks.state.resumed'),
        _sync: simulateSync(),
      };
    }
    if (opId === 'archiveCircle' && data.ok) {
      return {
        ok: true,
        message: data.archived
          ? tr('circle.tasks.state.archived')
          : tr('circle.tasks.state.not_archived'),
        _sync: simulateSync(),
      };
    }
    if (opId === 'unarchiveCircle' && data.ok) {
      return {
        ok: true,
        message: data.archived
          ? tr('circle.tasks.state.still_archived')
          : tr('circle.tasks.state.unarchived'),
        _sync: simulateSync(),
      };
    }
    // provisionMyCircle: real returns {circle: {...}} (or similar) →
    // adapt to mock-era {ok, message, circleId}.  2026-05-24: also
    // track newly-provisioned circles in provisionedCircles so /circles
    // shows them as pending entries (substrate doesn't auto-bind
    // a CircleState; needs reload + multi-circle topology).
    if (opId === 'provisionMyCircle') {
      const circleId = data.circleId ?? data.circle?.circleId ?? data.id ?? null;
      if (circleId && !provisionedCircles.has(circleId)) {
        provisionedCircles.set(circleId, {
          name: data.circle?.name ?? data.name ?? circleId,
          kind: data.circle?.kind ?? data.kind ?? 'household',
          provisionedAt: Date.now(),
        });
      }
      return {
        ok:      true,
        message: tr('circle.tasks.state.provisioned', { circle: circleId ?? '?' }),
        circleId,
        circle:    data.circle ?? data,
        _sync:   simulateSync(),
      };
    }
    // Default: pass through.
    return data;
  }

  /**
   * Bridge real pinboard reply shapes → basis's chat-shell
   * expectations.  Mock-era shapes the chat renderer was built
   * against:
   *   postRequest     → {ok, message, itemId, _sync}
   *   listFeed/Open   → {items: [{id, label, state, ...}], _sync}
   *   getMyProfile    → {title, handle, displayName, circle, ...}
   */
  function adaptPinboardReply(opId, data, args, tr = defaultTr) {
    if (data == null) return null;
    if (data.ok === false || data.error)  {
      // Pass through error envelopes; basis dispatch handles them. The typed `reason` goes along (the join wizard reads
      // 'handle-taken' from it), and `bot`: a name a bot of the person's circles goes by, said in its own words.
      return data.ok === false ? data : { ok: false, error: data.error, ...(typeof data.reason === 'string' ? { reason: data.reason } : {}), ...(data.bot === true ? { bot: true } : {}) };
    }

    // postRequest: {requestId, claims} → {ok, message, itemId, _sync}
    if (opId === 'postRequest' && data.requestId) {
      const text = args?.text ?? tr('circle.noticeboard.untitled');
      return {
        ok:      true,
        message: tr('circle.noticeboard.posted_text', { text }),
        itemId:  data.requestId,
        request: data,                       // preserve full shape
        _sync:   simulateSync(),
      };
    }
    // listFeed / listOpenRequests / listMyRequests / getBulletin: items[] of
    // {id, text, ...} → add a `label` alias on each row + add _sync
    // envelope so the chat shell's renderer picks up the standard
    // chat shapes.
    if ((opId === 'listFeed' || opId === 'listOpenRequests' || opId === 'listMyRequests'
         || opId === 'getBulletin')
        && Array.isArray(data.items)) {
      return {
        ...data,
        items: data.items.map((p) => ({
          ...p,
          label: p.text ?? p.label ?? p.id,
          // chat-shell appliesTo gate matches on
          // `item.type`.  Pinboard posts are 'post' in the chat-shell
          // vocabulary (mockManifests respondToItem + markReturned
          // both gate `type: 'post'`).  Substrate item.type carries
          // the canonical 'request'|'offer'|'report' taxonomy, so we
          // map them all to chat-shell 'post' here.
          type:  'post', postType: p.type,   // the stored type stays beside it: the board's badge reads it (noticeboardIntentOf)
          // Chat-shell convention: `state: open|done`.  Pinboard posts
          // are "open" while addedBy is set + not closed; "done"
          // when there's a `closedAt`.
          state: p.closedAt ? 'done' : 'open',
          // F1 5.3d — surface the post's target groupId at the top
          // level so `circleScope.itemCircleId` (which reads
          // `item.groupId`, not `item.source.targets[]`) can match
          // the active circle.  Posts created in basis carry
          // `source.targets: [{kind:'group', groupId: '<circleId>'}]`
          // (set in the postRequest adapter above when a circle is
          // active).  Pre-existing posts without targets keep
          // `groupId: undefined`, which `keepForCircle` treats as
          // "no hint, trust upstream" — so unscoped reads still see
          // them.
          groupId: p.groupId ?? groupIdFromTargets(p),
        })),
        _sync: simulateSync(),
      };
    }
    // getMyProfile: real returns {entry: {handle, displayName, ...}|null}
    // → adapt to {title, handle, displayName, circle}.
    if (opId === 'getPinboardProfile') {
      const e = data.entry ?? {};
      return {
        title:       tr('circle.noticeboard.profile_title'),
        handle:      e.handle ?? null,
        displayName: e.displayName ?? null,
        circle:       pinboardGroup ?? null,   // a group the host named; none by default (pinboardHomeGroup.js)
      };
    }
    // setHolidayMode: real returns {holidayMode: bool} → friendly text.
    if (opId === 'setHolidayMode' && typeof data.holidayMode === 'boolean') {
      return {
        ok: true,
        message: data.holidayMode
          ? tr('circle.holiday.on')
          : tr('circle.holiday.off'),
        holidayMode: data.holidayMode,
      };
    }
    // getHolidayMode: real returns {holidayMode: bool} → record reply.
    if (opId === 'getHolidayMode' && typeof data.holidayMode === 'boolean') {
      return {
        title:       tr('circle.availability.holiday'),
        holidayMode: data.holidayMode,
        status:      data.holidayMode ? 'on' : 'off',
      };
    }
    // listContacts: real returns {contacts: [...]} → chat-shell {items: [...]}.
    // Each contact carries {webid, displayName?, handle?, trustLevel?, tags?, ...};
    // surface displayName || handle || webid as the label.  Pinboard
    // persists trustLevel in Dutch ('bekend'/'vertrouwd'); we translate
    // to EN for the chat surface.
    const TRUST_NL_TO_EN = { bekend: 'known', vertrouwd: 'trusted' };
    if (opId === 'listContacts' && Array.isArray(data.contacts)) {
      return {
        // The book's own rows, under the name both shells' Contacten roster reads (`pinboardContactToRow` was
        // written for this shape: displayName, the Dutch trust words). Until 2026-09-18 only the chat-shell
        // `items` below were returned, so a person added from a card — the seeded contact included — was in
        // the book and on no screen: the roster read `contacts`, found nothing, and said "No contacts yet".
        contacts: data.contacts,
        items: data.contacts.map((c) => ({
          id:          contactIdOf(c.webid, c.persona),   // whose contact too: an act on the row is about that one
          type:        'contact',
          webid:       c.webid,
          label:       c.displayName ?? c.handle ?? c.webid,
          handle:      c.handle ?? null,
          trustLevel:  c.trustLevel ? (TRUST_NL_TO_EN[c.trustLevel] ?? c.trustLevel) : null,
          tags:        c.tags ?? [],
          // 2026-05-27 — surface the contact's NKN peer address (set
          // by addContactFromQr from the scanned card) so the [DM]
          // button can target the right NKN destination instead of
          // the contact's stableId/webid.  ListItemRow forwards this
          // to buttonSpecials.startDm.
          peerAddr:    c.peerAddr ?? null,
          personKey:   c.personKey ?? null,   // what a direct message to them is sealed to
          pairCircleId: c.pairCircleId ?? null,   // the pair roster, once it exists (the row says "verbonden")
        })),
        _sync: simulateSync(),
      };
    }
    // addContact / setContactTrust / setContactTags: real returns
    // {contact} → friendly text reply.
    if ((opId === 'addContact' || opId === 'setContactTrust' || opId === 'setContactTags')
        && data.contact) {
      const c = data.contact;
      const who = c.displayName ?? c.handle ?? c.webid;
      const trustEn = c.trustLevel
        ? (TRUST_NL_TO_EN[c.trustLevel] ?? c.trustLevel) : null;
      // the trust level in the person's words (the book stores the Dutch codes `bekend` / `vertrouwd`)
      const trustSaid = c.trustLevel && TRUST_NL_TO_EN[c.trustLevel] ? tr(`circle.contacts.trust.${c.trustLevel}`) : (c.trustLevel ?? null);
      const msg = opId === 'addContact'
        ? tr('circle.contacts.added_named', { name: who })
        : opId === 'setContactTrust'
          ? tr('circle.contacts.trust_updated', { name: who, level: trustSaid ?? tr('circle.contacts.trust_cleared') })
          : `✓ Tags updated for ${who}: ${(c.tags ?? []).join(', ') || '(none)'}`;
      return {
        ok: true, message: msg, contact: { ...c, trustLevel: trustEn }, _sync: simulateSync(),
      };
    }
    // getContactShareQr: real returns {payload: 'onderling-contact://...'}
    // → record reply with the URL spelt out (user can paste into any
    // QR generator).  Canvas-rendered QR image is a follow-up.
    if (opId === 'getContactShareQr' && data.payload) {
      return {
        title:    tr('circle.contacts.share_title'),
        trust:    args?.trustOffer ?? args?.trust ?? 'bekend',
        payload:  data.payload,
        // Where the card says this person can be found — surfaced so the person sees what they hand out.
        ...(Array.isArray(data.relays) ? { relays: data.relays } : {}),
        message:  tr('circle.contacts.share_hint'),
      };
    }
    // listGroupMembers: {groupId, members: []} → chat-shell list.
    // Each member carries webid/handle/displayName/role from MemberMap.
    if (opId === 'listGroupMembers' && Array.isArray(data.members)) {
      return {
        // Preserve the RAW roster alongside the chat projection so programmatic
        // consumers (the admin panel roster, the mandate WIE picker) read the
        // full-fidelity `members` (webid/role/displayName/sealingPublicKey/…),
        // while the chat-shell list renderer reads the projected `items`. Dropping
        // `members` here silently emptied every non-chat roster consumer even
        // after the trail-derived roster (B1) started returning members.
        groupId: data.groupId,
        members: data.members,
        ...(Array.isArray(data.bound) ? { bound: data.bound } : {}),   // every address the fold ever bound (the ask-back's read)
        // The chat-shell item (shape 2) is now a PROJECTION of the ONE canonical
        // Member (kring-host), not a hand-reshape: `memberToChatItem(memberFrom(row))`.
        // Identity 5B/C — the recorded per-circle address rides through
        // `memberToChatItem` (additive; absent for pre-substrate members).
        items: data.members.map((m) => memberToChatItem(memberFrom(m))),
        _sync: simulateSync(),
      };
    }
    // getGroupRules: real returns {rules: <rules-item> | null}
    // where the item carries the structured rules under
    // source.rules (an object with rulesText + accessPolicy +
    // leavePolicy + conflictPolicy + tags etc, as written by C1).
    if (opId === 'getGroupRules') {
      if (!data || data.error) {
        return {
          title:   tr('circle.rules.title'),
          status:  'no-rules-set',
          message: tr('circle.rules.none'),
        };
      }
      const item = data.rules ?? data.item ?? data;
      // 2026-05-24 fix — when the circle was created without freeform
      // rulesText (user left the textarea blank in C1), the structured
      // rules object exists but has no `rulesText` field.  Synthesize
      // a human-readable summary from the structured fields instead of
      // emitting "shape unknown".
      const rulesObj = item?.source?.rules ?? null;
      let rulesText = rulesObj?.rulesText
        ?? item?.source?.text
        ?? item?.text
        ?? null;
      if (!rulesText && rulesObj) {
        const parts = [];
        // THE AGREEMENTS FIRST, and the rest of the question set that `circleRules.js` actually
        // defines. This summary used to list the POLICY fields only — access, leave, conflict — and
        // silently dropped `agreements`, `admission`, `leaving` and `responsibility`. The agreements
        // are the part a person reads, and the part a joiner is asked to ACCEPT, so a rules document
        // that answers without them answers with the machinery and not the meaning (F-014).
        const field = (name, value) => `${tr(`circle.rules.field.${name}`)}: ${value}`;
        if (rulesObj.purpose)        parts.push(field('purpose', rulesObj.purpose));
        if (rulesObj.agreements)     parts.push(field('agreements', rulesObj.agreements));
        if (rulesObj.admission)      parts.push(field('admission', rulesObj.admission));
        if (rulesObj.leaving)        parts.push(field('leaving', rulesObj.leaving));
        if (rulesObj.responsibility) parts.push(field('responsibility', rulesObj.responsibility));
        if (rulesObj.conflict)       parts.push(field('conflict', rulesObj.conflict));
        if (rulesObj.accessPolicy)   parts.push(field('access', rulesObj.accessPolicy));
        if (rulesObj.leavePolicy)    parts.push(field('leave_policy', rulesObj.leavePolicy));
        if (rulesObj.conflictPolicy) parts.push(field('conflict_policy', rulesObj.conflictPolicy));
        if (Array.isArray(rulesObj.tags) && rulesObj.tags.length) {
          parts.push(field('tags', rulesObj.tags.join(', ')));
        }
        rulesText = parts.length > 0
          ? parts.join('\n')
          : tr('circle.rules.defaults_apply');
      }
      if (!rulesText) {
        rulesText = tr('circle.rules.none_set');
      }
      return {
        title:   tr('circle.rules.title'),
        groupId: item?.source?.groupId ?? args?.groupId ?? '(unknown)',
        rules:   rulesText,
        addedAt: item?.addedAt ? new Date(item.addedAt).toISOString() : null,
        // The STRUCTURED document alongside the rendered text — additive, so every consumer reading
        // `rules` keeps working, and anything that needs a field rather than a paragraph (a joiner
        // being asked to accept, a screen showing one section) can reach it without re-parsing prose.
        ...(rulesObj ? { doc: rulesObj, version: item?.source?.version ?? rulesObj.version ?? null } : {}),
      };
    }
    // leaveGroup: real returns {ok} or {error}. Confirm-gated
    // above; when invoked for real, friendly text.
    if (opId === 'leaveGroup' && data.ok) {
      // Forget the left circle's no-pod sync peers (stops stale-peer boot HI-pings).
      clearCirclePeers(circleArg(args)).catch(() => {});
      return {
        ok: true,
        message: tr('circle.groups.left'),
        _sync: simulateSync(),
      };
    }
    // Default: pass through.
    return data;
  }

  return { adaptTasksReply, adaptPinboardReply };
}
