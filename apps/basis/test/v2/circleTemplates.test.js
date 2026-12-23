/**
 * basis v2 — circleTemplates substrate tests (β.4).
 *
 * Covers:
 *   - `defaultsForKind` returns the right template (or `_default` fallback)
 *   - `applyTemplate` fills empty state from the template
 *   - `applyTemplate` preserves user-overridden values (per-axis + per-feature)
 *   - every template's keys are a subset of the `circlePolicy.js` shape
 *     and use valid enum values
 */
import { describe, it, expect } from 'vitest';
import {
  CIRCLE_TEMPLATES, CIRCLE_KINDS, defaultsForKind, applyTemplate, markAxisTouched, unknownKeysFor,
} from '../../src/v2/circleTemplates.js';
import { CIRCLE_FEATURES, CIRCLE_POLICY_ENUMS } from '../../src/v2/circlePolicy.js';

describe('defaultsForKind', () => {
  it('returns the household template for kind="household"', () => {
    expect(defaultsForKind('household')).toBe(CIRCLE_TEMPLATES.household);
  });

  it('returns _default for an unknown kind', () => {
    expect(defaultsForKind('unknown-kind')).toBe(CIRCLE_TEMPLATES._default);
  });

  it('returns _default for null/undefined/non-string', () => {
    expect(defaultsForKind(null)).toBe(CIRCLE_TEMPLATES._default);
    expect(defaultsForKind(undefined)).toBe(CIRCLE_TEMPLATES._default);
    expect(defaultsForKind(42)).toBe(CIRCLE_TEMPLATES._default);
  });

  it('refuses to expose `_default` directly via its key', () => {
    // Asking for kind='_default' should fall through to the fallback,
    // not treat '_default' as a public selectable kind.
    expect(defaultsForKind('_default')).toBe(CIRCLE_TEMPLATES._default);
    expect(CIRCLE_KINDS).not.toContain('_default');
  });

  it('lists the four known kinds', () => {
    expect(CIRCLE_KINDS.slice().sort()).toEqual(
      ['friends', 'household', 'neighbourhood', 'team'],
    );
  });
});

describe('a team asks its circle', () => {
  // Frits 2026-12-22: the team preset has the noticeboard on; asking the circle is how a team asks
  it('the team preset has the noticeboard on', () => {
    expect(defaultsForKind('team').features.noticeboard).toBe(true);
  });
});

describe('applyTemplate — empty state', () => {
  it('fills features + axes from the household template', () => {
    const next = applyTemplate({}, 'household');
    expect(next.kind).toBe('household');
    expect(next.features).toEqual(CIRCLE_TEMPLATES.household.features);
    expect(next.revealPolicy).toBe('open');
    expect(next.pod).toBe('shared');
    expect(next.llmTool).toBe('local');
    expect(next.agents).toBe('admin-approval');
    expect(next.consensusRequired).toBe(false);
  });

  it('falls back to _default for an unknown kind', () => {
    const next = applyTemplate({}, 'somethingNew');
    expect(next.kind).toBe('somethingNew');
    expect(next.revealPolicy).toBe(CIRCLE_TEMPLATES._default.revealPolicy);
    expect(next.pod).toBe(CIRCLE_TEMPLATES._default.pod);
  });

  it('does not mutate the input state', () => {
    const before = { name: 'My Home' };
    const next = applyTemplate(before, 'household');
    expect(before).toEqual({ name: 'My Home' });
    expect(next).not.toBe(before);
    expect(next.name).toBe('My Home');
  });

  it('tolerates non-object input', () => {
    const next = applyTemplate(null, 'household');
    expect(next.kind).toBe('household');
    expect(next.revealPolicy).toBe('open');
  });
});

describe('applyTemplate — the USER\'s choices win, and only theirs (decision 4, 2026-07-29)', () => {
  // The rule used to be "keep anything already set", which cannot tell *the user chose this* from *the
  // previous template chose this*. Since the first template fills every axis, a kind switch could never
  // move anything — the wizard's promise that a template is a starting point was true only for the first
  // pick. Provenance (`touchedAxes`) is now what decides. Setting a field without marking it touched is
  // no longer a claim that a person chose it.

  it('keeps a feature the user actually toggled', () => {
    const next = applyTemplate(markAxisTouched({ features: { chat: false } }, 'features.chat'), 'household');
    expect(next.features.chat).toBe(false);
    // …and the rest still fills from the template
    expect(next.features.noticeboard).toBe(true);
    expect(next.features.tasks).toBe(true);
  });

  it('keeps a user-set revealPolicy / pod / llmTool / agents / consensusRequired', () => {
    let s = { revealPolicy: 'pairwise', pod: 'none', llmTool: 'cloud', agents: 'no', consensusRequired: true };
    for (const axis of ['revealPolicy', 'pod', 'llmTool', 'agents', 'consensusRequired']) s = markAxisTouched(s, axis);
    const next = applyTemplate(s, 'household');
    expect(next.revealPolicy).toBe('pairwise');
    expect(next.pod).toBe('none');
    expect(next.llmTool).toBe('cloud');
    expect(next.agents).toBe('no');
    expect(next.consensusRequired).toBe(true);
    expect(next.features.houseRules).toBe(true);       // untouched features still come from the template
  });

  it('THE CHANGE — switching kinds now re-fills the axes only a template had set', () => {
    const afterHousehold = applyTemplate({}, 'household');
    const afterNeighbourhood     = applyTemplate(afterHousehold, 'neighbourhood');
    const freshNeighbourhood     = applyTemplate({}, 'neighbourhood');

    expect(afterNeighbourhood.kind).toBe('neighbourhood');
    // Nobody touched anything, so switching gives you the circle you asked for — not a household wearing
    // a circle label, which is what the old rule produced.
    for (const axis of ['revealPolicy', 'pod', 'llmTool', 'agents', 'consensusRequired']) {
      expect(afterNeighbourhood[axis], `${axis} did not follow the new kind`).toEqual(freshNeighbourhood[axis]);
    }
    expect(afterNeighbourhood.features).toEqual(freshNeighbourhood.features);
  });

  it('…while a choice made along the way still survives the switch', () => {
    const neighbourhood = applyTemplate({}, 'neighbourhood');
    const chosen  = markAxisTouched({ ...neighbourhood, features: { ...neighbourhood.features, chat: true } }, 'features.chat');
    const swapped = applyTemplate(chosen, 'friends');
    expect(swapped.features.chat).toBe(true);
    // and everything she never touched now matches a fresh friends
    const fresh = applyTemplate({}, 'friends');
    expect(swapped.revealPolicy).toBe(fresh.revealPolicy);
    expect(swapped.features.tasks).toBe(fresh.features.tasks);
  });

  it('`chatUserSet` is honoured as provenance for its one axis, so older state does not lose a choice', () => {
    const next = applyTemplate({ features: { chat: false }, chatUserSet: true }, 'household');
    expect(next.features.chat).toBe(false);
  });
});

describe('template shape — keys match circlePolicy.js', () => {
  it('every template uses only known top-level keys + known features + valid enums', () => {
    for (const [name, tpl] of Object.entries(CIRCLE_TEMPLATES)) {
      const bad = unknownKeysFor(tpl);
      expect(bad, `template ${name} has unknown keys: ${bad.join(', ')}`).toEqual([]);
    }
  });

  it('every template lists every CIRCLE_FEATURE explicitly (no implicit defaults)', () => {
    for (const [name, tpl] of Object.entries(CIRCLE_TEMPLATES)) {
      for (const f of CIRCLE_FEATURES) {
        expect(
          tpl.features[f],
          `template ${name} is missing feature "${f}" or it is non-boolean`,
        ).toEqual(expect.any(Boolean));
      }
    }
  });

  it('every template assigns each of revealPolicy / pod / llmTool / agents', () => {
    const axes = ['revealPolicy', 'pod', 'llmTool', 'agents'];
    for (const [name, tpl] of Object.entries(CIRCLE_TEMPLATES)) {
      for (const ax of axes) {
        expect(CIRCLE_POLICY_ENUMS[ax], `enum for ${ax} missing`).toBeTruthy();
        expect(
          CIRCLE_POLICY_ENUMS[ax].includes(tpl[ax]),
          `template ${name}.${ax}="${tpl[ax]}" not in enum`,
        ).toBe(true);
      }
      expect(typeof tpl.consensusRequired, `${name}.consensusRequired non-boolean`).toBe('boolean');
    }
  });

  it('round-trips every key for the four known kinds + _default', () => {
    for (const name of [...CIRCLE_KINDS, '_default']) {
      const tpl = CIRCLE_TEMPLATES[name];
      const applied = applyTemplate({}, name === '_default' ? 'unknown-x' : name);
      expect(applied.features).toEqual(tpl.features);
      expect(applied.revealPolicy).toBe(tpl.revealPolicy);
      expect(applied.pod).toBe(tpl.pod);
      expect(applied.llmTool).toBe(tpl.llmTool);
      expect(applied.agents).toBe(tpl.agents);
      expect(applied.consensusRequired).toBe(tpl.consensusRequired);
    }
  });
});

describe('a circle starts sealed (L79: sealed by default, the wizard does not ask)', () => {
  // Two templates set a shared pod and left the seal posture at the p0 default — so once the shared-pod write is
  // wired, a home's content would sit in the clear on a pod host (fail-open). Every template now pre-fills the
  // sealed posture; unsealed stays a setting an admin can choose afterwards.
  it('every template pre-fills storagePosture p2', () => {
    for (const kind of [...CIRCLE_KINDS, '_unknown_']) {
      expect(applyTemplate({}, kind).storagePosture, kind).toBe('p2');
    }
  });
  it('the create wizard writes it onto the new circle — with or without a kind picked', async () => {
    const { policyPatchFromState, initialState } = await import('../../src/core/wizards/createGroupState.js');
    expect(policyPatchFromState(applyTemplate(initialState(), 'household')).storagePosture).toBe('p2');
    expect(policyPatchFromState(initialState()).storagePosture).toBe('p2');
  });
  it('an explicit choice survives a kind switch, like every other axis', () => {
    const chosen = markAxisTouched({ ...applyTemplate({}, 'household'), storagePosture: 'p0' }, 'storagePosture');
    expect(applyTemplate(chosen, 'team').storagePosture).toBe('p0');
  });
});
