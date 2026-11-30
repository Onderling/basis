/**
 * A RELAY THAT MEDDLES (tamper scenarios before the alpha, Frits 2026-11-30: "I want the alpha to be mostly safe"):
 * what a relay can do WITHOUT a key, against members who must hold their roster true. The relay sees sealed frames
 * only; it can send one twice, send them out of order, or not send them at all. Three honest devices in one circle,
 * the relay in between; the member who speaks renames on the membership lane (`member-props`).
 *
 *   REPLAY:   frames of an old rename sent again after a newer one folded: every roster keeps the newer name, and no
 *             device stores the statement twice.
 *   REORDER:  two renames held and sent last-first: every roster ends on the later name.
 *   WITHHOLD: one rename dropped for everyone; the member speaks again later: every device ends on the latest name,
 *             and whether the withheld statement itself is fetched afterwards is READ and said (a catch-up by gap).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, until, teardown } from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { primeCircleSecurity } from '../../src/v2/circleSecurityPriming.js';
import { EventLog } from '../../src/eventLog.js';

const CIRCLE = 'circle-relay-meddles';
const settle = (ms = 1500) => new Promise((r) => setTimeout(r, ms));
const settleMember = async (node, circleId) => { await bindCircleAddresses([node], circleId); await bindCircleAddressKeysFor({ agent: node.agent, circleId }); };
const rowOf = (roster, webid) => roster.find((m) => m?.webid === webid) ?? null;

describe('a relay that replays, reorders or withholds frames cannot bend the roster', () => {
  let relay; let admin; let bram; let cato; let meddle; const logs = {};
  const bramSaid = (name) => logs[name].query({}).filter((e) => e.type === 'membership' && e.circleId === CIRCLE
    && e.payload?.body?.kind === 'member-props' && e.payload?.body?.payload?.authorRef === bram.pubKey);
  const namesOn = (name) => bramSaid(name).map((e) => e.payload?.body?.payload?.displayName).filter(Boolean);
  const everyRosterShows = async (want, timeout = 20_000) => {
    for (const who of [admin, bram, cato]) {
      const ok = await until(async () => (rowOf(await readRoster(who, CIRCLE), bram.pubKey)?.displayName === want ? true : null), { timeout, step: 400 });
      expect(ok, `${who.label} shows "${want}" (has ${rowOf(await readRoster(who, CIRCLE), bram.pubKey)?.displayName ?? 'nothing'})`).toBe(true);
    }
  };
  const rename = (displayName) => bram.agent.emitMemberProps({ circleIds: [CIRCLE], props: { displayName } });

  beforeAll(async () => {
    relay = await startJourneyRelay();
    const opts = (name) => { logs[name] = new EventLog({ initial: [], muted: [] }); return { agentOpts: { allowAddressFallback: false, deviceLog: logs[name] } }; };
    [admin, bram, cato] = await Promise.all([bootRealAgentNode('admin', opts('admin')), bootRealAgentNode('bram', opts('bram')), bootRealAgentNode('cato', opts('cato'))]);
    await connectNodesOverRelay([admin, bram, cato], { relayUrl: relay.url });
    await createCircle(admin, { groupId: CIRCLE, name: 'M' });
    await settleMember(admin, CIRCLE);
    expect((await joinExistingCircle(admin, bram, { groupId: CIRCLE, handle: 'bram' })).joined.ok).toBe(true);
    await settleMember(bram, CIRCLE);
    expect((await joinExistingCircle(admin, cato, { groupId: CIRCLE, handle: 'cato' })).joined.ok).toBe(true);
    await settleMember(cato, CIRCLE);
    await Promise.all([admin, bram, cato].map((n) => primeCircleSecurity({ agent: n.agent, onWarn: () => {} })));
    await settle(1500);
    for (const node of [admin, bram, cato]) await bindCircleAddressKeysFor({ agent: node.agent, circleId: CIRCLE });
    meddle = relay.meddle();
  }, 180000);

  afterAll(async () => {
    try { meddle?.stop(); } catch { /* */ }
    try { await teardown(admin, bram, cato); } catch { /* */ }
    try { await relay?.close(); } catch { /* */ }
  });

  it('REPLAY: an old rename sent again after a newer one changes nothing and is not stored twice', async () => {
    meddle.set('record');
    await rename('Bram Een');
    await everyRosterShows('Bram Een');
    meddle.set('pass');
    await rename('Bram Twee');
    await everyRosterShows('Bram Twee');
    const before = { admin: bramSaid('admin').length, cato: bramSaid('cato').length };
    const replayed = meddle.replay();
    expect(replayed, 'the relay had frames to replay').toBeGreaterThan(0);
    await settle(4000);
    await everyRosterShows('Bram Twee', 5000);
    expect(bramSaid('admin').length, 'admin stored nothing twice').toBe(before.admin);
    expect(bramSaid('cato').length, 'cato stored nothing twice').toBe(before.cato);
  }, 120_000);

  it('REORDER: two renames sent last-first end on the later one everywhere', async () => {
    meddle.set('hold');
    await rename('Bram Drie');
    await settle(800);
    await rename('Bram Vier');
    await settle(800);
    meddle.set('pass');
    const released = meddle.release({ reverse: true });
    expect(released, 'the relay held frames').toBeGreaterThan(0);
    await everyRosterShows('Bram Vier');
  }, 120_000);

  it('AFTER A REORDER: a plain rename still reaches every device (READ: does a reorder alone break a session?)', async () => {
    await rename('Bram Na');
    await everyRosterShows('Bram Na');
  }, 60_000);

  // ── A GAP IN ONE AUTHOR'S CHAIN (Fable's ruling 2026-11-30 20:24): ordinary loss leaves the same gap as a relay that
  //    withholds. While it is open the fold's order over PRESENT parents stands; nothing of that author may be compacted,
  //    so once the gap fills the later statement wins. RED FIRST before the fix.
  const intactOn = (name, displayName) => bramSaid(name).some((e) => e.payload?.tombstone !== true && e.payload?.body?.payload?.displayName === displayName);

  it('GAP THEN FILLED (rename): Vijf held back, Zes passes, Vijf arrives late: every device ends on Zes, Zes never compacted', async () => {
    await rename('Bram Vier');
    await everyRosterShows('Bram Vier');
    meddle.set('hold');
    await rename('Bram Vijf');
    await settle(1000);
    meddle.set('pass');
    await rename('Bram Zes');
    await settle(3000);
    for (const who of [admin, cato]) await readRoster(who, CIRCLE);   // the fold runs (and would compact) during the gap
    expect(intactOn('cato', 'Bram Zes'), 'cato kept Zes whole while its parent was missing').toBe(true);
    expect(intactOn('admin', 'Bram Zes'), 'admin kept Zes whole while its parent was missing').toBe(true);
    expect(meddle.release(), 'the relay held Vijf').toBeGreaterThan(0);
    await everyRosterShows('Bram Zes');
  }, 120_000);

  it('GAP THEN FILLED (withdrawal): a release shared, the next held back, then "stop sharing": every device ends on nothing shared', async () => {
    const share = (personaProperties) => bram.agent.emitMemberProps({ circleIds: [CIRCLE], props: { personaProperties } });
    const sharedOn = async (who) => rowOf(await readRoster(who, CIRCLE), bram.pubKey)?.personaProperties ?? null;
    await share({ place: 'Utrecht' });
    for (const who of [admin, cato]) expect(await until(async () => ((await sharedOn(who))?.place === 'Utrecht' ? true : null), { timeout: 20_000, step: 400 }), `${who.label} sees the share`).toBe(true);
    meddle.set('hold');
    await share({ place: 'Amersfoort' });
    await settle(1000);
    meddle.set('pass');
    await share({});
    await settle(3000);
    for (const who of [admin, cato]) await readRoster(who, CIRCLE);
    expect(meddle.release(), 'the relay held the middle release').toBeGreaterThan(0);
    for (const who of [admin, cato]) {
      const gone = await until(async () => { const p = await sharedOn(who); return (!p || Object.keys(p).length === 0) ? true : null; }, { timeout: 20_000, step: 400 });
      expect(gone, `${who.label} still holds what bram took back: ${JSON.stringify(await sharedOn(who))}`).toBe(true);
    }
  }, 120_000);

  it('GAP NEVER FILLED BY THE RELAY (dropped): the gap asks the members, and every device ends on the later rename', async () => {
    meddle.set('drop');
    await rename('Bram Zeven');
    await settle(1500);
    meddle.set('pass');
    await rename('Bram Acht');
    await everyRosterShows('Bram Acht');
    const fetched = await until(async () => (bramSaid('cato').some((e) => e.payload?.body?.payload?.displayName === 'Bram Zeven' || (e.payload?.tombstone === true)) && intactOn('cato', 'Bram Acht') ? true : null), { timeout: 20_000, step: 500 });
    expect(fetched, 'cato asked for the missing statement and holds Acht whole').toBe(true);
  }, 120_000);
});
