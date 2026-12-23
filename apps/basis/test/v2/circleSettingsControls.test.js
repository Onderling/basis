// L1 — Phase 4 §9 settings-surface controls: the `enabledWhen` fold (route × capability matrix)
// + the manifest is the source of the controls. Asserts each route/policy combo greys the RIGHT
// controls — pod-only disables the private-DM toggle; a relay route re-enables it; a relay-less
// route greys the relay/both transport options — and that missing transport data SEAMS to enabled
// (never a faked disable).
import { describe, it, expect, vi } from 'vitest';
import { wakeSwitchShown,
  resolveCircleRoute, resolveControlEnablement, transportOptionEnabled,
  settingsControlsFromManifest,
} from '../../src/v2/circleSettingsControls.js';
import { basisManifest } from '../../src/index.js';

const CONTROLS = settingsControlsFromManifest(basisManifest);

describe('§9 settings controls — declared on the manifest (invariant #4)', () => {
  it('the settings op carries its controls, declared in the manifest', () => {
    const ids = CONTROLS.map((c) => c.id);
    expect(ids).toEqual(['transport-mode', 'relay-endpoint', 'wake-nudges', 'conversation-kinds', 'notices', 'private-dm']);
  });

  it('the conversation-kinds control resolves its options from the registry, not from the manifest', () => {
    // Decision 3 (2026-07-29). Declared with `optionsFrom` rather than a frozen `of` list: the entry-kind
    // registry is the source, so adding a kind there cannot leave this control showing a stale set.
    const ck = CONTROLS.find((c) => c.id === 'conversation-kinds');
    expect(ck).toMatchObject({
      kind: 'multi', scope: 'circle', policyField: 'conversationKinds',
      optionsFrom: 'conversationKinds', adminOnly: true,
    });
    expect(ck.of, 'a frozen option list would drift from the registry').toBeUndefined();
  });
  it('the notices control (decision 4) is a multi control over the shared notice-kind list', () => {
    const n = CONTROLS.find((c) => c.id === 'notices');
    expect(n).toMatchObject({ kind: 'multi', scope: 'circle', policyField: 'notices', optionsFrom: 'notices', adminOnly: true });
  });
  it('the private-DM control is a circle-policy toggle gated by the relayRoute predicate', () => {
    const dm = CONTROLS.find((c) => c.id === 'private-dm');
    expect(dm).toMatchObject({ kind: 'toggle', scope: 'circle', policyField: 'privateDm', enabledWhen: 'relayRoute' });
  });
});

describe('§7 route × capability — the enabledWhen fold', () => {
  it('pod-only (shared pod, no relay) DISABLES member↔member private chat', () => {
    const out = resolveControlEnablement(CONTROLS, {
      policy: { pod: 'shared', privateDm: false },
      transport: { mode: 'nkn', relayUrl: '', relayConnected: false },
    });
    expect(out['private-dm'].enabled).toBe(false);
    expect(out['private-dm'].reason).toBe('pod-only-no-relay');
  });

  it('a configured relay endpoint ENABLES private chat (route re-enables it)', () => {
    const out = resolveControlEnablement(CONTROLS, {
      policy: { pod: 'shared' },
      transport: { mode: 'nkn', relayUrl: 'wss://relay.example', relayConnected: true },
    });
    expect(out['private-dm'].enabled).toBe(true);
    expect(out['private-dm'].reason).toBe('relay-route');
  });

  it('transport-mode = relay/both counts as a relay route (private enabled)', () => {
    for (const mode of ['relay', 'both']) {
      const out = resolveControlEnablement(CONTROLS, { policy: { pod: 'none' }, transport: { mode } });
      expect(out['private-dm'].enabled, mode).toBe(true);
    }
  });

  it('a none circle with NKN-only still has no relay route → private disabled', () => {
    const out = resolveControlEnablement(CONTROLS, {
      policy: { pod: 'none' }, transport: { mode: 'nkn', relayUrl: '' },
    });
    expect(out['private-dm'].enabled).toBe(false);
  });

  it('transport-mode OPTIONS: nkn always available; relay/both grey out without a relay endpoint', () => {
    const out = resolveControlEnablement(CONTROLS, {
      policy: { pod: 'shared' }, transport: { mode: 'nkn', relayUrl: '' },
    });
    const opts = out['transport-mode'].options;
    expect(opts.nkn.enabled).toBe(true);
    expect(opts.relay.enabled).toBe(false);
    expect(opts.both.enabled).toBe(false);
  });

  it('with a relay endpoint configured, all transport-mode options are available', () => {
    const out = resolveControlEnablement(CONTROLS, {
      policy: { pod: 'shared' }, transport: { relayUrl: 'wss://relay.example' },
    });
    const opts = out['transport-mode'].options;
    expect(opts.nkn.enabled && opts.relay.enabled && opts.both.enabled).toBe(true);
  });

  it('transport-mode itself is always interactive (enabledWhen: always)', () => {
    const out = resolveControlEnablement(CONTROLS, { policy: { pod: 'shared' }, transport: { relayUrl: '' } });
    expect(out['transport-mode'].enabled).toBe(true);
    expect(out['relay-endpoint'].enabled).toBe(true);
  });
});

describe('seam — missing route/transport data defaults ENABLED + logs (never a faked disable)', () => {
  it('no transport state → private-DM defaults ENABLED with a seam reason + log', () => {
    const log = vi.fn();
    const out = resolveControlEnablement(CONTROLS, { policy: { pod: 'shared' }, transport: null, log });
    expect(out['private-dm'].enabled).toBe(true);
    expect(out['private-dm'].reason).toBe('route-unknown-default-enabled');
    expect(log).toHaveBeenCalled();
  });
  it('no transport state → relay/both options default ENABLED (seam), not disabled', () => {
    const out = resolveControlEnablement(CONTROLS, { policy: { pod: 'shared' }, transport: null });
    expect(out['transport-mode'].options.relay.enabled).toBe(true);
    expect(out['transport-mode'].options.both.enabled).toBe(true);
  });
});

describe('resolveCircleRoute + transportOptionEnabled — pure helpers', () => {
  it('reuses C9 data-policy (hasPod) without recomputing', () => {
    expect(resolveCircleRoute({ policy: { pod: 'shared' } }).hasPod).toBe(true);
    expect(resolveCircleRoute({ policy: { pod: 'none' } }).hasPod).toBe(false);
  });
  it('marks the route unknown when no transport is supplied', () => {
    expect(resolveCircleRoute({ policy: { pod: 'shared' } }).transportKnown).toBe(false);
    expect(resolveCircleRoute({ policy: { pod: 'shared' }, transport: {} }).transportKnown).toBe(true);
  });
  it('nkn option needs no relay; relay option needs a configured endpoint', () => {
    const noRelay = resolveCircleRoute({ policy: { pod: 'shared' }, transport: { relayUrl: '' } });
    expect(transportOptionEnabled('nkn', noRelay).enabled).toBe(true);
    expect(transportOptionEnabled('relay', noRelay).enabled).toBe(false);
  });
});

describe('the wake-nudges platform gate (pushCapable)', () => {
  const CTL = [{ id: 'wake-nudges', kind: 'toggle', scope: 'device', enabledWhen: 'pushCapable' }];
  it('a push-capable platform (mobile) enables the toggle', () => {
    const out = resolveControlEnablement(CTL, { transport: { canWakePush: true }, log: () => {} });
    expect(out['wake-nudges']).toMatchObject({ enabled: true, reason: 'push-capable' });
  });
  it('a platform WITHOUT an OS push path (web) disables it with the honest why', () => {
    const out = resolveControlEnablement(CTL, { transport: { canWakePush: false }, log: () => {} });
    expect(out['wake-nudges']).toMatchObject({ enabled: false, reason: 'no-push-on-platform' });
  });
  it('a shell that says nothing gets ENABLED + the seam (never a faked disable)', () => {
    const seams = [];
    const out = resolveControlEnablement(CTL, { transport: {}, log: (m) => seams.push(m) });
    expect(out['wake-nudges'].enabled).toBe(true);
    expect(seams.some((m) => m.includes('wake-nudges'))).toBe(true);
  });
});

// A phone build without push (expo-notifications stubbed: metro.config.js) cannot wake the phone. The switch is on by
// default (decisions 2026-07-31), so without this it showed ON while nothing could wake; Fable 2026-12-22 (L767): there
// it shows OFF and greyed, with its own sentence, never on-then-off and never a tap into a dead prompt.
describe('a phone build that cannot push yet', () => {
  const CTL = [{ id: 'wake-nudges', kind: 'toggle', scope: 'device', enabledWhen: 'pushCapable', disabledHintKey: 'circle.settings.wakeNudges_disabled' }];
  it('greys the switch with the sentence for this build, not the web one', () => {
    const out = resolveControlEnablement(CTL, { transport: { canWakePush: true, pushBuilt: false }, log: () => {} });
    expect(out['wake-nudges']).toMatchObject({ enabled: false, reason: 'push-not-in-build', hintKey: 'circle.settings.wakeNudges_not_built' });
  });
  it('a build with push is unchanged', () => {
    const out = resolveControlEnablement(CTL, { transport: { canWakePush: true, pushBuilt: true }, log: () => {} });
    expect(out['wake-nudges']).toMatchObject({ enabled: true, reason: 'push-capable' });
  });
  it('the switch shows OFF where the build cannot push, whatever the register holds', () => {
    expect(wakeSwitchShown({ on: true, pushBuilt: false })).toBe(false);
    expect(wakeSwitchShown({ on: true, pushBuilt: true })).toBe(true);
    expect(wakeSwitchShown({ on: false, pushBuilt: true })).toBe(false);
  });
});
