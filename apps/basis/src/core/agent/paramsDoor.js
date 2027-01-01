/**
 * The door's branch for the parameter register (#36): the `params` app's ops as `callSkillOnce` reaches them, moved
 * here from realAgent.js as it stood (a move, no change of behaviour). The `paramsManifest` is the CONTRACT that gates
 * it: only its declared ops dispatch; `set-param` is the ONE kind-gated write (refuses kind:internal + unknown).
 *
 * What it needs is HANDED IN as four holders, never kept at module level: several agents share one process in tests
 * and on the box (invariant 6), so each agent makes its own door.
 * - `register`: the agent's params service and the shells that paint (`appearanceListeners`).
 * - `restore`: the settings-restore flow's context (`ctx`, which this door writes) and the settings data source.
 * - `late`: the hooks the agent binds after this door is made (`historyMirrorSync`, `viewLanesSync`), read at each
 *   call through the holder, never copied.
 * - `host`: the agent's `opts`, `chatId` and secure agent `sa`, its outer `callSkill` and `resolveCircleId`.
 *
 * The returned function always answers: the door returns what it returns.
 */
import { paramsManifest } from '../../v2/paramsManifest.js';
import { probeSettingsMediumDetailed, computeSettingsConflicts, SETTINGS_SHARED_PROBE_PATH } from '../../v2/settingsRestoreGate.js';
import { setAppearance, APPEARANCE_OP, APPEARANCE_PARAM_KEYS } from '../../v2/appearance.js';
import { makeAgentTrailEntry } from '../../eventLog.js';
import { HISTORY_MIRROR_PARAM_KEY } from '../../v2/historyMirror.js';
import { ownRetentionMs, OWN_KEEP_WEEKS_KEY } from '../../ownActions.js';
import { KEEP_DAYS_KEY, roomRetentionMs } from '../../v2/nearbyKept.js';
import { TRANSPORT_MODES } from '../../v2/circleSettingsControls.js';

export function createParamsDoor({ register, restore, late, host }) {
  return async function paramsDoor(opId, args) {
    const { service: paramsService, appearanceListeners } = register;
    const { ctx: settingsRestoreCtx, dataSource: settingsDataSource } = restore;
    const { opts, chatId, sa, callSkill, resolveCircleId } = host;
    // #36 — the register's read/write surface, routed to paramsService. The `paramsManifest` is the CONTRACT
    // that gates it: only its declared ops (set-param / get-param / list-user-params) dispatch; `set-param`
    // is the ONE kind-gated write (refuses kind:internal + unknown). circleId carried for circle-scoped
    // params (persistence wired when a circle param lands).
    if (!paramsManifest.operations.some((o) => o.id === opId)) return { ok: false, error: 'unknown-op', app: 'params', op: opId };
    // ── The settings-restore ops (#44's choices as DECLARED ops — the restore-settings flow's steps). ──
    if (opId === 'restore-probe') {
      const ctx = settingsRestoreCtx;
      if (!ctx.medium) return { ok: true, outcome: 'no-medium' };
      const { status, value: podBlob } = await probeSettingsMediumDetailed(ctx.medium);
      if (status === 'undecryptable') return { ok: true, outcome: 'undecryptable' };
      if (status === 'transport') return { ok: true, outcome: 'transport' };
      // openable | missing → safe. When the boot already attached, ITS capture is the honest diff —
      // post-attach the hydrate cycle has reconciled the blob, so a recompute would read the
      // already-adopted values and claim 'clean' (the hydrate-adoption bug this flow now repairs:
      // the register holds the POD's value before the user chose, so BOTH merge choices below are
      // real writes). A fresh attach (the boot held) computes the diff first, then attaches.
      if (!ctx.attached) {
        let conflicts = [];
        try {
          let localBlob = await settingsDataSource.read(SETTINGS_SHARED_PROBE_PATH);
          if (typeof localBlob === 'string') { try { localBlob = JSON.parse(localBlob); } catch { localBlob = null; } }
          let pod = podBlob;
          if (typeof pod === 'string') { try { pod = JSON.parse(pod); } catch { pod = null; } }
          conflicts = computeSettingsConflicts(localBlob, pod);
        } catch { /* no local blob → no conflicts */ }
        await settingsDataSource.attachInner(ctx.medium);
        ctx.attached = true;
        ctx.conflicts = conflicts;
      }
      return ctx.conflicts.length
        ? { ok: true, outcome: 'conflicts', conflicts: ctx.conflicts }
        : { ok: true, outcome: 'clean' };
    }
    if (opId === 'restore-merge') {
      const choices = args?.choices && typeof args.choices === 'object' ? args.choices : null;
      if (!choices) return { ok: false, outcome: 'error', error: 'choices-required' };
      // BOTH choices are real writes (the hydrate-adoption fix): by merge time the live register
      // already holds the POD's value — hydrate adopted it before the user chose — so 'mine' must
      // write the local value BACK, not merely do nothing. Found by this migration, 2026-08-13.
      const applied = [];
      for (const [key, decision] of Object.entries(choices)) {
        const c = settingsRestoreCtx.conflicts.find((x) => x.key === key);
        if (!c) continue;
        const value = decision === 'theirs' ? c.theirs : decision === 'mine' ? c.mine : undefined;
        if (value === undefined) continue;
        const r = await paramsService.callSkill('set-param', { key, value }, { circleId: null });
        if (r?.ok !== false) applied.push(key);
      }
      settingsRestoreCtx.conflicts = settingsRestoreCtx.conflicts.filter((c) => !applied.includes(c.key));
      return { ok: true, applied };
    }
    if (opId === 'restore-resolve-mismatch') {
      const choice = args?.choice;
      if (choice === 'local') return { ok: true, choice };   // the default: stay held, write nothing
      if (choice === 'phrase') return { ok: true, choice };  // the shell routes to the recovery wizard
      if (choice === 'overwrite') {
        if (!settingsRestoreCtx.medium) return { ok: false, outcome: 'error', error: 'no-medium' };
        await settingsDataSource.attachInner(settingsRestoreCtx.medium);
        settingsRestoreCtx.attached = true;
        return { ok: true, choice };
      }
      return { ok: false, outcome: 'error', error: 'unknown-choice' };
    }
    // How the app looks: checked against its choices, then set through the ONE kind-gated write (its trail with it).
    if (opId === APPEARANCE_OP) {
      return setAppearance(args ?? {}, {
        get: (key) => paramsService.register.valueOf(key),
        set: (key, value) => callSkill('params', 'set-param', { key, value }),
      });
    }
    const paramsResult = await paramsService.callSkill(opId, args ?? {}, { circleId: resolveCircleId(args) });
    // the look applies LIVE too, whoever set it: the shell that paints is told, and reads the register again
    if (opId === 'set-param' && paramsResult?.ok !== false && APPEARANCE_PARAM_KEYS.includes(args?.key)) {
      for (const fn of appearanceListeners) { try { fn(); } catch { /* a shell that cannot paint: the register holds the value */ } }
    }
    // A successful set-param is a SETTINGS-CHANGE on the trail (the whitelisted shape: the param
    // KEY as the target pointer, never its value). Owner-attributed — recording is not display;
    // the card only ever shows a trail whose actor the viewer explicitly opened.
    if (opId === 'set-param' && paramsResult?.ok !== false && opts.deviceLog) {
      const entry = makeAgentTrailEntry({
        actor: chatId?.pubKey ?? 'owner', op: 'set-param', kind: 'settings-change',
        target: { kind: 'param', ref: typeof args?.key === 'string' ? args.key : null },
        via: 'owner', outcome: 'ok',
      });
      if (entry) opts.deviceLog.append(entry);
    }
    // The history-mirror switch flips LIVE: reconcile the running sink with the new value now,
    // not on the next boot (on = start following + hydrate a fresh log; off = final flush + stop).
    if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === HISTORY_MIRROR_PARAM_KEY) {
      late.historyMirrorSync?.();
      late.viewLanesSync?.();   // view lanes ride the same switch: off stops them, on resumes granted ones
    }
    // The transport mode applies LIVE too — the register is the one home, this hook the one
    // application point (shells and builtins just set-param).
    // the kept Nearby conversations' window applies LIVE (a shortened one drops at once)
    // the person's own acts: their window applies LIVE too (a shortened one drops at once)
    if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === OWN_KEEP_WEEKS_KEY) {
      try { opts.deviceLog?.setRetention?.({ own: ownRetentionMs(args.value) }); } catch { /* the register still holds the value */ }
    }
    if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === KEEP_DAYS_KEY) {
      try { opts.deviceLog?.setRetention?.({ room: roomRetentionMs(args.value) }); } catch { /* the register still holds the value */ }
    }
    if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === 'transport.mode'
        && TRANSPORT_MODES.includes(args?.value)) {
      try { sa.setTransportMode?.(args.value); } catch { /* the register still holds the value */ }
    }
    return paramsResult;
  };
}
