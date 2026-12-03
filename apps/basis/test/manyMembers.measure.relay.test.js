/**
 * A CIRCLE WITH MANY MEMBERS: DOES IT STAY USABLE. A measurement, not a guard: it runs only when asked
 * (`MANY_MEMBERS=20 npx vitest run test/manyMembers.measure.relay.test.js`), prints one table and asserts only that
 * everything arrived. Real agents over the real relay (in process, or `ONDERLING_RELAY_URL`), one device per member.
 *
 * Measured per size: the time for one more member to join; the time until every member's roster names everyone; one
 * line from one member (until every other member holds it, and the frames the relay took in for it); a line from every
 * member; one list; and what a member who joins last is sent (frames and bytes to its sockets).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { normalizeCirclePolicy } from '../src/v2/circlePolicy.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { EventLog } from '../src/eventLog.js';
import { awaitingChatRecipients } from '../src/v2/chatRail.js';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown,
  readRoster, sendCircleChat,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';

const SIZE = Number.parseInt(process.env.MANY_MEMBERS ?? '', 10);
const GROUP = 'many-members';
const ms = (t0) => Math.round(performance.now() - t0);
const holdsLine = (node, text) => node.chatRail.storedStatements(GROUP).some((s) => s?.body?.payload?.text === text);

describe.skipIf(!Number.isInteger(SIZE) || SIZE < 3)(`a circle with ${SIZE} members, measured`, () => {
  let relay; const nodes = []; const table = {};
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  it('joins, a line, a line from everyone, a list, a late joiner', async () => {
    relay = await startJourneyRelay();
    // every frame, by direction and by socket (sockets numbered as they connect)
    let inFrames = 0; let inBytes = 0; const outBySocket = new Map();
    relay.tapBoth?.((raw, socketNo, dir) => {
      const n = typeof raw === 'string' ? raw.length : (raw?.length ?? raw?.byteLength ?? 0);
      if (dir === 'in') { inFrames += 1; inBytes += n; return; }
      const o = outBySocket.get(socketNo) ?? { frames: 0, bytes: 0 }; o.frames += 1; o.bytes += n; outBySocket.set(socketNo, o);
    });
    const mark = () => ({ inFrames, inBytes });
    const since = (m) => ({ frames: inFrames - m.inFrames, bytes: inBytes - m.inBytes });

    let t = performance.now();
    // each device with its own log, as a shell hands it (the governance lane lives on it: a vote needs it)
    const logs = new Map(); const policies = new Map();
    const boot = async (name) => {
      const log = new EventLog({ initial: [], muted: [] });
      const n = await bootRealAgentNode(name, { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log } });
      logs.set(n, log);
      return n;
    };
    const govOf = (node) => bindCircleGovernance({
      eventLog: logs.get(node), callSkill: (...a) => node.agent.callSkill(...a),
      getPolicy: async (cid) => policies.get(cid)?.policy ?? {}, myRef: () => node.pubKey,
      genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`, broadcast: makeGovernanceBroadcast((...a) => node.agent.callSkill(...a)),
      circleIdentityFor: node.agent.circleIdentityFor, spineGate: node.agent.spineGate ?? null, agent: node.agent,
      policyVersionOf: async (cid) => policies.get(cid)?.version ?? null,
    });
    for (let i = 0; i < SIZE; i += 1) nodes.push(await boot(`m${i}`));
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
    table.bootAndConnectMs = ms(t);

    const [founder, ...joiners] = nodes;
    await createCircle(founder, { groupId: GROUP, name: 'Veel leden', handle: 'm0', inviteMaxRedemptions: SIZE + 5 });
    const joinMs = [];
    for (const [i, j] of joiners.entries()) {
      t = performance.now();
      await joinExistingCircle(founder, j, { groupId: GROUP, handle: `m${i + 1}` });
      await bindCircleAddresses([founder, j], GROUP);
      joinMs.push(ms(t));
    }
    table.joinMs = { first: joinMs[0], median: [...joinMs].sort((a, b) => a - b)[Math.floor(joinMs.length / 2)], last: joinMs.at(-1), total: joinMs.reduce((a, b) => a + b, 0) };

    // every roster names everyone (the fan and the catch-ups, as they run by themselves), then the addresses are bound
    t = performance.now();
    const rostersFull = await until(async () => {
      const sizes = await Promise.all(nodes.map(async (n) => (await readRoster(n, GROUP)).length));
      return sizes.every((s) => s >= SIZE) ? true : null;
    }, { timeout: 180_000, step: 500 });
    table.rostersFullMs = rostersFull ? ms(t) : null;
    if (!rostersFull) table.rosterSizes = await Promise.all(nodes.map(async (n) => (await readRoster(n, GROUP)).length));
    expect(rostersFull, `not every roster reached ${SIZE}: ${JSON.stringify(table.rosterSizes)}`).toBe(true);
    await bindCircleAddresses(nodes, GROUP);
    // THE GAP (MANY_MEMBERS_GAP=<seconds>): a line sent while members are on the roster but not yet reachable. Who
    // gets it, who has it after the wait with nothing asked, and who has it after asking the chat catch-up.
    if (Number(process.env.MANY_MEMBERS_GAP) > 0) {
      const has = () => nodes.filter((n) => holdsLine(n, 'regel in het gat')).length;
      const known = async () => (await readRoster(nodes[1], GROUP)).filter((x) => (typeof x?.circleAddress === 'string' && x.circleAddress) || (Array.isArray(x?.circleAddresses) && x.circleAddresses.length)).length;
      const knownAtSend = await known();
      const fan = await sendCircleChat(nodes[1], { groupId: GROUP, msgId: 'gap-line', text: 'regel in het gat' });
      const tally = (xs) => xs.reduce((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {});
      const waitsFor = () => awaitingChatRecipients({ eventLog: logs.get(nodes[1]), circleId: GROUP, myRef: nodes[1].pubKey }).map((o) => ({ msgId: o.msgId, waiting: o.waiting?.length ?? null, of: o.of }));
      const gap = { senderKnewAddresses: knownAtSend, fan: { sent: fan?.sent ?? null, attempted: fan?.attempted ?? null, errors: [...new Set((fan?.errors ?? []).map((e) => e.reason))], outcomes: tally((fan?.outcomes ?? []).map((o) => String(o?.outcome))) } };
      gap.senderWaitsForAtSend = waitsFor();
      await new Promise((r) => setTimeout(r, 5_000));
      gap.heldAfter5s = has();
      await new Promise((r) => setTimeout(r, Number(process.env.MANY_MEMBERS_GAP) * 1000));
      gap.heldAfterWait = has(); gap.senderWaitsForAfterWait = waitsFor(); gap.waitS = Number(process.env.MANY_MEMBERS_GAP); gap.senderKnowsAddressesNow = await known();
      const missers = nodes.filter((n) => !holdsLine(n, 'regel in het gat'));
      gap.asked = await Promise.all(missers.map(async (n) => { try { return (await n.chatCatchUp.requestCircle(GROUP, { callSkill: (...x) => n.agent.callSkill(...x) }))?.requested ?? null; } catch (e) { return String(e?.message ?? e); } }));
      await until(() => (has() === SIZE ? true : null), { timeout: 60_000, step: 250 });
      gap.heldAfterAsking = has();
      console.log(`MANY-MEMBERS-GAP ${SIZE} ${JSON.stringify(gap)}`);
      expect(gap.heldAfterWait, 'every device holds the line sent in the gap, with nothing asked by hand').toBe(SIZE);
      return;
    }
    // how many members each device can REACH: a roster row is a name, a per-circle address on it is a way to write
    const reachable = async (n) => (await readRoster(n, GROUP)).filter((m) => (typeof m?.circleAddress === 'string' && m.circleAddress) || (Array.isArray(m?.circleAddresses) && m.circleAddresses.length)).length;
    t = performance.now();
    const allReachable = await until(async () => ((await Promise.all(nodes.map(reachable))).every((c) => c >= SIZE - 1) ? true : null), { timeout: 900_000, step: 1000 }).catch(() => null);
    table.addressesKnown = { ms: allReachable ? ms(t) : null, perDevice: await Promise.all(nodes.map(reachable)) };
    console.log(`MANY-MEMBERS-PARTIAL ${SIZE} ${JSON.stringify(table)}`);
    await Promise.all(nodes.map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: GROUP })));

    // ONE line from one member
    let m = mark(); t = performance.now();
    const oneSent = await sendCircleChat(nodes[1], { groupId: GROUP, msgId: 'one-line', text: 'een regel van m1' });
    const oneArrived = await until(() => (nodes.every((n) => holdsLine(n, 'een regel van m1')) ? true : null), { timeout: 30_000, step: 50 });
    // who missed it (by join order) and what the fan itself answered: a miss names its branch
    table.oneLine = { ms: oneArrived ? ms(t) : null, relayIn: since(m), missing: nodes.map((n, i) => (holdsLine(n, 'een regel van m1') ? null : i)).filter((i) => i !== null), fan: { sent: oneSent?.sent ?? null, attempted: oneSent?.attempted ?? null, errors: [...new Set((oneSent?.errors ?? []).map((e) => e.reason))] } };
    console.log(`MANY-MEMBERS-PARTIAL ${SIZE} ${JSON.stringify(table)}`);
    expect(oneArrived, `members ${table.oneLine.missing.join(',')} never got the one line`).toBe(true);

    // a line from EVERY member, at once
    m = mark(); t = performance.now();
    await Promise.all(nodes.map((n, i) => sendCircleChat(n, { groupId: GROUP, msgId: `all-${i}`, text: `regel van m${i}` })));
    const allArrived = await until(() => (nodes.every((n) => nodes.every((_, i) => holdsLine(n, `regel van m${i}`))) ? true : null), { timeout: 300_000, step: 200 });
    table.lineFromEveryone = { ms: allArrived ? ms(t) : null, relayIn: since(m), perLineFrames: Math.round(since(m).frames / SIZE) };
    expect(allArrived, 'not every line reached every member').toBe(true);

    // one list
    m = mark(); t = performance.now();
    await nodes[2].agent.callSkill('lists', 'createList', { text: 'Boodschappen', circleId: GROUP });
    const hasList = async (n) => JSON.stringify(await n.agent.callSkill('lists', 'listLists', { circleId: GROUP })).includes('Boodschappen');
    const listArrived = await until(async () => ((await Promise.all(nodes.map(hasList))).every(Boolean) ? true : null), { timeout: 120_000, step: 250 });
    table.oneList = { ms: listArrived ? ms(t) : null, relayIn: since(m) };
    expect(listArrived, 'the list did not reach every member').toBe(true);

    // ONE VOTE: the members decide a rules change; the founder proposes, everyone answers yes, one after the other
    {
      await Promise.all(nodes.map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: GROUP })));
      const policy = normalizeCirclePolicy({ governance: { changeRule: 'member-vote' } });
      policies.set(GROUP, { policy, version: 1 });
      const stated = await founder.agent.emitPolicyUpdate({ groupId: GROUP, policy, version: 1 });
      const govs = nodes.map(govOf);
      const vote = { settingsStated: !!stated?.body?.hash };
      m = mark(); t = performance.now();
      const p = await govs[0].propose({ circleId: GROUP, action: 'changeRule', subject: { name: 'Huisregels' }, actor: { ref: founder.pubKey } });
      vote.proposed = p?.proposalId ? true : JSON.stringify(p).slice(0, 300);
      if (p?.proposalId) {
        const sees = async (g) => { try { return ((await g.view(GROUP))?.open ?? []).some((x) => x.proposalId === p.proposalId); } catch { return false; } };
        const seenCount = async () => (await Promise.all(govs.map(sees))).filter(Boolean).length;
        const allSee = await until(async () => ((await seenCount()) === SIZE ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
        vote.proposalEverywhere = { ms: allSee ? ms(t) : null, seenBy: await seenCount(), relayIn: since(m) };
        m = mark(); t = performance.now();
        const answers = [];
        for (let i = 1; i < SIZE; i += 1) {
          let v = null;
          try { v = await govs[i].vote({ circleId: GROUP, proposalId: p.proposalId, voter: nodes[i].pubKey, choice: 'yes' }); } catch (e) { v = { ok: false, reason: String(e?.message ?? e) }; }
          answers.push(v?.ok === true ? 'ok' : String(v?.reason ?? v?.error ?? 'refused'));
        }
        vote.votesCastMs = ms(t);
        vote.answers = answers.reduce((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {});
        let tally = null;
        const decided = await until(async () => { tally = await govs[0].tally({ circleId: GROUP, proposalId: p.proposalId }); return tally?.status === 'approved' ? true : null; }, { timeout: 120_000, step: 500 }).catch(() => null);
        vote.decidedOnFounder = { ms: decided ? ms(t) : null, status: tally?.status ?? null, yes: tally?.yes ?? tally?.counts?.yes ?? null, relayIn: since(m) };
      }
      table.oneVote = vote;
      console.log(`MANY-MEMBERS-PARTIAL ${SIZE} ${JSON.stringify(table)}`);
    }

    // a member who joins LAST: what it is sent
    const socketsBefore = new Set(outBySocket.keys());
    m = mark(); t = performance.now();
    const late = await boot('late');
    nodes.push(late);
    await connectNodesOverRelay([founder, late], { relayUrl: relay.url });
    await joinExistingCircle(founder, late, { groupId: GROUP, handle: 'late' });
    await bindCircleAddresses([founder, late], GROUP);
    const lateJoinMs = ms(t);
    const lateHasAll = await until(() => (nodes.slice(0, SIZE).every((_, i) => holdsLine(late, `regel van m${i}`)) ? true : null), { timeout: 5_000, step: 250 });
    const lateRoster = (await readRoster(late, GROUP)).length;
    const sent = [...outBySocket.entries()].filter(([no]) => !socketsBefore.has(no)).reduce((a, [, o]) => ({ frames: a.frames + o.frames, bytes: a.bytes + o.bytes }), { frames: 0, bytes: 0 });
    table.lateJoiner = { joinMs: lateJoinMs, caughtUpMs: lateHasAll ? ms(t) : null, linesHeld: nodes.slice(0, SIZE).filter((_, i) => holdsLine(late, `regel van m${i}`)).length, rosterSize: lateRoster, sentToIt: sent, relayIn: since(m) };

    // ...and then it ASKS, as a shell does on its reconnect kick: the chat catch-up (a frontier replay, asked for, never pushed)
    const heldBy = (n) => nodes.slice(0, SIZE).filter((_, i) => holdsLine(n, `regel van m${i}`)).length;
    m = mark(); t = performance.now();
    let asked = null;
    try { asked = await late.chatCatchUp.requestCircle(GROUP, { callSkill: (...x) => late.agent.callSkill(...x) }); } catch (e) { asked = { error: String(e?.message ?? e) }; }
    const lateCaught = await until(() => (heldBy(late) === SIZE ? true : null), { timeout: 60_000, step: 250 });
    table.lateJoinerAsked = { asked, caughtUpMs: lateCaught ? ms(t) : null, linesHeld: heldBy(late), relayIn: since(m) };

    table.heapMb = Math.round(process.memoryUsage().heapUsed / 1e6);
    console.log(`MANY-MEMBERS ${SIZE} ${JSON.stringify(table)}`);
  }, 1_800_000);
});
