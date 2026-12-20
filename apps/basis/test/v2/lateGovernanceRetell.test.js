/**
 * Whom a governance statement is told again to (lateRecipientWaits.js). A vote goes to the member it did not reach. A
 * report goes to its readers alone, the admins and the one who filed it, worked out at that moment: also when all that
 * is left of the first fan is a held copy that was dropped, which says nothing about who the readers were.
 */
import { describe, it, expect } from 'vitest';
import { createLateRecipientWaits } from '../../src/core/agent/lateRecipientWaits.js';

const C = 'kring';
const row = (name, role = 'member') => ({ webid: name, role, circleAddress: `addr-${name}` });
const st = (kind, subject, payload = {}) => ({ body: { kind, subject, hash: `h-${kind}-${subject}`, payload }, sig: 's' });
const tick = () => new Promise((r) => { setTimeout(r, 0); });

function device({ rows, statements = [] }) {
  const sent = [];
  const state = { rows };
  const waits = createLateRecipientWaits({
    deviceLog: { query: () => [], append() {} },
    callSkill: async (_app, op, args) => {
      if (op === 'listGroupMembers') return { members: state.rows };
      sent.push({ op, args }); return { outcomes: [] };
    },
    circleAddressFor: () => 'addr-me', circleSelfRef: () => 'me', myKey: () => 'me', canTell: () => true,
    governanceStatements: () => statements,
  });
  return { waits, sent, state };
}
const dropped = (subtype, event) => ({ subtype, circleId: C, event, msgId: `gov:${event.body.hash}` });
const FILED = st('report-file', 'r1', { by: 'bram', targetRef: 'cato' });
const CLOSED = st('report-resolve', 'r1', { outcome: 'dismissed' });
const ROWS = [row('anna', 'admin'), row('bram'), row('cato')];

describe('a governance statement told again', () => {
  it('a vote goes to the member whose address landed later, the same statement under the same id', async () => {
    const { waits, sent, state } = device({ rows: [row('anna', 'admin'), { webid: 'cato', role: 'member' }] });
    const vote = st('vote', 'p1', { voter: 'bram' });
    await waits.contentFanStarts('broadcastCircleGovernance', { groupId: C, event: vote, msgId: 'gov:h-vote-p1' });
    state.rows = [row('anna', 'admin'), row('cato')];
    waits.tellLateRecipients(C); await tick(); await tick();
    expect(sent).toEqual([{ op: 'broadcastCircleGovernance', args: expect.objectContaining({ groupId: C, event: vote, msgId: 'gov:h-vote-p1', only: ['cato'] }) }]);
  });

  it.each([
    ['a filing, to an admin', FILED, 'anna', ['anna']],
    ['a filing, to the one who filed it', FILED, 'bram', ['bram']],
    ['a resolution, to the one who filed the report it closes', CLOSED, 'bram', ['bram']],
  ])('a dropped copy of %s, goes to them alone', async (_n, event, who, to) => {
    const { waits, sent } = device({ rows: ROWS, statements: [FILED] });
    await waits.lateRecipients.heldRefused({ addr: `addr-${who}`, payload: dropped('circle-report-broadcast', event) });
    await waits.lateRecipients.reinstated(`addr-${who}`);
    expect(sent.map(({ op, args }) => [op, args.event, args.msgId, args.to])).toEqual([['broadcastCircleReport', event, `gov:${event.body.hash}`, to]]);
  });

  it('a report whose reader is no admin any more goes to nobody', async () => {
    const { waits, sent, state } = device({ rows: ROWS, statements: [FILED] });
    await waits.lateRecipients.heldRefused({ addr: 'addr-anna', payload: dropped('circle-report-broadcast', FILED) });
    state.rows = [row('anna'), row('bram'), row('cato')];
    await waits.lateRecipients.reinstated('addr-anna');
    expect(sent).toEqual([]);
  });

  it('a report whose reader cannot be named goes to the readers, never to the whole circle', async () => {
    const { waits, sent } = device({ rows: ROWS, statements: [FILED] });
    await waits.lateRecipients.heldRefused({ addr: 'addr-nobody-on-the-roster', payload: dropped('circle-report-broadcast', FILED) });
    await waits.lateRecipients.reinstated('addr-nobody-on-the-roster');
    expect(sent.map(({ args }) => args.to)).toEqual([['anna', 'bram']]);
  });

  it('a report is not told to a late member who may not read it', async () => {
    const { waits, sent, state } = device({ rows: [row('anna', 'admin'), row('bram')], statements: [FILED] });
    await waits.contentFanStarts('broadcastCircleReport', { groupId: C, event: FILED, msgId: 'gov:x', to: ['anna', 'bram'] });
    state.rows = ROWS;
    waits.tellLateRecipients(C); await tick(); await tick();
    expect(sent).toEqual([]);
  });
});
