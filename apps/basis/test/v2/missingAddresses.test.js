/**
 * An ask that names members the asker has no address for brings the asker's own announcement, and whoever answers passes
 * THAT one on: only for the address the ask came from and the member that address belongs to, only to the members named,
 * and after taking it through its own announce door.
 */
import { describe, it, expect, vi } from 'vitest';
import { missingAddressHooks } from '../../src/v2/missingAddresses.js';
import { makeGovernanceCatchUp } from '../../src/v2/governanceCatchUp.js';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from '../../src/v2/membershipRail.js';

const C = 'c1';
const row = (name, o = {}) => ({ webid: name, circleAddress: `${name}-at`, circleAddressProof: `${name}-proof`, memberProof: `${name}-word`, ...o });
const own = (o = {}) => ({ circleId: C, memberWebid: 'cas', circleAddress: 'cas-at', circleAddressProof: 'cas-proof', memberProof: 'cas-word', ...o });

// the own announce door: taken, the asker's row holds what the announcement proved (its address, its proofs, its word)
const doorTakes = (casRow) => async ({ payload }) => {
  const [an] = payload.announcements;
  Object.assign(casRow, { circleAddress: an.circleAddress, circleAddressProof: an.circleAddressProof, memberProof: an.memberProof });
};
const answerer = (casRow = row('cas', { memberProof: null }), { door = 'takes' } = {}) => {
  const order = []; const fanned = [];
  const agent = {
    identity: { chat: { pubKey: 'dee' } },
    callSkill: async (_app, op, a) => {
      if (op === 'listGroupMembers') return { members: [row('dee'), row('bo'), casRow] };
      if (op === 'broadcastCircleAddresses') { order.push('passed on'); fanned.push(a); }
      return { ok: true };
    },
    takePeerMessage: vi.fn(async (m) => { order.push('own door'); if (door === 'takes') await doorTakes(casRow)(m); }),
  };
  const sent = [];
  const { tellAddresses } = missingAddressHooks({ agent, sendToPeer: async (to, p) => { sent.push([to, p]); } });
  return { agent, order, fanned, sent, tell: (o = {}) => tellAddresses({ circleId: C, to: 'cas-at', names: ['bo'], ...o }) };
};

describe('whoever answers an ask that names somebody', () => {
  it('takes the asker\'s announcement through its own door, then passes it on to the one named', async () => {
    const a = answerer(); await a.tell({ own: own() });
    expect(a.order).toEqual(['own door', 'passed on']);
    expect(a.agent.takePeerMessage.mock.calls[0][0]).toMatchObject({ from: 'cas-at', payload: { subtype: 'circle-address-announce', circleId: C, announcements: [own()] } });
    expect(a.fanned).toEqual([{ groupId: C, announcements: [own()], to: ['bo'] }]);
    expect(a.sent.map(([to, p]) => [to, p.announcements.map((x) => x.memberWebid)])).toEqual([['cas-at', ['bo']]]);
  });
  it('an announcement for another address or another circle is not looked at; one naming another member is not passed on', async () => {
    for (const bad of [own({ circleAddress: 'eve-at' }), own({ circleId: 'c2' }), 'text', [own()]]) {
      const a = answerer(); await a.tell({ own: bad });
      expect(a.agent.takePeerMessage).not.toHaveBeenCalled();
      expect(a.fanned[0].announcements).toMatchObject([{ memberWebid: 'cas', circleAddress: 'cas-at' }]);
      expect(a.fanned[0].announcements[0]).not.toBe(bad);
    }
    const a = answerer(); await a.tell({ own: own({ memberWebid: 'bo' }) });
    expect(a.fanned[0].announcements.map((x) => x.memberWebid)).toEqual(['cas']);
  });
  it('an ask without one is answered from its own list, as before', async () => {
    const a = answerer(row('cas')); await a.tell();
    expect(a.agent.takePeerMessage).not.toHaveBeenCalled();
    expect(a.fanned[0].announcements).toMatchObject([{ memberWebid: 'cas', memberProof: 'cas-word' }]);
  });
  it('passes on only the announcement\'s known fields: an oversized extra is never carried on', async () => {
    const big = 'x'.repeat(1_000_000);
    const a = answerer(); await a.tell({ own: own({ junk: big, personaProperties: { name: big } }) });
    const passed = a.fanned[0].announcements[0];
    expect(passed).toMatchObject({ memberWebid: 'cas', circleAddress: 'cas-at', memberProof: 'cas-word' });
    expect(JSON.stringify(a.fanned).length, 'what is carried on is the size of an announcement').toBeLessThan(2_000);
  });
  it('what its own door refused is not passed on: the asker\'s word is carried only once this device took it', async () => {
    const a = answerer(row('cas', { memberProof: null }), { door: 'refuses' }); await a.tell({ own: own() });
    expect(a.fanned[0]?.announcements?.[0]?.memberProof ?? null).toBeNull();
  });
  it('a door that fails does not stop the answer', async () => {
    const a = answerer(); a.agent.takePeerMessage.mockRejectedValue(new Error('no')); await a.tell({ own: own() });
    expect(a.sent.length).toBe(1);
  });
});

describe('the ask itself', () => {
  const asking = async (missing) => {
    const wire = []; const build = vi.fn(() => own());
    const cu = makeGovernanceCatchUp({
      rail: { storedStatements: () => [], ingest: async () => ({ ok: true }) }, subtypes: MEMBERSHIP_CATCHUP_SUBTYPES,
      sendToPeer: async (_to, p) => { wire.push(p); }, noAddressFor: async () => missing, ownAnnouncementFor: build,
    });
    await cu.requestCircle(C, { callSkill: async () => ({ members: [row('dee')] }) });
    return { wire, build };
  };
  it('carries the own announcement when it names somebody, and nothing more on the wire when nobody is missing', async () => {
    expect((await asking(['bo'])).wire).toMatchObject([{ noAddressFor: ['bo'], announcement: own() }]);
    const { wire, build } = await asking([]);
    expect(wire.length).toBe(1); expect(Object.keys(wire[0]).sort()).toEqual(['circleId', 'subtype']); expect(build).not.toHaveBeenCalled();
  });
});
