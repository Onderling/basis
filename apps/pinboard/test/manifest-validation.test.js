/**
 * pinboard manifest structural-invariants test.
 *
 * Asserts the DRAFT manifest validates via `@onderling/app-manifest`'s
 * `validateManifest` and conforms to the basic shape the slash + chat
 * surfaces require:
 *
 *   - validateManifest(pinboardManifest).ok === true
 *   - every op id is unique
 *   - every op declares { id, verb, surfaces.chat.hint,
 *     surfaces.slash.command }
 *   - no slash command in pinboard's set collides with household's
 *     (snapshot pinboard's set; consumer can spot-check vs household
 *     manually per the audit's collision-policy guidance).
 *
 * Per `Project Files/projects/audit-slash-coverage.md`: cross-app collision *resolution* is
 * a consumer-side host policy, but explicitly chose the
 * grammar to MINIMISE collisions at the source.  This test pins the
 * pinboard command set so the choice is auditable + regression-tested.
 */

import { describe, it, expect } from 'vitest';

import { validateManifest } from '@onderling/app-manifest';

import { pinboardManifest }     from '../manifest.js';

// Frozen snapshot of household's slash commands as of 2026-05-20
// (apps/household/manifest.js lines 59/78/96/116/134/153/171/186/222).
// If household grows new commands, that's a *new* potential collision —
// re-run this test in CI to surface it.
const HOUSEHOLD_COMMANDS = Object.freeze([
  '/add',
  '/list',
  '/done',
  '/remove',
  '/help',
  '/task',
  '/tasks',
  '/claim',
  '/register',
]);

describe('pinboard manifest — Slice D.1 structural invariants', () => {
  it('validates via @onderling/app-manifest validateManifest', () => {
    const result = validateManifest(pinboardManifest);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('every op id is unique', () => {
    const ids = pinboardManifest.operations.map((op) => op.id);
    const set = new Set(ids);
    expect(set.size).toBe(ids.length);
  });

  // Part G dissolve (2026-06-17) — every op declares { id, verb,
  // surfaces.chat.hint }.  `surfaces.slash.command` is required for
  // SLASH-callable ops; button-only ops (e.g. startDm) legitimately have
  // NO slash command — so the slash assertion is conditional on the op
  // declaring a slash surface.
  // Withheld from a model on purpose (Fable's prune rulings, ledger L1025; record: plans/notes/NOTE-unreached-ops-2026-11-18):
  // plumbing a person never asks for, or a picker's feed. Every OTHER op still declares its hint.
  const NO_MODEL = new Set(['getLatestPostAddedAt', 'listCirclePostsSince', 'listConsentingPeers', 'listOfferingCategories']);
  it('every op declares { id, verb, surfaces.chat.hint } (+ valid slash.command when present), but the ones withheld from a model', () => {
    for (const op of pinboardManifest.operations) {
      expect(op.id, `op missing id: ${JSON.stringify(op)}`).toBeTruthy();
      expect(typeof op.id, `${op.id} id-type`).toBe('string');

      expect(op.verb, `${op.id} verb`).toBeTruthy();
      expect(typeof op.verb, `${op.id} verb-type`).toBe('string');

      expect(op.surfaces, `${op.id} surfaces`).toBeDefined();
      // an INTERNAL op (a door's write, never typed, never a button) has no surface to hint on
      // (the act strip's own mark may stay beside it: a relay a person's act sets off still keeps the strip quiet)
      if (op.surfaces.internal === true) { expect(Object.keys(op.surfaces).filter((k) => k !== 'actState'), `${op.id} internal and surfaced`).toEqual(['internal']); continue; }
      if (NO_MODEL.has(op.id)) { expect(op.surfaces.chat, `${op.id} is withheld from a model`).toBeUndefined(); continue; }
      expect(op.surfaces.chat, `${op.id} surfaces.chat`).toBeDefined();
      expect(op.surfaces.chat.hint, `${op.id} surfaces.chat.hint`).toBeTruthy();
      expect(typeof op.surfaces.chat.hint, `${op.id} hint-type`).toBe('string');

      if (op.surfaces.slash) {
        expect(op.surfaces.slash.command, `${op.id} surfaces.slash.command`).toBeTruthy();
        expect(typeof op.surfaces.slash.command, `${op.id} command-type`).toBe('string');
        expect(op.surfaces.slash.command.startsWith('/'), `${op.id} command starts with /`).toBe(true);
      } else {
        // No slash → must have an alternate surface (button / page).
        //
        // THE CONTROL, not merely a `ui` block. This read `op.surfaces.ui ?? op.surfaces.page` for a
        // long time, and a bare `ui: { confirm }` satisfied it — so `setMemberRole` passed this very
        // check while declaring how to ASK before an action nobody could take: no control, no slash,
        // and therefore no way to reach the op except by asking the assistant in words. The rule's
        // sentence was right and its test was one level too shallow, which is the most expensive kind
        // of green there is. A confirm is a question about an act; it is not a way to perform one.
        expect(
          op.surfaces.ui?.control ?? op.surfaces.page,
          `${op.id} declares no way IN: no slash command, and surfaces.ui carries no control `
          + `(${JSON.stringify(op.surfaces.ui ?? null)}). A confirm is not a surface.`,
        ).toBeTruthy();
      }
    }
  });

  it('and that rule BITES: a confirm-only op is not a way in', () => {
    // The assertion above is the one that let `setMemberRole` ship unreachable, so it is worth
    // proving that its replacement actually refuses the shape it used to accept — rather than
    // trusting that a stricter-looking expression is stricter.
    const confirmOnly = { chat: { hint: 'x' }, ui: { confirm: { severity: 'warn' } } };
    const withControl = { chat: { hint: 'x' }, ui: { control: 'button', confirm: { severity: 'warn' } } };
    const asPage      = { chat: { hint: 'x' }, page: 'somewhere' };

    const oldRule = (sf) => !!(sf.ui ?? sf.page);
    const newRule = (sf) => !!(sf.ui?.control ?? sf.page);

    expect(oldRule(confirmOnly), 'the old rule accepted a confirm as a surface').toBe(true);
    expect(newRule(confirmOnly), 'a confirm is a question about an act, not a way to perform one').toBe(false);
    expect(newRule(withControl)).toBe(true);
    expect(newRule(asPage)).toBe(true);
  });

  it("does not collide with household's slash commands (minimise-collision goal)", () => {
    const pinboardCommands = pinboardManifest.operations
      .map((op) => op.surfaces.slash?.command)
      .filter(Boolean);
    const collisions = pinboardCommands.filter((c) => HOUSEHOLD_COMMANDS.includes(c));
    expect(
      collisions,
      `pinboard commands ${JSON.stringify(pinboardCommands)} collide with household commands ${JSON.stringify(collisions)}`,
    ).toEqual([]);
  });

  // Part G dissolve (2026-06-17) — the former mockPinboardManifest's
  // chat-shell ops (holiday-mode / contacts / wizards / groups / share-qr
  // / startDm + the thin listFeed/getPinboardProfile aliases) folded in, so
  // the op set grew from the D.1 ~14 to 33.  2026-07-18: +1 for the
  // legacy `setMySkills` alias op (kept so the old `/skills` slash trigger
  // still dispatches after the skill→offering op-id rename) → 34.
  // 2026-08-24: -1, the legacy `setMySkills` alias retired (no back-compat; `/offerings` is the
  // one route to the op it aliased) → 98. 2026-09-22: `removeContact` RETIRED (dropping the book row degraded the
  // person's row in every kring — hiding is the act; the relationship act is a sitting) → 97.
  // 2026-08-20: +2 for the rules-update rider — `recordGroupRulesUpdate` (the receive half —
  // plumbing, ui control 'none') and `broadcastCircleGovernance` (the fan, declared like its
  // membership/chat/task siblings — it predated the callskill-literals guard undeclared).
  // 2026-08-21: +1 for `getGroupRulesUpdateStatement` (the durable-head read the catch-up serves
  // after the lane's audit window — the final setting is never deletable), +1 for
  // `recordRosterSeed` (the pod-less enroll roster-seed's local write) → 97, then
  // `broadcastCircleKeyStatement` (the key-rotation fan) and `setMemberRole` (promote/demote on the
  // spine) → 99, then -3 for the three mute ops: blocking a person is a whole-device decision
  // and the shell owns the one set, so this app reads it and no longer offers a door to it → 96,
  // then +1 for `setContactPersonKey` (a contact's current person key: from their card, or a chain
  // verified from the version on record — what a direct message to them is sealed to) → 97.
  // 2026-09-22: -1, `recordMemberPersonaProperties` retired with the persona side wire — what a member discloses to
  // a circle is their own `member-props` statement on its membership lane now, folded by every device → 96.
  // 2026-09-23: unchanged at 96. `setMyFace`/`clearMyFace` were added and REMOVED the same day: a member's
  // picture is the persona's `profilePicture` attribute, disclosed per circle in the release — a road that
  // already existed, with its own picker on both shells. The legacy `setMyAvatarUrl`/`clearMyAvatar` (which
  // wrote the private `avatarUrl` display cache, had no surface, and painted nothing) are gone with them:
  // three picture roads became one.
  // This number is a snapshot on purpose: adding an op to the waist should be a deliberate act
  // that someone updates a count for, not something that slips in unremarked.
  // 2026-09-24: 97 — `setContactPersona`, what a contact sees of you, changed on the thread.
  // 2026-09-26: 96 — `broadcastCirclePolicy` retired: the circle's policy rides the governance lane as a signed
  // admin statement, caught up by joiners (the broadcast fired only on a settings save and never reached them).
  // 2026-10-15: -3, the per-person offering writers (setMyOfferings, addMyOffering, removeMyOffering) retired —
  // offerings are the person's drivers, matched on their own device (the host's `matchesMine`) → 93.
  // 2026-10-23: -1, `restoreFromMnemonic` retired — the recovery phrase is the owner root's, restored by the host
  // (`restoreOwnerPhrase`); this agent's key is never in the phrase → 92.
  // 2026-10-30: +1, `dismissRemovedCircle` — closing a circle an admin removed you from (this device's copy only) → 84.
  // 2026-11-14: +1, `memberStatus` — is a member still in after the admission a key change follows (the key router's
  // question on every compute; internal, no door) → 94.
  // 2026-11-26: -1, `broadcastCircleRules` retired — nothing called it and its receivers' pending store was never
  // read; a rules change travels the rules-update lane → 93.
  // +1 broadcastCircleMedia (2026-12-22): a circle file's sealed bytes fan to the members beside the post → 94.
  // +1 askCircleMedia (2026-12-23): a member whose device missed a circle file asks the poster for it → 95.
  // +1 myCircleExit (2026-12-29): before a write into a circle, has this device's person left it or been removed
  // (the outer waist's check; internal, no door) → 98.
  it('ships the full chat+slash surface (one pinboard manifest, 98 ops)', () => {
    expect(pinboardManifest.operations.length).toBe(98);
  });

  // No two ops may declare the same slash command (Part G hard guardrail
  // — no double-handlers).
  it('no two ops claim the same slash command', () => {
    const cmds = pinboardManifest.operations
      .map((op) => op.surfaces.slash?.command)
      .filter(Boolean);
    const dup = cmds.filter((c, i) => cmds.indexOf(c) !== i);
    expect(dup).toEqual([]);
  });

  // Part G dissolve (2026-06-17) — adds the app-local chat-shell types
  // 'post'/'contact'/'member' (used by the relocated ops' appliesTo +
  // the feed/contacts views) on top of the eight D.1 substrate types.
  it('declares the substrate itemTypes, the three Part-G chat-shell types the held message request, the question about an offering and the shared contact link', () => {
    expect(pinboardManifest.itemTypes).toEqual([
      'ask',
      'offer',
      'lend',
      'report',
      'group-rules',
      'group-leave',
      'request',
      'post',
      'contact',
      'member',
      'message-request',
      'offering-ask',
      'shared-card',
    ]);
  });

  // adoption (2026-05-21) — signOutOfPod gets a warn-level
  // confirm.  Profile.html's sign-out button currently mirrors the
  // message verbatim (manifest is source-of-truth; page hand-coded
  // confirm references the same text).
  it('signOutOfPod declares Q27 confirm with severity:warn (Dutch message)', () => {
    const op = pinboardManifest.operations.find((o) => o.id === 'signOutOfPod');
    expect(op).toBeTruthy();
    expect(op.surfaces.ui.confirm).toEqual({
      severity: 'warn',
      message:  'Uitloggen van je pod?  Lopende synchronisatie wordt afgebroken.',
    });
  });
});
