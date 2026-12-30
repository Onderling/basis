/**
 * The connections surface — the pairing projection both shells paint.
 *
 * The pins here are the product promises, not the plumbing: the DO menu comes from the manifest
 * (no second declaration), the acts that would let a connection escalate past its own boundary are
 * ABSENT from that menu rather than merely discouraged, an empty pick creates nothing, and the two
 * columns a person reads say something honest when a connection cannot read at all.
 */
import { describe, it, expect } from 'vitest';
import {
  connectionOpChoices, connectionSectionChoices, compileConnectionGrant, connectionRows,
  DEVICE_SECTION, ALL_CIRCLES_SECTION, connectionOpOff, connectionGrantableOps,
} from '../../src/v2/connections.js';

const MANIFESTS = [
  // each act says what it writes: one that does not has no weight, and is not offered
  { appId: 'params', operations: [{ id: 'setAppearance', title: 'Uiterlijk wijzigen', verb: 'update', writes: { scope: 'person', what: 'preference' } }, { id: 'get-param', verb: 'list' }] },
  { appId: 'household', operations: [
    { id: 'addTask', title: 'Taak toevoegen', verb: 'add', writes: { scope: 'circle', what: 'content' } },
    { id: 'revealOwnerPhrase' }, { id: 'enrollDevice' }, { id: 'revokeDevice' },
    { id: 'grantSurface' }, { id: 'revokeSurface' }, { id: 'listSurfaceGrants' },
  ] },
];

describe('the DO menu is the manifest, minus what would break the boundary', () => {
  it('offers the manifests own ops', () => {
    const ids = connectionOpChoices({ manifests: MANIFESTS }).map((r) => r.id);
    expect(ids).toContain('params.setAppearance');
    expect(ids).toContain('household.addTask');
  });

  it('WITHHOLDS the escalation acts — absent from the menu, so nothing can tick them', () => {
    const ids = connectionOpChoices({ manifests: MANIFESTS }).map((r) => r.id);
    for (const forbidden of [
      'household.revealOwnerPhrase',   // the account itself
      'household.enrollDevice',        // would make a DEVICE, which outranks a connection
      'household.revokeDevice',
      'household.grantSurface',        // a connection that can pair connections is not bounded
      'household.revokeSurface',
      'household.listSurfaceGrants',
    ]) expect(ids, `${forbidden} must not be grantable`).not.toContain(forbidden);
  });

  it('carries the manifest label where there is one, and falls back to the op id', () => {
    const byId = new Map(connectionOpChoices({ manifests: MANIFESTS }).map((r) => [r.id, r]));
    expect(byId.get('params.setAppearance').label).toBe('Uiterlijk wijzigen');
    expect(byId.get('params.get-param').label).toBe('get-param');
  });
});

describe('the SEE menu is the circles, plus device settings', () => {
  it('offers every circle as a tick of its own, then the circles, and always the device section', () => {
    const rows = connectionSectionChoices({ circles: [{ id: 'fam', name: 'Thuis' }] });
    expect(rows).toEqual([
      { id: ALL_CIRCLES_SECTION, kind: 'all-circles', label: null },
      { id: 'fam', kind: 'circle', label: 'Thuis' },
      { id: DEVICE_SECTION, kind: 'device', label: null },
    ]);
  });
});

describe('compiling the two tick-lists', () => {
  it('turns picks into grantSurface args', () => {
    expect(compileConnectionGrant({
      viewPubKey: 'V', ops: ['params.setAppearance'], sections: ['fam', DEVICE_SECTION], label: 'tablet',
    })).toEqual({
      viewPubKey: 'V', ops: ['params.setAppearance'],
      reads: { circles: ['fam'], device: true }, label: 'tablet',
    });
  });

  it('acting-only is a real shape: no sections → reads null, and NO lane is written', () => {
    const args = compileConnectionGrant({ viewPubKey: 'V', ops: ['params.setAppearance'], sections: [] });
    expect(args.reads).toBe(null);
  });

  it('every circle ticked is all circles, on purpose (the ones ticked beside it say nothing more)', () => {
    const args = compileConnectionGrant({ viewPubKey: 'V', ops: ['params.setAppearance'], sections: [ALL_CIRCLES_SECTION, 'fam'] });
    expect(args.reads).toEqual({ circles: '*', device: false });
  });

  it('a pick that grants NOTHING creates nothing', () => {
    expect(compileConnectionGrant({ viewPubKey: 'V', ops: [], sections: [] })).toBe(null);
  });

  it('de-duplicates a doubled op rather than minting two tokens for it', () => {
    const args = compileConnectionGrant({ viewPubKey: 'V', ops: ['a.b', 'a.b'], sections: [] });
    expect(args.ops).toEqual(['a.b']);
  });
});

describe('the two columns a person actually reads', () => {
  it('names circles instead of showing ids, and counts the ops', () => {
    const [row] = connectionRows({
      surfaces: [{ viewPubKey: 'VVVVVVVVVVVV', label: 'tablet', ops: ['params.setAppearance'], reads: { circles: ['fam'], device: false } }],
      circles: [{ id: 'fam', name: 'Thuis' }],
    });
    expect(row.sees.circles).toEqual(['Thuis']);
    expect(row.opCount).toBe(1);
    expect(row.short).toBe('VVVVVVVV…');
  });

  it('a connection that cannot read says so honestly — sees is null, not an empty list', () => {
    const [row] = connectionRows({ surfaces: [{ viewPubKey: 'V', ops: ['a.b'], reads: null }] });
    expect(row.sees, 'an unreadable connection must not render as "0 sections"').toBe(null);
  });
});

describe('an act greyed by the circles ticked, as the door would refuse it', () => {
  const one = { id: 'a.one', reach: 'circle' };
  const across = { id: 'a.across', reach: 'circles' };
  const own = { id: 'a.own', reach: 'own' };
  it('a one-circle act needs a circle; one across circles needs every circle; the own ones need none', () => {
    expect(connectionOpOff(one, [])).toBe('circle.mydata.connection_op_needs_circle');
    expect(connectionOpOff(one, [DEVICE_SECTION])).toBe('circle.mydata.connection_op_needs_circle');
    expect(connectionOpOff(one, ['fam'])).toBeNull();
    expect(connectionOpOff(across, ['fam'])).toBe('circle.mydata.connection_op_across_circles');
    expect(connectionOpOff(across, [ALL_CIRCLES_SECTION])).toBeNull();
    expect(connectionOpOff(one, [ALL_CIRCLES_SECTION])).toBeNull();
    expect(connectionOpOff(own, [])).toBeNull();
  });

  it('a greyed act is not granted, though it was ticked before its circle was unticked', () => {
    expect(connectionGrantableOps([one, across, own], ['a.one', 'a.across', 'a.own'], ['fam'])).toEqual(['a.one', 'a.own']);
    expect(connectionGrantableOps([one, own], ['a.one', 'a.own', 'a.unknown'], [])).toEqual(['a.own']);
  });

  it('each act on the menu says how far it reaches', () => {
    const reads = [{ app: 'cal', domainVerbs: {}, operations: [
      { id: 'list', verb: 'list', reads: { scope: 'circle' } },
      { id: 'mine', verb: 'list', reads: { scope: 'circles' } },
      { id: 'pref', verb: 'list', reads: { scope: 'person' } },
      { id: 'bare', verb: 'list' },
      { id: 'add', verb: 'add', writes: { scope: 'circle', what: 'content' } },
    ] }];
    expect(connectionOpChoices({ manifests: reads }).map((r) => [r.op, r.reach])).toEqual([
      ['add', 'circle'], ['bare', 'circles'], ['list', 'circle'], ['mine', 'circles'], ['pref', 'own'],
    ]);
  });
});
