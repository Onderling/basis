// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The circle's ⋯ menu tells a member the truth about admin-only entries.
 *
 * A MEMBER's menu offered "Invite to this circle", "Circle settings" and "Admin" exactly as an admin's did
 * (found 2026-10-08 on a real phone: the viewer's roster row said `member`, the projection said all three
 * `enabled`). The real refusals live where they bind — the skills' own admin checks, and the invite screen's
 * "only an admin" on open — so nothing was ever granted; but an offer that always refuses is a lie in the UI.
 * The manifest's actions now declare `role: 'admin'`, and the ONE projection both shells paint from greys
 * them (never hides them) for a viewer who is not an admin, with the sentence that says why.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateManifest } from '@onderling/app-manifest';
import { basisManifest } from '../../manifest.js';
import { circleActions, circleActionsMobile } from '../../src/v2/actionProjection.js';

const ADMIN_ONLY = ['invite'];
// NOT admin-only, though their names suggest it: a member opens Circle settings to ADOPT a pending policy the
// admin changed (the app shows the incoming document there and asks them to apply it), and the Admin panel is
// the roster every member may read — its controls are decided per viewer, its ops refuse a non-admin
// server-side. Greying these locked members out of both (found by the browser tail, 2026-10-08).
// Decisions too (2026-11-14): it is where a member casts a vote.
const MEMBER_OPEN = ['settings', 'admin', 'governance'];

describe('the ⋯ menu — admin-only entries', () => {
  for (const [shell, project] of [['web', (o) => circleActions(basisManifest, { platform: 'web', ...o })], ['mobile', (o) => circleActionsMobile(basisManifest, o)]]) {
    // A member KNOWN not to be an admin is offered nothing they cannot do: the entry is hidden (the sitting, 2026-11-06).
    // Greyed with the reason is now only the unknown state (below), so an admin never sees it vanish and come back.
    it(`${shell}: a known member does not see them`, () => {
      const roster = project({ isAdmin: false });
      for (const id of ADMIN_ONLY) expect(roster.find((x) => x.id === id), id).toBeUndefined();
    });

    it(`${shell}: settings and admin stay open to a member (adopting a policy, reading the roster)`, () => {
      for (const isAdmin of [false, undefined]) {
        const roster = project(isAdmin === undefined ? {} : { isAdmin });
        for (const id of MEMBER_OPEN) {
          const a = roster.find((x) => x.id === id);
          expect(a, id).toBeTruthy();
          expect(a.disabled, `${id} isAdmin=${isAdmin}`).toBeFalsy();
        }
      }
    });

    it(`${shell}: an admin sees them enabled`, () => {
      const roster = project({ isAdmin: true });
      for (const id of ADMIN_ONLY) expect(roster.find((x) => x.id === id)?.disabled, id).toBeFalsy();
    });

    it(`${shell}: a viewer whose role is not known yet is not offered them (fail closed until the roster answers)`, () => {
      const roster = project({});
      for (const id of ADMIN_ONLY) expect(roster.find((x) => x.id === id)?.disabled, id).toBe(true);
      expect(roster.find((x) => x.id === 'invite').reasonKey).toBe('circle.invite.admin_only');
    });
  }

  it('entries without a role are untouched for a member', () => {
    const back = circleActions(basisManifest, { platform: 'web', isAdmin: false }).find((x) => x.id === 'back');
    expect(back?.disabled).toBeFalsy();
  });

  it('the manifest declares the role, and the validator accepts only a known one', () => {
    for (const id of ADMIN_ONLY) expect(basisManifest.actions.find((a) => a.id === id)?.role, id).toBe('admin');
    for (const id of MEMBER_OPEN) expect(basisManifest.actions.find((a) => a.id === id)?.role, id).toBeUndefined();
    const bad = { ...basisManifest, actions: [{ id: 'x', labelKey: 'circle.back', target: { kind: 'nav', to: 'back' }, role: 'king' }] };
    const res = validateManifest(bad);
    expect(res.errors.some((e) => /role/.test(e.message))).toBe(true);
  });

  it('both reason sentences exist in English and Dutch', () => {
    for (const lang of ['en', 'nl']) {
      const loc = JSON.parse(readFileSync(fileURLToPath(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url)), 'utf8'));
      expect(loc.op?.admin_only?.text, lang).toBeTruthy();
      expect(loc.invite?.admin_only?.text, lang).toBeTruthy();
    }
  });
});

describe('the ⋯ menu — both shells hand the projection the viewer\'s role and paint the reason', () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  it('web (circleView.js)', () => {
    const src = read('../../web/v2/circleView.js');
    expect(src).toMatch(/circleActions\(basisManifest, \{[^}]*isAdmin/);
    expect(src).toMatch(/reasonKey/);
  });
  it('mobile (CircleLauncherScreen.js)', () => {
    const src = (read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js') + '\n' + read('../../../basis-mobile/src/screens/v2/CircleDetailScreen.js'));
    expect(src).toMatch(/circleActionsMobile\(basisManifest, \{[^}]*isAdmin: mandateViewer\.isAdmin/);
    // the reason rides the shared row (moreMenuRows) into the menu row part, which paints it as the grey line
    expect(src).toMatch(/reason=\{row\.reasonKey \? t\(row\.reasonKey\) : null\}/);
  });
});
