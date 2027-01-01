/**
 * A circle's apps travel on its invite as the admin set them, and the joiner reads them through the one shared reading
 * (circleAppsNarrowing): an explicit empty list (every app switched off) arrives as [] and means none; an invite
 * without the field (an older one, or a circle that set no apps) means every app (coordinator ruling,
 * DECISIONS-FOR-REVIEW 2026-12-31 13:35). The encoders once dropped an empty list, so the joiner read it as every app.
 * (What a joiner may decline at join follows the circle's features, not its apps switch: capabilityScope.js.)
 */
import { describe, it, expect, vi } from 'vitest';
import { decodeInviteUri } from '@onderling/core';
import { encodeMembershipCodeUrl } from '../../../src/core/wizards/createGroupState.js';
import { initialState, decodeInvite, buildJoinConsent } from '../../../src/core/wizards/joinGroupState.js';
import { buildCircleInviteUri } from '../../../src/v2/circleInvite.js';
import { circleAppsNarrowing, circleAppsOn } from '../../../src/v2/circleCatalogueScope.js';
import { DEFAULT_CIRCLE_ORIGINS } from '../../../src/v2/circleSources.js';

const sources = [{
  manifest: {
    app: 'tasks', itemTypes: ['task'],
    nouns: { task: { atoms: ['add', 'complete'] } },
    operations: [
      { id: 'addTask', verb: 'add', appliesTo: { type: 'task' } },
      { id: 'doneTask', verb: 'complete', appliesTo: { type: 'task' } },
    ],
  },
}];
const capabilities = { 'tasks add task': { freedom: 'required' }, 'tasks complete task': { freedom: 'optional' } };

function joinFrom(extra) {
  const uri = encodeMembershipCodeUrl({ groupId: 'c1', code: 'k1', expiresAt: Date.now() + 60_000, capabilities, ...extra });
  const state = initialState();
  decodeInvite(uri, state);
  buildJoinConsent({ state, sources });
  return state;
}

describe("a circle's apps on its invite, through the join", () => {
  it('an empty list travels as [] and the joiner reads it as none', () => {
    const s = joinFrom({ apps: [] });
    expect(s.invite.apps).toEqual([]);
    expect(circleAppsOn(s.invite)).toEqual([]);
    expect(s.consentModel.keys).toEqual(['tasks complete task']);   // the join's consent step still runs on the features
  });

  it('an invite without the field (an older one) is every app', () => {
    const s = joinFrom({});
    expect('apps' in s.invite).toBe(false);
    expect(circleAppsNarrowing(s.invite)).toBe(null);
    expect(circleAppsOn(s.invite)).toEqual(DEFAULT_CIRCLE_ORIGINS);
  });

  it('a list travels as set', () => {
    expect(joinFrom({ apps: ['tasks'] }).invite.apps).toEqual(['tasks']);
  });

  it('the circle view\'s invite (buildCircleInviteUri) carries [] too, and leaves an unset list out', async () => {
    const callSkill = vi.fn(async (app, op) => (op === 'getCurrentMembershipCode' ? { code: 'C', expiresAt: 1 } : {}));
    const decoded = async (apps) => decodeInviteUri((await buildCircleInviteUri({ callSkill, circleId: 'c', apps })).uri);
    expect((await decoded([])).apps).toEqual([]);
    expect('apps' in (await decoded(null))).toBe(false);
  });
});
