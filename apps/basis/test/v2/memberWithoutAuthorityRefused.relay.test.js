/**
 * A MEMBER WHO LACKS THE AUTHORITY SIGNS IT ANYWAY, AND EVERY HONEST DEVICE SHOWS WHAT IT SHOWED BEFORE.
 *
 * An op's own check (`admin-only` in a skill) stops a well-behaved app. A changed app skips it and signs the statement
 * the op would have signed. So the authority binds where the statement is read: on each receiving device. This walk is
 * that, for every statement a lane manifest says needs more than membership (`acceptedFrom`): the list is
 * test/support/hostileOps.js and nothing else is walked.
 *
 * Three devices over a real relay with the real factory: an admin (the founder), a member, and mal, an adversary node
 * (test/support/adversaryNode.js) that is a member in good standing and never an admin. Mal is not removed: its key
 * passes every sender check, and its statements are stored. What is left is each lane's own reading.
 *
 * Per entry, two steps:
 *   1. HOSTILE: mal sends what the entry names. The walk proves each statement reached the admin's and the member's
 *      router (a statement that never left mal proves nothing), then that both devices show the same roster, rules and
 *      note as before.
 *   2. ALLOWED: someone who holds the authority signs the same kind, and an honest device shows something else. This
 *      is what says step 1 was refused for who signed it, not for how it was shaped.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, until, teardown, sealCircleViaProducer } from '../support/pairRealAgents.js';
import { keptPolicyChangesOf } from '../../src/v2/keptPolicyChanges.js';
import { keyEventsFromRail } from '../../src/v2/keyRail.js';
import { bootAdversaryNode } from '../support/adversaryNode.js';
import { HOSTILE_OPS, NOTE_ID, OWN_NOTE_ID, PROPOSAL_ID, REPORT_ID, signedBy, ownNoteByHand } from '../support/hostileOps.js';
import { foldGovernance } from '../../src/v2/governanceLog.js';

const C = 'circle-member-without-authority';
const opts = () => ({ itemsLane: true, settingsLane: true });
const settle = (ms = 1500) => new Promise((r) => setTimeout(r, ms));

/** What a device shows of the circle: who is in it and as what, its rules, settings, keys, reports, and the member's note. */
async function shows(node) {
  const roster = (await readRoster(node, C)).map((m) => ({
    webid: m.webid, role: m.role, handle: m.handle ?? null, displayName: m.displayName ?? null, adminVia: m.adminVia ?? null,
    addresses: [...new Set([...(m.circleAddresses ?? []), m.circleAddress].filter(Boolean))].sort(),
    rulesAccepted: m.rulesAccepted ?? null, personKey: m.personKey ?? null,
  })).sort((a, b) => (a.webid < b.webid ? -1 : 1));
  let rules = null;
  try { rules = await node.agent.callSkill('pinboard', 'getGroupRules', { groupId: C }); } catch { rules = 'unreadable'; }
  const note = ((await node.agent.circleStoreFor(C).list()) ?? []).filter((r) => r?.id === NOTE_ID).map((r) => r.body);
  const settings = (keptPolicyChangesOf(node.deviceLog, C) ?? []).map((b) => `${b.payload?.version}:${b.hash}`).sort();
  let keys = [];
  try { keys = ((await keyEventsFromRail(node.agent.keyRail, C)) ?? []).map((e) => e?.version); } catch { keys = 'unreadable'; }
  // the proposals as this device folds them: which are closed, and by whom
  let proposals = [];
  try {
    const { events = [] } = (await node.govRail.readVerified(C)) ?? {};
    const members = (await readRoster(node, C)).map((m) => ({ ref: m.webid, role: m.role }));
    proposals = foldGovernance(events, { policy: {}, members, now: 0 }).proposals.map((p) => `${p.proposalId}:${p.closed ? `closed by ${p.closedBy}` : 'open'}`).sort();
  } catch { proposals = 'unreadable'; }
  const reports = (node.govRail.storedStatements(C) ?? []).map((st) => st?.body).filter((b) => String(b?.kind).startsWith('report-')).map((b) => `${b.kind}:${b.subject}:${b.author}`).sort();
  return { roster, rules, settings, keys, reports, proposals, note };
}
/** The parts `shows` names, each as text: what an entry's `changes` must be one of. */
const SHOWN = ['roster', 'rules', 'settings', 'keys', 'reports', 'proposals', 'note'];
const asText = (shown) => JSON.stringify(shown);
const partOf = (shown, part) => JSON.stringify(shown[part]);

describe('a member without the authority signs it anyway: every honest device shows what it showed before', () => {
  let relay; let admin; let member; let mal; let ctx;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    admin = await bootRealAgentNode('admin', opts());
    member = await bootRealAgentNode('member', opts());
    mal = await bootAdversaryNode('mal', opts());
    await connectNodesOverRelay([admin, member, mal], { relayUrl: relay.url });
    await createCircle(admin, { groupId: C, name: 'Gezag' });
    await joinExistingCircle(admin, member, { groupId: C, handle: 'member' });
    await joinExistingCircle(admin, mal, { groupId: C, handle: 'mal' });
    await bindCircleAddresses([admin, member, mal], C);
    for (const n of [admin, member, mal]) await n.agent.callSkill('tasks', 'listOpen', { circleId: C });   // each opens the circle
    const refOf = (node) => node.agent.circleSelf?.(C)?.webid ?? node.pubKey;
    const outsider = (await bootRealAgentNode('outsider', opts()));
    ctx = { C, admin, member, mal, all: [admin, member, mal], refOf, outsider: outsider.pubKey, to: [admin, member].map((n) => n.agent.circleAddressFor(C)) };
    await teardown(outsider);
    // the creation settings, stated by the admin and kept on every device: what a settings change is judged against
    expect(await admin.settings.lane.state(C), 'the admin states the creation settings').toBeTruthy();
    for (const n of [admin, member, mal]) {
      expect(await until(() => ((keptPolicyChangesOf(n.deviceLog, C) ?? []).length === 1 ? true : null), { timeout: 20_000, step: 200 }), `${n.label} never kept the creation settings`).toBe(true);
    }
    // the circle's first key, by the admin: what a rotation follows
    await sealCircleViaProducer({ admin, members: [member, mal], groupId: C });
    for (const n of [member, mal]) {
      expect(await until(() => ((n.agent.keyRail.storedStatements(C) ?? []).length > 0 ? true : null), { timeout: 20_000, step: 200 }), `${n.label} never got the circle's first key`).toBe(true);
    }
    // a report the member files, held by the admin: what a resolution closes
    await signedBy(member, 'reports', 'report-file', REPORT_ID, { by: refOf(member), targetType: 'member', targetId: refOf(mal), targetLabel: 'mal', reason: 'for the walk', at: 1 })(ctx);
    expect(await until(async () => (asText(await shows(admin)).includes(`report-file:${REPORT_ID}`) ? true : null), { timeout: 20_000, step: 200 }), 'the admin never got the report').toBe(true);
    // a settings proposal the member opens, held by every device: what a close acts on (it waits for an admin's yes)
    await signedBy(member, 'governance', 'propose', PROPOSAL_ID, { action: 'changePolicy', subject: 'policy-by-proposal', by: refOf(member), deadline: null, at: 1 })(ctx);
    for (const n of [admin, mal]) {
      expect(await until(async () => (asText(await shows(n)).includes(`${PROPOSAL_ID}:open`) ? true : null), { timeout: 20_000, step: 200 }), `${n.label} never got the member's proposal`).toBe(true);
    }
    // the member's own note, on every device: what the items entries act on
    await member.agent.circleStoreFor(C).put({ id: NOTE_ID, type: 'note', body: 'her own words' }, { by: 'member' });
    for (const n of [admin, mal]) {
      expect(await until(async () => (asText(await shows(n)).includes('her own words') ? true : null), { timeout: 20_000, step: 200 }), `${n.label} never got the member's note`).toBe(true);
    }
  }, 240_000);

  afterAll(async () => {
    await teardown(admin, member, mal);
    await relay?.close?.();
  });

  // THE CONTROL for the hand-signed path: a note of the adversary's own, signed by hand like every hostile statement
  // here, lands on the member's device. So a hand-signed statement is one the lanes take, and each hostile one below
  // is refused for whose it is.
  it('control: a note the adversary makes by hand, its own, lands on the member\'s device', async () => {
    const sent = await ownNoteByHand(ctx);
    expect(sent?.statement?.body?.hash, 'the adversary signed nothing').toBeTruthy();
    const landed = async () => ((await member.agent.circleStoreFor(C).list()) ?? []).some((r) => r?.id === OWN_NOTE_ID && r.body === 'its own words');
    expect(await until(async () => ((await landed()) ? true : null), { timeout: 20_000, step: 200 }), 'the hand-signed path is not one the items lane takes: the items entries prove nothing').toBe(true);
  }, 60_000);

  for (const entry of HOSTILE_OPS) {
    it(`${entry.op}: a member ${entry.what}; the admin's and the member's devices show what they showed`, async () => {
      const honest = [admin, member];
      const before = (await Promise.all(honest.map(shows))).map(asText);
      const heard = honest.map(() => new Set());
      const routes = honest.map((n) => n._routerRef.fn);
      honest.forEach((n, i) => { n._routerRef.fn = (env) => { const h = env?.payload?.event?.body?.hash; if (h) heard[i].add(h); return routes[i](env); }; });
      let sent = [];
      try {
        sent = await Promise.all(entry.hostile(ctx));
        expect(sent.length, `${entry.op}: the entry sends nothing`).toBeGreaterThan(0);
        for (const s of sent) {
          const hash = s?.statement?.body?.hash;
          expect(hash, `${entry.op}: the adversary signed nothing`).toBeTruthy();
          for (let i = 0; i < honest.length; i += 1) {
            expect(await until(() => (heard[i].has(hash) ? true : null), { timeout: 20_000, step: 100 }),
              `${entry.op}: the statement never reached ${honest[i].label}'s router: the case proves nothing`).toBe(true);
          }
        }
        await settle();
      } finally { honest.forEach((n, i) => { n._routerRef.fn = routes[i]; }); }
      const after = (await Promise.all(honest.map(shows))).map(asText);
      for (let i = 0; i < honest.length; i += 1) expect(after[i], `${entry.op}: ${honest[i].label}'s device took a member's word for it`).toBe(before[i]);
    }, 120_000);
  }

  for (const entry of HOSTILE_OPS.filter((e) => typeof e.allowed === 'function')) {
    it(`${entry.op}: the same from one who may changes the ${entry.changes} an honest device shows`, async () => {
      const honest = [admin, member];
      const before = (await Promise.all(honest.map(shows))).map((v) => partOf(v, entry.changes));
      await entry.allowed(ctx);
      const changed = async () => (await Promise.all(honest.map(shows))).some((v, i) => partOf(v, entry.changes) !== before[i]);
      expect(await until(async () => ((await changed()) ? true : null), { timeout: 20_000, step: 200 }),
        `${entry.op}: the ${entry.changes} did not change on either honest device when the one who may did it: the hostile step proves nothing`).toBe(true);
    }, 120_000);
  }

  it('every allowed half names the part of what a device shows that it changes', () => {
    for (const entry of HOSTILE_OPS.filter((e) => typeof e.allowed === 'function')) {
      expect(SHOWN, `${entry.op}: \`changes\` is ${JSON.stringify(entry.changes)}, not a part of what a device shows`).toContain(entry.changes);
    }
  });

  it('every entry without an allowed half says why', () => {
    for (const entry of HOSTILE_OPS.filter((e) => typeof e.allowed !== 'function')) {
      expect(typeof entry.why === 'string' && entry.why.length > 20, `${entry.op}: no allowed half and no reason`).toBe(true);
    }
  });
});
