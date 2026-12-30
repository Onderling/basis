/**
 * A REPORT NEVER REACHES THE MEMBER IT IS ABOUT, ALSO WHEN THAT MEMBER IS AN ADMIN. Ada and Dee are admins, Bo is a
 * member who reports Dee. The report goes to Ada and to Bo, never to Dee: not by the fan, not by the catch-up serve,
 * not as the outcome, and Dee's own list does not show it. In a circle whose only admin is the member reported, nobody
 * else could read it: the reporter is told first and nothing is sent.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../../src/eventLog.js';
import { makeGovernanceRail, bindCircleGovernance } from '../../src/v2/governanceAppWiring.js';
import { makeGovernanceCatchUp } from '../../src/v2/governanceCatchUp.js';
import { narrowReportStatements } from '../../src/v2/reportLane.js';
import { makeCircleReports } from '../../src/v2/reportHost.js';
import { reportEvent } from '../../src/v2/reportModel.js';
import { governanceActFact, GOVERNANCE_ACTS } from '../../src/v2/governanceActs.js';

const CIRCLE = 'kring-meldingen';

async function circleOf(roles) {
  const people = {};
  for (const [name, role] of Object.entries(roles)) {
    people[name] = { webid: `webid:${name}`, role, id: await AgentIdentity.generate(new VaultMemory()) };
  }
  const roster = Object.values(people).map((p) => ({ webid: p.webid, role: p.role, circleAddress: p.id.pubKey }));
  const callSkill = async (app, op) => (app === 'pinboard' && op === 'listGroupMembers' ? { members: roster.map((r) => ({ ...r })) } : {});
  for (const p of Object.values(people)) {
    p.log = new EventLog({ initial: [], muted: [] });
    p.rail = makeGovernanceRail({ eventLog: p.log, circleIdentityFor: async () => p.id, myRef: p.webid, callSkill });
  }
  return { people, callSkill };
}

const govOf = (p, callSkill, fanned) => bindCircleGovernance({
  eventLog: p.log, callSkill, getPolicy: async () => ({}), myRef: p.webid, genId: () => 'rep-x',
  circleIdentityFor: async () => p.id, broadcast: (channel, circleId, statement, opts) => fanned.push({ channel, statement, to: opts?.to }),
});

describe('a report about an admin', () => {
  it('a member report about an admin fans to the other admins and the reporter, never to that admin', async () => {
    const { people: { ada, bo, dee }, callSkill } = await circleOf({ ada: 'admin', bo: 'member', dee: 'admin' });
    const fanned = [];
    const r = await govOf(bo, callSkill, fanned).reports.file({ circleId: CIRCLE, targetType: 'member', targetRef: dee.webid, reason: 'scheldt' });
    expect(r.ok).toBe(true);
    expect(fanned).toHaveLength(1);
    expect(fanned[0].to.sort()).toEqual([ada.webid, bo.webid].sort());
  });

  it('a message report names its writer; an admin who wrote it is not among the readers', async () => {
    const { people: { ada, bo, dee }, callSkill } = await circleOf({ ada: 'admin', bo: 'member', dee: 'admin' });
    const fanned = [];
    await govOf(bo, callSkill, fanned).reports.file({ circleId: CIRCLE, targetType: 'message', targetRef: 'msg-1', about: dee.webid, reason: 'scheldt' });
    expect(fanned[0].to.sort()).toEqual([ada.webid, bo.webid].sort());
    expect(fanned[0].statement.body.payload.about, 'the filing says whom it is about, signed').toBe(dee.webid);
  });

  it("the outcome goes to the reporter and the admins, not to the admin it was about; the catch-up serve keeps it from them", async () => {
    const { people: { ada, bo, dee }, callSkill } = await circleOf({ ada: 'admin', bo: 'member', dee: 'admin' });
    const fannedBo = [];
    await govOf(bo, callSkill, fannedBo).reports.file({ circleId: CIRCLE, targetType: 'member', targetRef: dee.webid, reason: 'scheldt' });
    await ada.rail.ingest(CIRCLE, fannedBo[0].statement);
    const fannedAda = [];
    const adaGov = govOf(ada, callSkill, fannedAda);
    await adaGov.reports.dismiss({ circleId: CIRCLE, reportId: 'rep-x' });
    expect(fannedAda).toHaveLength(1);
    expect(fannedAda[0].to.sort()).toEqual([ada.webid, bo.webid].sort());

    const sent = [];
    const cu = makeGovernanceCatchUp({ mayServe: () => true, rail: ada.rail,
      sendToPeer: async (to, payload) => { sent.push({ to, payload }); },
      narrowServe: (statements, who) => narrowReportStatements(statements, who, { callSkill }) });
    const servedTo = async (p) => {
      sent.length = 0;
      await cu.onRequest(p.id.pubKey, { subtype: cu.subtypes.request, circleId: CIRCLE });
      return (sent[0]?.payload?.statements ?? []).length;
    };
    expect(await servedTo(dee), 'the admin the report is about').toBe(0);
    expect(await servedTo(bo)).toBe(2);
    expect(await servedTo(ada)).toBe(2);
  });

  it("an admin's own list leaves out a report about themselves, should one reach their device", async () => {
    const events = [reportEvent({ reportId: 'r1', targetType: 'member', targetRef: 'webid:dee', reason: 'x', by: 'webid:bo', about: 'webid:dee', at: 1 }),
      reportEvent({ reportId: 'r2', targetType: 'member', targetRef: 'webid:cor', reason: 'y', by: 'webid:bo', at: 2 })];
    const host = makeCircleReports({ readReportEvents: async () => events, appendReportEvent: async () => {}, newReportId: () => 'n', localActorRef: 'webid:dee', isAdmin: async () => true });
    const { open } = await host.list(CIRCLE);
    expect(open.map((r) => r.reportId)).toEqual(['r2']);
  });
});

describe('a report only the member reported could read', () => {
  it('is not sent, and the reporter can be told before writing it', async () => {
    const { people: { ada, bo }, callSkill } = await circleOf({ ada: 'admin', bo: 'member' });
    const fanned = [];
    const gov = govOf(bo, callSkill, fanned);
    expect(await gov.reports.reaches({ circleId: CIRCLE, targetType: 'member', targetRef: ada.webid })).toEqual({ ok: false, reason: 'no-reader' });
    const r = await gov.reports.file({ circleId: CIRCLE, targetType: 'message', targetRef: 'msg-1', about: ada.webid, reason: 'scheldt' });
    expect(r).toEqual({ ok: false, reason: 'no-reader' });
    expect(fanned).toEqual([]);
    expect(bo.rail.storedStatements(CIRCLE)).toEqual([]);
    expect(governanceActFact(GOVERNANCE_ACTS['reports.file'], r)?.key).toBe('circle.governance.act.report_no_reader');
  });

  it('a report about another member in that circle still goes to the admin', async () => {
    const { people: { ada, bo, cor }, callSkill } = await circleOf({ ada: 'admin', bo: 'member', cor: 'member' });
    const fanned = [];
    const gov = govOf(bo, callSkill, fanned);
    expect((await gov.reports.reaches({ circleId: CIRCLE, targetType: 'member', targetRef: cor.webid })).ok).toBe(true);
    expect((await gov.reports.file({ circleId: CIRCLE, targetType: 'member', targetRef: cor.webid, reason: 'x' })).ok).toBe(true);
    expect(fanned[0].to.sort()).toEqual([ada.webid, bo.webid].sort());
  });
});
