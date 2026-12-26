/**
 * THE PERSONA PANEL TELLS A LOAD STILL RUNNING FROM ONE THAT FAILED: no model yet is "Loading…", a model that says
 * it is not ok is "Your personas aren't available.", and only an ok model paints the panel. One decision, both shells.
 */
import { describe, it, expect } from 'vitest';
import { mijPanelState, buildMijViewModel } from '../../src/v2/personaView.js';

describe('what the persona panel shows for its model', () => {
  it('none yet (the first load still runs): the loading word', () => {
    expect(mijPanelState(null)).toEqual({ show: 'loading', key: 'circle.loading' });
    expect(mijPanelState(undefined)).toEqual({ show: 'loading', key: 'circle.loading' });
  });
  it('a load that failed: the failure line', () => {
    expect(mijPanelState({ ok: false })).toEqual({ show: 'unavailable', key: 'circle.mij.unavailable' });
    expect(mijPanelState(buildMijViewModel({ personas: [] })).show).toBe('unavailable');
  });
  it('an ok model: the panel', () => {
    expect(mijPanelState(buildMijViewModel({ personas: [{ id: 'default', name: 'default', properties: {}, disclosure: { perContext: {} } }], circles: [] }))).toEqual({ show: 'panel', key: null });
  });
});
