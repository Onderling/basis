/**
 * The finish screen's proposal after a held retire: the circles the recovery file lists with only this person are
 * named on their own line with one button; none → no line. The tap runs the household op once per circle.
 */
import { describe, it, expect } from 'vitest';
import { restoreFinishOutcome, confirmAloneIn } from '../src/v2/restoreFinishView.js';
import { HISTORY_LOADING } from '../src/v2/restoreHold.js';

const held = (out) => ({ produces: { intent: 'lost' }, steps: { retire: { outcome: HISTORY_LOADING, out } } });
const t = (k) => (k === 'circle.launcher.unnamed' ? 'naamloos' : k);

describe('the finish screen: circles the person was alone in', () => {
  it('names the proposed circles on their own line, beside the held ones', () => {
    const v = restoreFinishOutcome(held({ heldCircles: [{ id: 'a', name: 'Alleen' }, { id: 'b', name: 'Met Cas' }], aloneCircles: [{ id: 'a', name: 'Alleen' }] }), { t });
    expect(v.messageParams.circles).toBe('Alleen, Met Cas');
    expect(v.alone).toEqual({ ids: ['a'], lineKey: 'circle.restore_finish.alone_line', lineParams: { circles: 'Alleen' }, buttonKey: 'circle.restore_finish.alone_button' });
    expect(v.retry).toBe(true);
  });
  it('none proposed, or another outcome: no line', () => {
    expect(restoreFinishOutcome(held({ heldCircles: [{ id: 'b', name: 'Met Cas' }] }), { t }).alone).toBeNull();
    expect(restoreFinishOutcome({ produces: { intent: 'lost' }, steps: { retire: { outcome: 'ok', out: {} } } }, { t }).alone).toBeNull();
  });
  it('the tap asks once per circle and gathers what was lifted and what was refused', async () => {
    const calls = [];
    const callSkill = async (app, op, args) => { calls.push([app, op, args.circleId]); return args.circleId === 'a' ? { lifted: ['a'], refused: [] } : { lifted: [], refused: [{ circleId: args.circleId, reason: 'not-held' }] }; };
    expect(await confirmAloneIn(callSkill, ['a', 'c'])).toEqual({ lifted: ['a'], refused: [{ circleId: 'c', reason: 'not-held' }] });
    expect(calls).toEqual([['household', 'confirmAloneInCircles', 'a'], ['household', 'confirmAloneInCircles', 'c']]);
  });
});
