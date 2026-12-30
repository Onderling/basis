/**
 * confirmDispatch — the MOBILE confirm gate at the dispatch waist
 * (web pin: apps/basis/test/v2/confirmDialog.dom.test.js).
 *
 * Exercised at the LOGIC level through the exact module the launcher
 * imports (`src/core/confirmDispatch.js` — the shared confirmGate bound
 * to the confirm window's store), matching how the other mobile screen
 * tests assert models rather than native renders (vitest excludes
 * src/screens entirely).  The catalogue is mobile's OWN composition
 * (`composeManifests`), so the fixtures are the real merged danger ops:
 * agents revokeAgent / purgeAgent / restoreDataVersion.
 *
 * Guards the invariant the fall-through bug violated: an op declaring
 * surfaces.ui.confirm (warn/danger) NEVER executes without an explicit
 * confirmation step — `runCircleCommandResolved` used to drop
 * `needsConfirm` into the "unknown" bubble.
 */
import { describe, it, expect, vi } from 'vitest';

import { resolveDispatch } from '@onderling-app/basis';
import { composeManifests } from '../src/core/composeManifests.js';
import { runConfirmGate, confirmRequestFromRoute, createConfirmWindowStore } from '../src/core/confirmDispatch.js';
import { agentsManifest } from '../../agents/manifest.js';

const catalogue = composeManifests();
const t = (k) => k;

/** The three danger ops with COMPLETE args (so needsForm can't front the gate). */
const DANGER_FIXTURES = [
  { opId: 'revokeAgent',        args: { agentId: 'summary-bot' } },
  { opId: 'purgeAgent',         args: { agentId: 'summary-bot' } },
  { opId: 'restoreDataVersion', args: { circleId: 'c1', uri: 'mem://pod/c1/tasks.json', version: '1751880000000' } },
];

function routeFor({ opId, args }) {
  // The exact resolve call runCircleCommandResolved makes (appOrigin hint included).
  return resolveDispatch({ kind: 'slash', opId, args, appOrigin: 'agents', command: '(bot)', body: '' }, catalogue);
}

/** A confirm window store, with the question it shows now: the test answers as the window's buttons do. */
function fakeWindow() {
  const store = createConfirmWindowStore();
  return { store, present: store.present, shown: () => store.current() };
}

describe('emission over the REAL mobile composition — needsConfirm before execute', () => {
  for (const fx of DANGER_FIXTURES) {
    it(`${fx.opId} with complete args resolves to needsConfirm (danger)`, () => {
      const route = routeFor(fx);
      expect(route.kind).toBe('needsConfirm');
      expect(route.severity).toBe('danger');
      const declared = agentsManifest.operations.find((o) => o.id === fx.opId).surfaces.ui.confirm;
      expect(route.message).toBe(declared.message);
    });
  }
});

describe('the confirm window — the question in the app\'s own window', () => {
  it('shows the manifest message; only the accept resolves true', async () => {
    const { present, shown } = fakeWindow();
    const request = confirmRequestFromRoute(routeFor(DANGER_FIXTURES[0]), { t });
    const p = present(request);
    expect(shown().request.title).toBe('circle.confirm.title');
    expect(shown().request.message).toBe(agentsManifest.operations.find((o) => o.id === 'revokeAgent').surfaces.ui.confirm.message);
    expect(shown().request.severity).toBe('danger');
    shown().settle(true);
    await expect(p).resolves.toBe(true);
    expect(shown()).toBeNull();
  });

  it('a close resolves false and settles once; a late accept is ignored', async () => {
    const { present, shown } = fakeWindow();
    const p = present(confirmRequestFromRoute(routeFor(DANGER_FIXTURES[1]), { t }));
    const open = shown();
    open.settle(false);            // ✕, outside, back or a swipe down
    open.settle(true);             // late accept must be ignored (settled)
    await expect(p).resolves.toBe(false);
  });

  it('a second question cancels the first, never accepts it', async () => {
    const { present, shown } = fakeWindow();
    const first = present(confirmRequestFromRoute(routeFor(DANGER_FIXTURES[0]), { t }));
    const second = present(confirmRequestFromRoute(routeFor(DANGER_FIXTURES[1]), { t }));
    await expect(first).resolves.toBe(false);
    shown().settle(true);
    await expect(second).resolves.toBe(true);
  });
});

describe('the full mobile chain — gate + window presenter + dispatch', () => {
  for (const fx of DANGER_FIXTURES) {
    it(`${fx.opId}: accept → executes exactly once with the confirmed ready dispatch`, async () => {
      const { present, shown } = fakeWindow();
      const execute = vi.fn();
      const onCancelNotice = vi.fn();
      const run = runConfirmGate({
        route: routeFor(fx), catalogue, t,
        present, execute, onCancelNotice,
      });
      shown().settle(true);             // the destructive accept
      const r = await run;
      expect(r.executed).toBe(true);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(execute).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'ready', opId: fx.opId, args: fx.args, appOrigin: 'agents',
      }));
      expect(onCancelNotice).not.toHaveBeenCalled();
    });

    it(`${fx.opId}: cancel → never executes; the quiet notice fires`, async () => {
      const { present, shown } = fakeWindow();
      const execute = vi.fn();
      const onCancelNotice = vi.fn();
      const run = runConfirmGate({
        route: routeFor(fx), catalogue, t,
        present, execute, onCancelNotice,
      });
      shown().settle(false);            // the window closed
      const r = await run;
      expect(r.executed).toBe(false);
      expect(execute).not.toHaveBeenCalled();
      expect(onCancelNotice).toHaveBeenCalledTimes(1);
    });
  }
});
