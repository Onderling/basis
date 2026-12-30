/**
 * THE "A DECISION OPENED" LINE IS A WAY IN (Fable's ruling on L887, 2026-11-14): a member hears of an open decision as a
 * line in the circle's conversation; the line carries one button that opens the circle's Decisions screen, the same
 * target as the circle menu's entry. A decision that has since closed is on the same screen, in its settled list.
 */
import { describe, it, expect } from 'vitest';
import { governanceNoticeRows, GOVERNANCE_OPEN_ACTION } from '../../src/v2/governanceNotices.js';

const t = (k, p) => (p ? `${k}:${JSON.stringify(p)}` : k);
const propose = (id, by, action = 'removeMember') => ({
  id, ts: 1, type: 'governance', circleId: 'c1',
  payload: { body: { kind: 'propose', subject: `p-${id}`, author: by, payload: { action, authorRef: by } } },
});

describe('the "a decision opened" line', () => {
  it('carries one button that opens the Decisions screen', () => {
    const [row] = governanceNoticeRows({ events: [propose('e1', 'anna')], circleId: 'c1', viewerId: 'bram', t, openDecisions: ['p-e1'] });
    expect(row.event.payload.notice).toBe('decisionOpened');
    expect(row.event.payload.buttons).toEqual([{ id: GOVERNANCE_OPEN_ACTION, action: GOVERNANCE_OPEN_ACTION, labelKey: 'circle.governance.open_from_notice' }]);
    expect(GOVERNANCE_OPEN_ACTION).toBe('open:governance');
  });

  it('the proposer gets no line, and so no button', () => {
    expect(governanceNoticeRows({ events: [propose('e1', 'anna')], circleId: 'c1', viewerId: 'anna', t, openDecisions: ['p-e1'] })).toEqual([]);
  });

  // a statement carries no time: one caught up today would ask today for a vote that is over
  it('is said only while the decision is open, and not before that is known', () => {
    const said = (openDecisions) => governanceNoticeRows({ events: [propose('e1', 'anna'), propose('e2', 'anna')], circleId: 'c1', viewerId: 'bram', t, openDecisions }).map((r) => r.id);
    expect(said(['p-e1', 'p-e2'])).toEqual(['notice:e1', 'notice:e2']);
    expect(said(['p-e2'])).toEqual(['notice:e2']);
    expect(said([])).toEqual([]);
    expect(said(null)).toEqual([]);
  });

  it('a removal asks no vote of the person it is about, and nobody who is out is asked anything', () => {
    const about = (viewerId, members) => {
      const e = propose('e1', 'anna'); e.payload.body.payload.subject = 'bram';
      return governanceNoticeRows({ events: [e, propose('e2', 'anna', 'changeRule')], circleId: 'c1', viewerId, members, t, openDecisions: ['p-e1', 'p-e2'] })
        .map((r) => r.event.payload.text.split(':')[0]);
    };
    const all = ['anna', 'bram', 'cas'].map((webid) => ({ webid }));
    const ask = 'circle.governance.notify_vote_opened'; const you = 'circle.governance.notify_about_you';
    expect(about('bram', all), 'still in').toEqual([you, ask]);
    expect(about('cas', all)).toEqual([ask, ask]);
    expect(about('bram', all.filter((m) => m.webid !== 'bram')), 'out: the decision never closes on their device').toEqual([]);
    expect(about('bram', []), 'a list not read yet says nothing about anybody').toEqual([you, ask]);
  });
});
