/**
 * "PEOPLE MAY ASK ME", per offering per circle: listed only for what this circle sees (asking needs showing), written
 * through the one disclosure op, which itself refuses asking for something that is not shown.
 */
import { describe, it, expect, vi } from 'vitest';
import { setDisclosure, createDisclosurePolicy } from '@onderling/agent-registry';
import { setProfileDisclosure } from '../../../agents/src/cores.js';
import { agentsManifest } from '../../../agents/manifest.js';
import { buildMijViewModel } from '../../src/v2/personaView.js';
import { setMayAsk } from '../../src/v2/offeringAskList.js';

const C = 'circle-1';
const driver = (kind, text) => ({ kind, text, tags: [] });
const ann = (disclosure) => ({ id: 'default', name: 'Ann', properties: { fiets: driver('offering', 'Fietsen maken'), boor: driver('offering', 'Boormachine'), schaken: driver('hobby', 'Schaken') }, disclosure });
const shown = (keys, more = {}) => keys.reduce((p, k) => setDisclosure(p, C, k, { enabled: true, ...more }), createDisclosurePolicy());
const askingIn = (disclosure, circles = [{ id: C }]) => buildMijViewModel({ personas: [ann(disclosure)], circles }).circles.map((c) => c.asking);

describe('the rows', () => {
  it('one per offering the circle sees, off until switched on; a hobby is not something to ask for', () => {
    expect(askingIn(shown(['fiets', 'schaken']))).toEqual([[{ personaId: 'default', key: 'fiets', text: 'Fietsen maken', on: false }]]);
    expect(askingIn(shown(['fiets'], { requestable: true }))[0][0].on).toBe(true);
  });
  it('nothing shown, no row, whatever the switch says; and it is per circle', () => {
    expect(askingIn(setDisclosure(createDisclosurePolicy(), C, 'boor', { requestable: true }))).toEqual([[]]);
    expect(askingIn(shown(['fiets']), [{ id: C }, { id: 'c2' }]).map((r) => r.length)).toEqual([1, 0]);
  });
});

describe('the write', () => {
  const store = (disclosure) => ({ registry: { list: async () => [] }, profiles: { getDisclosure: async () => disclosure, setDisclosure: vi.fn(async () => {}) } });
  const args = (o) => ({ id: 'default', contextId: C, key: 'boor', ...o });

  it('asking for something not shown is refused by the op, and nothing is written', async () => {
    const s = store(createDisclosurePolicy());
    expect(await setProfileDisclosure(s, args({ requestable: true }))).toMatchObject({ ok: false, reason: 'ask-needs-show' });
    expect(await setProfileDisclosure(s, args({ requestable: true, enabled: false }))).toMatchObject({ ok: false, reason: 'ask-needs-show' });
    expect(s.profiles.setDisclosure).not.toHaveBeenCalled();
  });
  it('shown already, or shown in the same call: written; switching off never needs showing', async () => {
    expect((await setProfileDisclosure(store(shown(['boor'])), args({ requestable: true }))).ok).toBe(true);
    expect((await setProfileDisclosure(store(createDisclosurePolicy()), args({ requestable: true, enabled: true }))).ok).toBe(true);
    expect((await setProfileDisclosure(store(createDisclosurePolicy()), args({ requestable: false }))).ok).toBe(true);
  });
  it('the op declares the switch, and the shared write goes through it', async () => {
    expect(agentsManifest.operations.find((o) => o.id === 'setProfileDisclosure').params.map((p) => p.name)).toContain('requestable');
    const callSkill = vi.fn(async () => ({ ok: false, reason: 'ask-needs-show' }));
    expect(await setMayAsk({ callSkill, circleId: C, key: 'boor', on: true })).toEqual({ ok: false, reason: 'ask-needs-show' });
    expect(callSkill).toHaveBeenCalledWith('agents', 'setProfileDisclosure', { id: 'default', contextId: C, key: 'boor', requestable: true });
  });
});
