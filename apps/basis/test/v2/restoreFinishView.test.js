// @reads-source: the shared came-from line is checked in both shells as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The restore-finish flow's LAST screen: which sentence ends which branch. Written twice until 2026-09-24 — in web's
 * painter and in mobile's `RestoreFinishModal` — now once, for both shells to paint.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { householdManifest } from '../../../household/manifest.js';
import { restoreFinishOutcome, restoreFinishCameFrom, flowWorkingKey } from '../../src/v2/restoreFinishView.js';

const inst = ({ source, retire, intent, retired } = {}) => ({
  steps: {
    ...(source ? { source: { outcome: source } } : {}),
    ...(retire ? { retire: { outcome: retire, out: { retiredDevices: retired ?? [] } } } : {}),
  },
  produces: intent ? { intent } : {},
});

describe('restoreFinishOutcome', () => {
  // The restore's hold (restoreHold.js): a retire is not signed while the restored circles' history has not answered.
  // Seen 2026-12-03 on the Samsung: the screen said 'That did not work' (no branch for it) and sent the person to My
  // data, where no retry is. Its own line names the circles that could not be checked, by name, never by id.
  it('HISTORY-LOADING has its own line, naming the circles that could not be checked, and offers the retry', () => {
    const r = restoreFinishOutcome({
      steps: { retire: { outcome: 'history-loading', out: { heldCircles: [{ id: '01ABC', name: 'Thuis' }, { id: '02DEF', name: null }] } } },
      produces: { intent: 'broken' },
    }, { t: (k) => (k === 'circle.launcher.unnamed' ? 'Circle without a name' : k) });
    expect(r.messageKey).toBe('circle.restore_finish.err_history_loading');
    expect(r.messageParams).toEqual({ circles: 'Thuis, Circle without a name' });
    expect(r.retry).toBe(true);
    expect(JSON.stringify(r), 'an id reached the words').not.toMatch(/01ABC|02DEF/);
  });
  // A restore from phrase + file can leave a phone with no connection point (none set yet): nobody in a circle
  // with members can answer, and the screen said only "could not check your history yet" (phone walk 2026-12-05).
  it('HISTORY-LOADING on a device with no connection point says so, and offers to add one', () => {
    const r = restoreFinishOutcome({
      steps: { retire: { outcome: 'history-loading', out: { heldCircles: [{ id: 'c1', name: 'Deel1205' }], noConnectionPoint: true } } },
      produces: { intent: 'lost' },
    });
    expect(r.noPoint).toEqual({ lineKey: 'circle.restore_finish.no_point_line', buttonKey: 'circle.vandaag.onboarding_reach_add' });
    expect(r.retry).toBe(true);
    const held = restoreFinishOutcome({ steps: { retire: { outcome: 'history-loading', out: { heldCircles: [] } } }, produces: {} });
    expect(held.noPoint, 'with a point, no line and no button').toBe(null);
    expect(restoreFinishOutcome(inst({ retire: 'ok', intent: 'broken' })).noPoint).toBe(null);
    for (const lang of ['en', 'nl']) {
      const loc = JSON.parse(readFileSync(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url), 'utf8'));
      expect(loc.restore_finish.no_point_line, `${lang}: the line is missing`).toEqual(expect.any(String));
    }
  });
  it('the catch-all failure no longer sends the person to My data, and the history line promises no answer from members', () => {
    for (const lang of ['en', 'nl']) {
      const loc = JSON.parse(readFileSync(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url), 'utf8'));
      const rf = loc.restore_finish;
      expect(rf.err_failed, lang).not.toMatch(/My data|Mijn gegevens/);
      expect(rf.err_history_loading, `${lang}: the line is missing`).toEqual(expect.any(String));
      expect(rf.err_history_loading, lang).toMatch(/\{\{circles\}\}/);
      expect(rf.err_history_loading, `${lang}: it promises an answer the person may never get`).not.toMatch(/members|leden|online/i);
    }
  });

  // "Not now" closes the flow at once: no last screen to tap away (the phone walk: the card stayed). Loading a file
  // later is My data's own action ("Load a recovery file"), so nothing needs saying here.
  it('"later" closes at once, with no last screen', () => {
    expect(restoreFinishOutcome(inst({ source: 'later' }))).toMatchObject({ closeAtOnce: true, messageKey: null });
    expect(restoreFinishOutcome(inst({ intent: 'adding' })).closeAtOnce).toBe(false);
  });
  it('a file that is not yours / unreadable', () => {
    expect(restoreFinishOutcome(inst({ source: 'not-your-file' })).messageKey).toBe('circle.restore_finish.err_not_yours');
    expect(restoreFinishOutcome(inst({ source: 'unreadable-file' })).messageKey).toBe('circle.restore_finish.err_unreadable');
  });
  it('adding a device next to one still in hand', () => { expect(restoreFinishOutcome(inst({ intent: 'adding' })).messageKey).toBe('circle.restore_finish.done_adding'); });
  it('a LOST phone retired: loud, with the count', () => {
    const r = restoreFinishOutcome(inst({ retire: 'ok', intent: 'lost', retired: ['d1', 'd2'] }));
    expect(r).toMatchObject({ messageKey: 'circle.restore_finish.done_loud', retry: false, retiredCount: 2 });
  });
  it('a BROKEN phone retired: quiet', () => { expect(restoreFinishOutcome(inst({ retire: 'ok', intent: 'broken' })).messageKey).toBe('circle.restore_finish.done_quiet'); });
  it('a wrong phrase: say so, and offer a retry', () => {
    expect(restoreFinishOutcome(inst({ retire: 'wrong-phrase', intent: 'lost' }))).toMatchObject({ messageKey: 'circle.enroll.invalid_phrase', retry: true });
  });
  it('anything else failed: the plain failure, with a retry when a retire ran', () => {
    expect(restoreFinishOutcome(inst({ retire: 'error', intent: 'lost' }))).toMatchObject({ messageKey: 'circle.restore_finish.err_failed', retry: true });
  });
});

describe('where the circles came from (the shared line both shells paint)', () => {
  it('after a recovery FILE load: the file, not "this device" (the phone walk said "They came from this device.")', () => {
    expect(restoreFinishCameFrom({ steps: { status: { out: { carrier: 'local' } }, source: { outcome: 'ok', out: { source: 'file' } } } }))
      .toBe('circle.restore_finish.status_file');
  });
  it('from the pod, and from this device, as before', () => {
    expect(restoreFinishCameFrom({ steps: { status: { out: { carrier: 'pod' } } } })).toBe('circle.restore_finish.status_pod');
    expect(restoreFinishCameFrom({ steps: { status: { out: { carrier: 'local' } } } })).toBe('circle.restore_finish.status_local');
  });
  it('both shells take it from here', () => {
    const web = readFileSync(new URL('../../web/v2/circleApp.js', import.meta.url), 'utf8');
    const phone = readFileSync(new URL('../../../basis-mobile/src/screens/v2/RestoreFinishModal.js', import.meta.url), 'utf8');
    for (const src of [web, phone]) {
      expect(src).toMatch(/restoreFinishCameFrom\(/);
      expect(src).not.toMatch(/status\.carrier === 'pod'/);
    }
  });
});

describe('what the screen says while a run goes', () => {
  const flow = (id) => householdManifest.flows.find((f) => f.id === id);
  const at = (step) => ({ status: 'awaiting-input', awaiting: { step } });
  const RETIRE = 'circle.restore_finish.retire_working'; const ANY = 'circle.act.pending';
  it('a retire says how long it can ask, at both doors and when it runs again by itself; nothing else does', () => {
    expect(flowWorkingKey(flow('restore-finish'), at('retire'))).toBe(RETIRE);
    expect(flowWorkingKey(flow('replace-device'), at('ceremony'))).toBe(RETIRE);
    expect(flowWorkingKey(flow('restore-finish'), { status: 'done' }), 'after "I was the only one in these"').toBe(RETIRE);
    for (const step of ['source', 'intent']) expect(flowWorkingKey(flow('restore-finish'), at(step)), step).toBe(ANY);
    for (const id of ['revoke-device', 'claim-companion']) expect(flowWorkingKey(flow(id), at('ceremony')), id).toBe(ANY);
    expect(flowWorkingKey(flow('restore-finish'), null)).toBe(ANY);
  });
});
