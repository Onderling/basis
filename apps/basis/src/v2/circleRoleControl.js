/**
 * basis v2 — making someone an admin, and stepping back again (web ≡ mobile).
 *
 * The op has existed and worked for a while; what did not exist was any way for a person to reach it.
 * `setMemberRole` declares no slash command, so until this control the ONLY route to it was asking the
 * assistant in words — no deterministic path at all, on either shell. This module is the decision half
 * of that control: given the roster rows a panel already holds, it says whether to offer the change on
 * a row, which way it goes, and — the part that matters — WHAT WILL HAPPEN if it is taken.
 *
 * ── Why the consequence is computed here and not in the panel ─────────────────────────────────────────
 * Since the roster fold answers a step-down that would empty the admin set by HANDING OVER — appointing
 * a caretaker from whoever is left — rather than by refusing it, "make this admin a member again" is two
 * quite different acts wearing one button:
 *
 *   plain        another admin remains; the circle carries on with one fewer.
 *   handover     this is the last admin. After it nobody is running the circle, so it passes to one of
 *                the other members. WHICH one is derived from the log — the fold seeds the choice with
 *                the statement that emptied the set — so a shell must never try to name them. Saying
 *                "it passes to someone else" is honest; naming a person a second computation guessed
 *                at is how two devices end up telling one circle two different stories.
 *   no-one-else  the last admin is also the only member. There is nobody to hand to, so the fold keeps
 *                the demotion from standing at all (`rosterFold`, the last-admin rule). The person is
 *                told that instead of being told about a handover that cannot happen.
 *
 * A shell that worked this out for itself would be a second answer to "who runs this circle", and the
 * two would drift — which is the whole reason `memberAdminStatus` next door exists. So the panels paint
 * what this returns and decide nothing.
 *
 * ── Admin-only ────────────────────────────────────────────────────────────────────────────────────────
 * The op refuses a non-admin and the fold refuses it again on every device, so this is a convenience,
 * not a gate (the enforceability test: a different app version gets nothing from skipping it). It is
 * still deny-by-default here — an unknown viewer, or a viewer this roster does not show as an admin,
 * gets no control — because painting an action a person cannot take is its own kind of lie.
 *
 * Pure: roster rows in, a decision out. No I/O, no DOM, no clock.
 */

// The manifest is the source of truth for surfaces (invariant 4), including the confirm this control
// must honour: `setMemberRole` declares `ui.confirm`, and its severity is read from there rather than
// restated per shell. Through basis's ONE door onto pinboard's manifest (`mockPinboardManifest` is a
// re-export of the real one under its historical name) — a second relative path to the same file from
// the same app is a reference living twice.
import { mockPinboardManifest as pinboardManifest } from '../core/manifests/mockManifests.js';
import { confirmRequestForOp } from './confirmGate.js';
import { translatorOr } from '../locales/translatorOr.js';
import { memberRefOf as refOf } from './memberRef.js';
import { isCircleAdminRole } from '@onderling/core';

/** The op this control drives, and its declaration. */
const SET_MEMBER_ROLE = 'setMemberRole';
const SET_MEMBER_ROLE_OP = (pinboardManifest.operations ?? []).find((o) => o?.id === SET_MEMBER_ROLE) ?? null;
const REMOVE_MEMBER_OP = (pinboardManifest.operations ?? []).find((o) => o?.id === 'removeMember') ?? null;

/**
 * Every locale key this control can ask for, flat, so the label-key fitness check can walk it and a
 * renamed key fails CI instead of rendering its own name at a person.
 */
export const ROLE_CONTROL_KEYS = Object.freeze({
  make_admin:          'circle.admin.make_admin',
  make_member:         'circle.admin.make_member',
  confirm_promote:     'circle.admin.role_confirm.promote',
  confirm_demote:      'circle.admin.role_confirm.demote',
  confirm_handover:    'circle.admin.role_confirm.handover',
  confirm_no_one_else: 'circle.admin.role_confirm.no_one_else',
  handover_let_app_choose: 'circle.admin.handover.let_app_choose',
  handover_appoint_first:  'circle.admin.handover.appoint_first',
  notice_promoted:     'circle.admin.role_notice.promoted',
  notice_demoted:      'circle.admin.role_notice.demoted',
  notice_handed_over:  'circle.admin.role_notice.handed_over',
  notice_no_one_else:  'circle.admin.role_notice.no_one_else',
  notice_forwarded:    'circle.admin.role_notice.forwarded',
  notice_forwarded_held: 'circle.admin.role_notice.forwarded_held',
  notice_waiting_catch_up: 'circle.admin.role_notice.waiting_catch_up',
  refused:             'circle.admin.refused',
  outbox_over_day:     'circle.admin.outbox.over_day',
  outbox_unsent:       'circle.admin.outbox.unsent',
  outbox_maybe_lost:   'circle.admin.outbox.maybe_lost',
  founder_stays:       'circle.admin.founder_stays',
  no_one_to_take_over: 'circle.admin.no_one_to_take_over',
});

/** The roster row's identity, in the order the roster shapes carry it (same reading as `caretakerNotice`). */
// the admin-only gates' own predicate: the panel offers an act exactly where the handler takes it
const isAdminRow = (row) => isCircleAdminRole(row?.role);
const FOUNDER_STAYS_KEY = ROLE_CONTROL_KEYS.founder_stays;
const rows = (members) => (Array.isArray(members) ? members.filter((m) => m && typeof m === 'object') : []);

/**
 * @typedef {object} RoleControl
 * @property {'admin'|'member'} role         the role the change moves this member TO (the op's `role` arg)
 * @property {string}           labelKey     the button's label
 * @property {string}           confirmKey   what the confirm says will happen
 * @property {string}           noticeKey    what the panel says afterwards
 * @property {'plain'|'handover'|'no-one-else'} consequence
 * @property {boolean}          disabled     greyed: the change cannot stand (the last admin, alone)
 * @property {string}           [reasonKey]  why it is greyed
 */

/**
 * The role change this viewer may offer on this roster row, or `null` for none.
 *
 * @param {object}        a
 * @param {Array<object>} a.members  the circle's roster rows (`listGroupMembers`, raw)
 * @param {object}        a.member   the row the control would sit on
 * @param {string}        a.myRef    the viewer's own ref (their webid)
 * @returns {RoleControl|null}
 */
export function roleControlFor({ members, member, myRef } = {}) {
  const list = rows(members);
  const targetRef = refOf(member);
  if (!targetRef) return null;                       // nothing to name in the op's `memberWebid`
  if (typeof myRef !== 'string' || !myRef) return null;   // unknown viewer ⇒ no control (deny-by-default)
  const me = list.find((m) => refOf(m) === myRef);
  if (!isAdminRow(me)) return null;                  // only an admin is offered the change
  // Read the role off the ROSTER row, not off the object handed in: the roster is the one list every
  // other answer here is counted from, and a caller holding a stale copy of a row must not be able to
  // get a different decision than the list it is looking at.
  const target = list.find((m) => refOf(m) === targetRef);
  if (!target) return null;                          // not in this circle ⇒ no role here to change

  if (!isAdminRow(target)) {
    return {
      role: 'admin',
      labelKey:   ROLE_CONTROL_KEYS.make_admin,
      confirmKey: ROLE_CONTROL_KEYS.confirm_promote,
      noticeKey:  ROLE_CONTROL_KEYS.notice_promoted,
      consequence: 'plain',
      disabled: false,
    };
  }

  // Stepping an admin back down. Whether that is an ordinary demotion, a handover, or something the
  // fold will not let stand is the whole of what the person needs told before they take it.
  const admins = list.filter(isAdminRow);
  const someoneElse = list.some((m) => refOf(m) && refOf(m) !== targetRef);
  const consequence = admins.length > 1 ? 'plain' : (someoneElse ? 'handover' : 'no-one-else');
  const CONFIRM = {
    plain: ROLE_CONTROL_KEYS.confirm_demote,
    handover: ROLE_CONTROL_KEYS.confirm_handover,
    'no-one-else': ROLE_CONTROL_KEYS.confirm_no_one_else,
  };
  const NOTICE = {
    plain: ROLE_CONTROL_KEYS.notice_demoted,
    handover: ROLE_CONTROL_KEYS.notice_handed_over,
    'no-one-else': ROLE_CONTROL_KEYS.notice_no_one_else,
  };
  return {
    role: 'member',
    labelKey:   ROLE_CONTROL_KEYS.make_member,
    confirmKey: CONFIRM[consequence],
    noticeKey:  NOTICE[consequence],
    consequence,
    // the last admin alone in the circle: the fold keeps the demotion from standing, so the control paints greyed with
    // the reason — a control that would fail closed is never painted as available
    disabled: consequence === 'no-one-else',
    ...(consequence === 'no-one-else' ? { reasonKey: ROLE_CONTROL_KEYS.no_one_to_take_over } : {}),
  };
}

/**
 * The confirmation to put in front of the person before the change is dispatched — the manifest's own
 * confirm declaration for `setMemberRole` (invariant 4: the severity is declared there, not per shell),
 * carrying the consequence THIS change has rather than a message that cannot know which one it is.
 * The shells hold only the presenter (web dialog · RN Alert).
 *
 * @param {object}      a
 * @param {RoleControl} a.control
 * @param {string}      [a.name]  the member's display name, for the message
 * @param {Function}    a.t
 * @returns {import('./confirmGate.js').ConfirmRequest|null}
 */
export function roleChangeConfirm({ control, name, t } = {}) {
  if (!control) return null;
  const tr = translatorOr(t, 'circleRoleControl.js');
  const request = confirmRequestForOp(SET_MEMBER_ROLE_OP, { t: tr, message: tr(control.confirmKey, { name }) });
  // THE LAST ADMIN CHOOSES (Frits 2026-11-10: notified, "maybe appoint someone, or let the app choose"): the handover's
  // two buttons say the two ways. Accept steps down now and the circle passes to a member chosen from the log; the
  // other closes the question so the admin can make someone admin on their row first.
  if (request && control.consequence === 'handover') {
    return { ...request, acceptLabel: tr(ROLE_CONTROL_KEYS.handover_let_app_choose), cancelLabel: tr(ROLE_CONTROL_KEYS.handover_appoint_first) };
  }
  return request;
}

/**
 * The confirm in front of REMOVING a member — the removeMember op's own `ui.confirm` declaration, worded with who it
 * is ("Tester B uit deze kring verwijderen?"). The same gate making someone an admin passes through.
 *
 * @param {{ name: string, t: Function }} a
 */
export function removeMemberConfirm({ name, t } = {}) {
  const tr = translatorOr(t, 'circleRoleControl.js');
  return confirmRequestForOp(REMOVE_MEMBER_OP, { t: tr, message: tr('circle.admin.remove_member_confirm', { name }) });
}

/**
 * What the panel says once the change was asked for. A device that is not the person's main device does not sign
 * the change itself: it hands it to the main device, which signs it — so "is now an admin" would be said too early.
 * `held`: the main device is offline and the change waits for it.
 *
 * @param {object|null} r        `setMemberRole`'s result
 * @param {RoleControl} control
 * @returns {{key: string}}
 */
export function roleChangeNoticeWords(r, control) {
  if (!r || r.error || r.ok === false) return { key: ROLE_CONTROL_KEYS.refused };
  // this device just became the main device and is first catching up with the circle
  if (r.waitingCatchUp) return { key: ROLE_CONTROL_KEYS.notice_waiting_catch_up };
  if (r.forwarded) return { key: r.held ? ROLE_CONTROL_KEYS.notice_forwarded_held : ROLE_CONTROL_KEYS.notice_forwarded };
  return { key: control?.noticeKey ?? ROLE_CONTROL_KEYS.refused };
}

/**
 * The admin panel's one line about changes this device handed the main device (`ownSpineOutbox`'s counts). Given up on
 * wins over waiting: once the window has passed the change will not land, and the person must not think it still might.
 *
 * @param {{waiting?: number, overDay?: number, unsent?: number, maybeLost?: number}|null} status
 * @returns {{key: string, params: {count: number}}|null}
 */
export function ownSpineOutboxLine(status) {
  const unsent = Number(status?.unsent) || 0;
  const overDay = Number(status?.overDay) || 0;
  const maybeLost = Number(status?.maybeLost) || 0;
  // this device became the main device while changes it had handed the previous one were never confirmed: nobody can
  // sign them now, and whether they landed cannot be told — the person checks
  if (maybeLost > 0) return { key: ROLE_CONTROL_KEYS.outbox_maybe_lost, params: { count: maybeLost } };
  if (unsent > 0) return { key: ROLE_CONTROL_KEYS.outbox_unsent, params: { count: unsent } };
  if (overDay > 0) return { key: ROLE_CONTROL_KEYS.outbox_over_day, params: { count: overDay } };
  return null;
}

/** The sentence a greyed admin-only action says (one general key, shared with the ⋯ menu's admin-only entries). */
const ADMIN_ONLY_KEY = 'circle.op.admin_only';

/**
 * What the admin panel's per-row action is for THIS viewer — the same viewer reading `roleControlFor` uses.
 *
 * The gate is the skill (`removeMember` refuses a member); this only makes the panel say what the gate will answer:
 *   · an admin: `remove`, enabled;
 *   · a member, someone else's row (the admin's included): `remove`, GREYED with the reason — never hidden;
 *   · a member, their OWN row: `leave` — leaving is a member's own act, not a removal — enabled, labelled "Leave circle";
 *   · a viewer the roster does not know yet: greyed (fail closed until it answers).
 *
 * @param {object} a  `{ members, member, myRef }` as for `roleControlFor`
 * @returns {{kind: 'remove'|'leave', disabled: boolean, reasonKey?: string, labelKey: string}}
 */
export function removeControlFor({ members, member, myRef } = {}) {
  const list = rows(members);
  const targetRef = refOf(member);
  const REMOVE = { kind: 'remove', labelKey: 'circle.admin.remove' };
  const greyed = { ...REMOVE, disabled: true, reasonKey: ADMIN_ONLY_KEY };
  if (typeof myRef !== 'string' || !myRef || !targetRef) return greyed;
  const me = list.find((m) => refOf(m) === myRef);
  // your own row is leaving, for an admin too (an admin used to be offered "remove" on themselves)
  if (me && targetRef === myRef) return { kind: 'leave', labelKey: 'circle.tile.menu.leave', disabled: false };
  // the circle's founder is never evicted by the roster fold, so no admin is offered a removal that cannot stand
  if (isAdminRow(me) && member?.adminVia === 'founder') return { ...REMOVE, disabled: true, reasonKey: FOUNDER_STAYS_KEY };
  if (isAdminRow(me)) return { ...REMOVE, disabled: false };
  return greyed;
}

/**
 * Whether this viewer may post the circle's announcement — `postAnnouncement` refuses a member, so the panel greys
 * Post for one (with the reason), and for a viewer the roster does not know yet.
 * @param {object} a  `{ members, myRef }`
 * @returns {{disabled: boolean, reasonKey?: string}}
 */
export function announceControlFor({ members, myRef } = {}) {
  return adminOnlyControl({ members, myRef });
}

/**
 * What this viewer's Save in Circle settings does. The circle policy travels the governance lane as an ADMIN's signed
 * statement and every device folds only admins' (`foldPolicyUpdates`), so a member's own Save would change their copy
 * and be dropped everywhere else. A member's Save is therefore a PROPOSAL ("Stel voor": the `changePolicy` governance
 * action, which an admin enacts); an admin's saves; a viewer the roster does not know yet waits, greyed (fail closed).
 * @param {object} a  `{ members, myRef }`
 * @returns {{disabled: boolean, reasonKey?: string, propose?: boolean, labelKey?: string}}
 */
export function policySaveControlFor({ members, myRef } = {}) {
  const admin = adminOnlyControl({ members, myRef });
  if (!admin.disabled) return admin;
  const known = typeof myRef === 'string' && myRef && rows(members).some((m) => refOf(m) === myRef);
  return known ? { disabled: false, propose: true, labelKey: 'circle.settings.propose' } : admin;
}

/** The one admin-only answer the panel's announcement and the settings' Save share (fail closed on an unknown viewer). */
function adminOnlyControl({ members, myRef } = {}) {
  if (typeof myRef !== 'string' || !myRef) return { disabled: true, reasonKey: ADMIN_ONLY_KEY };
  const me = rows(members).find((m) => refOf(m) === myRef);
  return isAdminRow(me) ? { disabled: false } : { disabled: true, reasonKey: ADMIN_ONLY_KEY };
}
