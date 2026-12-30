/**
 * A TEAM OF TENS WORKING IN ONE CIRCLE: HOW WELL DOES IT WORK TODAY. A measurement, not a guard: it runs only when
 * asked (`TEAM_STORY=30 TEAM_POD=none|shared npx vitest run test/teamStory.measure.relay.test.js`), prints one line per
 * step (`TEAM-STORY <step> {json}`) and asserts nothing about the product: every step records what it got.
 *
 * The composition is the one manyMembers.measure.relay uses: real agents over the real relay, one device per member,
 * each with its own device log and the items lane on (`bootRealAgentNode(…, { itemsLane: true, deviceLog })`), the
 * governance binding a shell makes (`bindCircleGovernance`). With TEAM_POD=shared every node is handed ONE central
 * pod with the `shared` posture (`makeCentralPod`), through the custody module both shells compose.
 *
 * The story (a team circle): joins; a task assigned to B; B's plan in subtasks, two members propose one upward; a
 * meeting (ten reassignments, two edits of one task at once, a completion of a held task); the circle's formal asks
 * (an ask on the noticeboard, released offerings matched, answers at once and from an offline member, an accept);
 * each member's "mine" and inbox; a member offline during the plan and the meeting comes back.
 */
import { describe, it, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { normalizeCirclePolicy } from '../src/v2/circlePolicy.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { askMatchChoices } from '../src/v2/askMatches.js';
import { makeHandleThreadedChat } from '../src/core/handlers/threadedChat.js';
import { normalizeCircleMembers } from '@onderling/kring-host/circleMembers';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown,
  readRoster, makeCentralPod,
} from './support/pairRealAgents.js';

const SIZE = Number.parseInt(process.env.TEAM_STORY ?? '', 10);
const POD = process.env.TEAM_POD === 'shared' ? 'shared' : 'none';
let GROUP;
const ms = (t0) => Math.round(performance.now() - t0);
const say = (step, o) => console.log(`TEAM-STORY ${POD} ${SIZE} ${step} ${JSON.stringify(o)}`);
const brief = (x) => (x === undefined ? null : JSON.stringify(x)?.slice(0, 240) ?? null);
const tally = (xs) => xs.reduce((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {});
const safe = async (f) => { try { return await f(); } catch (e) { return { error: `threw: ${String(e?.message ?? e).slice(0, 200)}` }; } };

describe.skipIf(!Number.isInteger(SIZE) || SIZE < 17)(`a team of ${SIZE} in one circle (${POD} pod), measured`, () => {
  let relay; const nodes = [];
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  it('the team story', async () => {
    relay = await startJourneyRelay();
    let inFrames = 0;
    relay.tapBoth?.((_raw, _no, dir) => { if (dir === 'in') inFrames += 1; });
    const frames = (m) => inFrames - m;
    const pod = POD === 'shared' ? makeCentralPod({ pod: 'shared' }) : null;
    const logs = new Map(); const policies = new Map();
    const boot = async (name) => {
      const log = new EventLog({ initial: [], muted: [] });
      const n = await bootRealAgentNode(name, { itemsLane: true, ...(pod ? { centralPod: pod } : {}), agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log } });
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
    const tasks = (n, op, args = {}) => safe(() => n.agent.callSkill('tasks', op, { circleId: GROUP, ...args }));
    const openRows = async (n) => { const r = await tasks(n, 'listOpen'); return Array.isArray(r?.items) ? r.items : (Array.isArray(r) ? r : []); };

    // ── 1. joins ─────────────────────────────────────────────────────────────────────────────────────────────
    let t = performance.now();
    for (let i = 0; i < SIZE; i += 1) nodes.push(await boot(`m${i}`));
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
    const step1 = { bootMs: ms(t) };
    const [founder] = nodes;
    t = performance.now();
    await createCircle(founder, { setId: (id) => { GROUP = id; }, name: 'Lentemarkt', handle: 'm0', kind: 'team', inviteMaxRedemptions: SIZE + 5 });
    step1.createMs = ms(t);
    step1.kindAndPod = brief(await safe(() => founder.agent.callSkill('pinboard', 'getCircleStoragePolicy', { circleId: GROUP })));
    if (pod) step1.dataMove = await safe(() => founder.podCustody.circleSendDataMove(GROUP));
    const joinMs = []; let m = inFrames; t = performance.now();
    for (let i = 1; i < SIZE; i += 1) {
      const tj = performance.now();
      const r = await safe(() => joinExistingCircle(founder, nodes[i], { groupId: GROUP, handle: `m${i}` }));
      if (r?.error) step1[`join${i}`] = r.error;
      await bindCircleAddresses([founder, nodes[i]], GROUP);
      joinMs.push(ms(tj));
    }
    step1.joinsMs = { first: joinMs[0], median: [...joinMs].sort((a, b) => a - b)[Math.floor(joinMs.length / 2)], last: joinMs.at(-1), total: ms(t) };
    t = performance.now();
    const full = await until(async () => ((await Promise.all(nodes.map(async (n) => (await readRoster(n, GROUP)).length))).every((s) => s >= SIZE) ? true : null), { timeout: 300_000, step: 1000 }).catch(() => null);
    step1.fullRosterEverywhereMs = full ? ms(t) : null;
    step1.rosterSizes = tally(await Promise.all(nodes.map(async (n) => (await readRoster(n, GROUP)).length)));
    await bindCircleAddresses(nodes, GROUP);
    const reach = async (n) => (await readRoster(n, GROUP)).filter((x) => (typeof x?.circleAddress === 'string' && x.circleAddress) || (Array.isArray(x?.circleAddresses) && x.circleAddresses.length)).length;
    t = performance.now();
    const reachable = await until(async () => ((await Promise.all(nodes.map(reach))).every((c) => c >= SIZE - 1) ? true : null), { timeout: 600_000, step: 2000 }).catch(() => null);
    step1.everyoneReachableMs = reachable ? ms(t) : null;
    step1.reachablePerDevice = tally(await Promise.all(nodes.map(reach)));
    step1.relayFramesIn = frames(m);
    await Promise.all(nodes.map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: GROUP })));
    say('1-joins', step1);

    // who a task names: the identity the store recorded for the founder's own add
    const probe = await tasks(founder, 'addTask', { text: 'kennismaken' });
    const probeRow = (await openRows(founder)).find((r) => r.id === (probe?.itemId ?? probe?.id ?? probe?.task?.id));
    const addedByIsPubKey = probeRow?.addedBy === founder.pubKey;
    const who = (n) => (addedByIsPubKey ? n.pubKey : (n.agent.circleSelf?.(GROUP)?.webid ?? n.pubKey));
    const identity = { addedBy: probeRow?.addedBy?.slice(0, 24) ?? null, isPubKey: addedByIsPubKey, circleSelf: founder.agent.circleSelf?.(GROUP)?.webid?.slice(0, 24) ?? null };

    // a member who will be OFFLINE during the plan and the meeting
    const away = nodes[SIZE - 1];
    await away.agent.sa.relay.disconnect();
    await until(() => (away.agent.sa.relay.connected ? null : true), { timeout: 5000, step: 50 });

    // ── 2. a task, assigned to B ─────────────────────────────────────────────────────────────────────────────
    const A = nodes[1]; const B = nodes[2];
    const present = nodes.filter((n) => n !== away);
    const step2 = { identity };
    m = inFrames; t = performance.now();
    const made = await tasks(A, 'addTask', { text: 'projectplan maken voor de lentemarkt' });
    const planId = made?.itemId ?? made?.id ?? made?.task?.id ?? null;
    step2.add = planId ? 'ok' : brief(made);
    const assigned = await tasks(A, 'reassignTask', { id: planId, newAssignee: who(B), note: 'jij trekt dit' });
    step2.assign = assigned?.error ? brief(assigned) : 'ok';
    const holderOf = (r) => r?.assignee ?? (Array.isArray(r?.assignees) ? r.assignees[0] : null);
    const seesAssigned = async (n) => holderOf((await openRows(n)).find((r) => r.id === planId)) === who(B);
    const allSee = await until(async () => ((await Promise.all(present.map(seesAssigned))).every(Boolean) ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
    step2.everyPresentMemberSeesBAsHolderMs = allSee ? ms(t) : null;
    step2.seeIt = (await Promise.all(present.map(seesAssigned))).filter(Boolean).length;
    step2.relayFramesIn = frames(m);
    step2.bHolds = brief(holderOf((await openRows(B)).find((r) => r.id === planId)));
    step2.bClaim = brief(await tasks(B, 'claimTask', { id: planId }));
    say('2-assign', step2);

    // ── 3. B's plan in subtasks; two members propose one upward ─────────────────────────────────────────────
    const step3 = {};
    const subs = [];
    m = inFrames; t = performance.now();
    for (const text of ['standplaats aanvragen', 'begroting', 'vrijwilligers rooster', 'flyers', 'tafels en tenten', 'opruimen']) {
      const r = await tasks(B, 'addSubtask', { parentTaskId: planId, text });
      subs.push({ text, id: r?.task?.id ?? r?.itemId ?? r?.id ?? null, r: r?.error ? brief(r) : (r?.queued ? 'queued for approval' : (r?.provisional ? 'provisional' : 'ok')) });
    }
    step3.subtasks = tally(subs.map((s) => s.r));
    const subIds = subs.map((s) => s.id).filter(Boolean);
    const seesSubs = async (n) => { const ids = new Set((await openRows(n)).map((r) => r.id)); return subIds.every((id) => ids.has(id)); };
    const subsEverywhere = subIds.length ? await until(async () => ((await Promise.all(present.map(seesSubs))).every(Boolean) ? true : null), { timeout: 120_000, step: 500 }).catch(() => null) : null;
    step3.subtasksOnEveryPresentDeviceMs = subsEverywhere ? ms(t) : null;
    step3.relayFramesIn = frames(m);
    // two plain members propose a subtask upward: every door that exists, as a plain member
    const C = nodes[3]; const D = nodes[4];
    step3.memberAddSubtask = brief(await tasks(C, 'addSubtask', { parentTaskId: planId, text: 'muziek regelen' }));
    step3.memberProposeSubtask = brief(await tasks(D, 'proposeSubtask', { parentTaskId: planId, text: 'een kraam voor kinderen' }));
    step3.bInbox = brief(await tasks(B, 'listMyInbox', {}));
    say('3-plan', step3);

    // ── 4. the meeting ─────────────────────────────────────────────────────────────────────────────────────
    const step4 = {};
    const extra = [];
    for (const text of ['sponsors bellen', 'geluid huren', 'EHBO regelen', 'parkeren']) {
      const r = await tasks(founder, 'addTask', { text }); extra.push(r?.itemId ?? r?.id ?? r?.task?.id ?? null);
    }
    const ten = [...subIds, ...extra.filter(Boolean)].slice(0, 10);
    const settle = async (ids) => until(async () => ((await Promise.all(present.map(async (n) => { const s = new Set((await openRows(n)).map((r) => r.id)); return ids.every((id) => s.has(id)); }))).every(Boolean) ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
    await settle(ten);
    const to = (i) => nodes[5 + (i % Math.max(1, SIZE - 7))];   // members 5.., never the one away
    const intended = new Map(ten.map((id, i) => [id, who(to(i))]));
    m = inFrames; t = performance.now();
    const re = await Promise.all(ten.map((id, i) => tasks(founder, 'reassignTask', { id, newAssignee: who(to(i)) })));
    step4.reassign = tally(re.map((r) => (r?.error ? String(r.error).slice(0, 80) : 'ok')));
    // two members edit ONE task at once (title, due date); one completes a task another holds
    const both = ten[0]; const held = ten[1];
    const [e1, e2, done] = await Promise.all([
      tasks(nodes[5], 'editTask', { id: both, text: 'standplaats aanvragen bij de gemeente' }),
      tasks(nodes[6], 'editTask', { id: both, dueAt: Date.parse('2027-03-01T12:00:00Z') }),
      tasks(nodes[7], 'completeTask', { id: held }),
    ]);
    step4.editTitle = brief(e1); step4.editDue = brief(e2); step4.titleOnEditorsOwnDevice = (await openRows(nodes[5])).find((x) => x.id === both)?.text ?? null; step4.dueOnEditorsOwnDevice = (await openRows(nodes[6])).find((x) => x.id === both)?.dueAt ?? null; step4.completeHeldByOther = done?.error ? brief(done) : 'ok';
    const view = async (n) => {
      const rows = await openRows(n);
      return JSON.stringify(ten.map((id) => { const r = rows.find((x) => x.id === id); return r ? [id, holderOf(r), r.text, r.dueAt ?? null] : [id, 'gone']; }));
    };
    const agreed = await until(async () => (new Set(await Promise.all(present.map(view))).size === 1 ? true : null), { timeout: 180_000, step: 1000 }).catch(() => null);
    step4.allPresentAgreeMs = agreed ? ms(t) : null;
    step4.distinctViews = new Set(await Promise.all(present.map(view))).size;
    step4.relayFramesIn = frames(m);
    const fv = await openRows(founder);
    const r0 = fv.find((x) => x.id === both);
    step4.concurrentEdit = { title: r0?.text ?? null, due: r0?.dueAt ?? null, bothKept: !!(r0 && /gemeente/.test(r0.text ?? '') && r0.dueAt) };
    step4.heldTaskAfterCompleteByOther = fv.find((x) => x.id === held) ? 'still open' : 'gone from open';
    step4.reassignLanded = ten.slice(2).filter((id) => holderOf(fv.find((x) => x.id === id)) === intended.get(id)).length + ` of ${ten.length - 2}`;
    // the completion by another member, in more detail: the completer's own device, and the holder's
    step4.completerOwnDevice = (await openRows(nodes[7])).find((x) => x.id === held) ? 'still open' : 'gone from open';
    step4.holderOfHeld = brief(holderOf(fv.find((x) => x.id === held)));
    step4.closedOnFounder = brief(await safe(async () => (await founder.agent.callSkill('tasks', 'getTaskSnapshot', { circleId: GROUP, id: held }))?.task?.completedAt ?? null));
    // the plan's tree is the same on every present member (each subtask's containment edge)
    const tree = async (n) => JSON.stringify((await openRows(n)).filter((r) => subIds.includes(r.id)).map((r) => [r.id, r.containedBy ?? null]).sort());
    step4.treeVariantsAcrossMembers = new Set(await Promise.all(present.map(tree))).size;
    say('4-meeting', step4);

    // ── the member who was away comes back ─────────────────────────────────────────────────────────────
    const step6 = {};
    m = inFrames; t = performance.now();
    await away.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => away._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([away], GROUP);
    const refView = await view(founder);
    step6.heldAtReconnect = (await openRows(away)).filter((r) => ten.includes(r.id) || r.id === planId).length;
    const caughtNothingAsked = await until(async () => ((await view(away)) === refView ? true : null), { timeout: 30_000, step: 500 }).catch(() => null);
    step6.caughtUpWithNothingAskedMs = caughtNothingAsked ? ms(t) : null;
    if (!caughtNothingAsked) {
      step6.pullLanes = brief(await safe(() => away.pullLanes?.(GROUP)));
      const caught = await until(async () => ((await view(away)) === refView ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
      step6.caughtUpAfterAskingMs = caught ? ms(t) : null;
    }
    step6.awayView = (await view(away)) === refView ? 'same as the founder' : 'differs';
    step6.relayFramesIn = frames(m);
    say('return-after-away', step6);

    // ── every member's "mine" and inbox ──────────────────────────────────────────────────────────────
    const step7 = {};
    const fr = await openRows(founder);
    const holders = (r) => (Array.isArray(r?.assignees) ? r.assignees : (r?.assignee ? [r.assignee] : []));
    const expectedMine = (n) => fr.filter((r) => holders(r).includes(who(n))).map((r) => r.id).sort();
    const mineOf = async (n) => { const r = await tasks(n, 'listMine', {}); return Array.isArray(r?.items) ? r.items : (Array.isArray(r) ? r : null); };
    const mineRight = await Promise.all(nodes.map(async (n) => {
      const items = await mineOf(n);
      if (!items) return 'no list';
      const got = items.map((x) => x.id).filter((id) => fr.some((f) => f.id === id)).sort();
      const want = expectedMine(n);
      if (JSON.stringify(got) === JSON.stringify(want)) return 'right';
      return got.length < want.length ? 'missing some' : 'extra';
    }));
    step7.mine = tally(mineRight);
    const bMine = await mineOf(B);
    step7.bMine = { got: bMine?.length ?? null, want: expectedMine(B).length, firstWantHolders: brief(holders(fr.find((r) => r.id === expectedMine(B)[0]))), bWho: who(B).slice(0, 16) };
    step7.mineAcrossCircles = brief(await tasks(nodes[5], 'listMyTasksAcrossCircles', {}));
    step7.inbox = tally(await Promise.all(nodes.map(async (n) => { const r = await tasks(n, 'listMyInbox', {}); return r?.error ? String(r.error).slice(0, 60) : `${(r?.items ?? []).length} items`; })));
    say('mine-and-inbox', step7);

    // ── the circle's formal asks ──────────────────────────────────────────────────────────────────
    // An answer is a DM threaded under the ask; every shell's chat door records who answered (`noteAnswer`). The relay
    // harness lands a chat turn in a test list instead, so the shared door is composed here as the shells compose it
    // (inboundWiring.js: makeHandleThreadedChat with noteAnswer). Not composed: the shells' known-sender gate.
    for (const n of nodes) {
      const door = makeHandleThreadedChat({ deliverToThread: () => {}, notePeer: () => {}, identityOf: (a) => a, noteAnswer: (addr, rid) => n.agent.noteAnswer?.(addr, rid), logger: { debug() {}, info() {}, warn() {} } });
      const live = n._routerRef.fn;
      n._routerRef.fn = async (env) => { const p = env?.payload; if (p && typeof p.body === 'string' && p.body && typeof p.threadId === 'string') { try { door(env.from, p); } catch { /* measured elsewhere */ } } return live(env); };
    }
    const asks = {};
    asks.teamPreset = brief(await safe(() => founder.agent.callSkill('pinboard', 'getCircleStoragePolicy', { groupId: GROUP })));
    const asksOn = async (n) => ((await safe(() => n.agent.callSkill('pinboard', 'listOpenRequests', {})))?.items ?? []);
    const askOn = async (n, re) => (await asksOn(n)).find((i) => re.test(i.text ?? i.body ?? '')) ?? null;
    const respondersOn = async (n, re) => { const p = await askOn(n, re); return Array.isArray(p?.source?.responders) ? p.source.responders.length : (p ? 0 : null); };
    const asker = nodes[1];
    // the matches, first part: two members release an offering that matches, one that does not
    const offerers = [nodes[8], nodes[9], nodes[10]];
    asks.offerings = tally(await Promise.all(offerers.map(async (n, i) => {
      const key = `aanbod-${i}`;
      const a = await safe(() => n.agent.callSkill('agents', 'setProfileDriver', { id: 'default', key, kind: 'offering', text: i === 2 ? 'fietsen repareren' : 'plattegrond tekenen', tags: '' }));
      const b = await safe(() => n.agent.callSkill('agents', 'setProfileDisclosure', { id: 'default', contextId: GROUP, key, enabled: true }));
      return a?.ok && b?.ok ? 'ok' : brief(a?.error ?? b?.error ?? a ?? b);
    })));
    // an ask, seen by every member
    const ASK1 = /plattegrond van de kraam/;
    m = inFrames; t = performance.now();
    const posted = await safe(() => asker.agent.callSkill('pinboard', 'postRequest', { intent: 'ask', text: 'wie kan de plattegrond van de kraam tekenen voor vrijdag?', groupId: GROUP }));
    asks.b1Post = posted?.error ? brief(posted) : 'ok';
    const everywhere = await until(async () => ((await Promise.all(nodes.map((n) => askOn(n, ASK1)))).every(Boolean) ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
    asks.b1EveryMemberMs = everywhere ? ms(t) : null;
    asks.b1SeenBy = `${(await Promise.all(nodes.map((n) => askOn(n, ASK1)))).filter(Boolean).length} of ${SIZE}`;
    asks.b1RelayFramesIn = frames(m);
    // the matches under the asker's own ask, from the roster as the shells read it
    const post = await askOn(asker, ASK1);
    await until(async () => (normalizeCircleMembers(await safe(() => asker.agent.callSkill('pinboard', 'listGroupMembers', { groupId: GROUP }))).filter((r) => r?.offerings?.length).length >= 3 ? true : null), { timeout: 30_000, step: 500 }).catch(() => null);
    const members = normalizeCircleMembers(await safe(() => asker.agent.callSkill('pinboard', 'listGroupMembers', { groupId: GROUP })));
    const choices = post ? askMatchChoices(post, { viewerId: post.addedBy, members }) : [];
    asks.b2Matches = { count: choices.length, offerings: choices.map((c) => c.offering), rowsWithOfferings: members.filter((r) => r?.offerings?.length).length };
    say('ask-and-matches', asks);

    // two answers at the same moment, the asker accepts one, then a task for that member
    const answersRes = {};
    const [p8, p9] = await Promise.all([askOn(nodes[8], ASK1), askOn(nodes[9], ASK1)]);
    t = performance.now();
    const [a1, a2] = await Promise.all([
      p8 ? safe(() => nodes[8].agent.callSkill('pinboard', 'respondToItem', { itemId: p8.id, body: 'ik teken hem woensdag' })) : { error: 'no ask on m8' },
      p9 ? safe(() => nodes[9].agent.callSkill('pinboard', 'respondToItem', { itemId: p9.id, body: 'ik kan het ook' })) : { error: 'no ask on m9' },
    ]);
    answersRes.twoAnswersAtOnce = [a1?.error ? brief(a1) : 'ok', a2?.error ? brief(a2) : 'ok'];
    const bothIn = await until(async () => ((await respondersOn(asker, ASK1)) >= 2 ? true : null), { timeout: 60_000, step: 500 }).catch(() => null);
    answersRes.bothOnAskerMs = bothIn ? ms(t) : null;
    answersRes.respondersOnAsker = await respondersOn(asker, ASK1);
    answersRes.respondersOnOthers = tally(await Promise.all(nodes.slice(2, 8).map((n) => respondersOn(n, ASK1))));
    const latest = await askOn(asker, ASK1);
    const chosen = latest?.source?.responders?.[0] ?? null;
    const acc = chosen ? await safe(() => asker.agent.callSkill('pinboard', 'acceptResponder', { requestId: latest.id, responderWebid: chosen })) : { error: 'no responder to accept' };
    answersRes.accept = acc?.error ? brief(acc) : 'ok';
    t = performance.now();
    const seenAccepted = chosen ? await until(async () => { const p = await askOn(nodes[8], ASK1); return (!p || p.acceptedBy || p.source?.acceptedBy || p.completedAt) ? true : null; }, { timeout: 30_000, step: 500 }).catch(() => null) : null;
    answersRes.acceptSeenByAnswererMs = seenAccepted ? ms(t) : null;
    answersRes.askOnAskerAfterAccept = brief(await askOn(asker, ASK1)) ? 'still open' : 'gone from open';
    // the only path from an answer to a task that exists: by hand, a new task and a reassign to the accepted member
    const byHand = await tasks(asker, 'addTask', { text: 'plattegrond kraam tekenen' });
    const byHandId = byHand?.itemId ?? byHand?.id ?? byHand?.task?.id ?? null;
    answersRes.taskByHand = byHandId && chosen ? brief(await tasks(asker, 'reassignTask', { id: byHandId, newAssignee: chosen })) : 'no task or no responder';
    say('answers-and-accept', answersRes);

    // the asker cancels an ask while an answer is on its way
    const cancelRes = {};
    const ASK2 = /tenten lenen/;
    await safe(() => asker.agent.callSkill('pinboard', 'postRequest', { intent: 'ask', text: 'wie kan tenten lenen?', groupId: GROUP }));
    await until(async () => ((await Promise.all(nodes.map((n) => askOn(n, ASK2)))).every(Boolean) ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
    const a11 = await askOn(nodes[11], ASK2); const mine2 = await askOn(asker, ASK2);
    t = performance.now();
    const [cancel, late] = await Promise.all([
      mine2 ? safe(() => asker.agent.callSkill('pinboard', 'cancelRequest', { requestId: mine2.id, groupId: GROUP })) : { error: 'no ask on the asker' },
      a11 ? safe(() => nodes[11].agent.callSkill('pinboard', 'respondToItem', { itemId: a11.id, body: 'ik heb er twee' })) : { error: 'no ask on m11' },
    ]);
    cancelRes.cancel = cancel?.error ? brief(cancel) : 'ok'; cancelRes.answerDuringCancel = late?.error ? brief(late) : 'ok';
    const gone = await until(async () => ((await Promise.all(nodes.map((n) => askOn(n, ASK2)))).every((x) => !x) ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
    cancelRes.goneFromEveryMemberMs = gone ? ms(t) : null;
    cancelRes.stillListedOn = (await Promise.all(nodes.map((n) => askOn(n, ASK2)))).filter(Boolean).length;
    say('cancel', cancelRes);

    // availability, "who has time on Saturday"
    const availabilityRes = {};
    availabilityRes.optIn = brief(await tasks(nodes[5], 'setAvailabilityOptIn', { optedIn: true }));
    availabilityRes.set = brief(await tasks(nodes[5], 'setMyAvailability', { cellKey: 'sat-am', on: true }));
    availabilityRes.setOther = brief(await tasks(nodes[6], 'setMyAvailability', { cellKey: 'sat-am', on: true }));
    await new Promise((r) => setTimeout(r, 3000));
    availabilityRes.suggestOnFounder = brief(await tasks(founder, 'suggestSchedule', { slotKey: 'sat-am' }));
    say('availability', availabilityRes);

    // five asks open at once, from five members
    const fiveAsksRes = {};
    t = performance.now();
    await Promise.all([12, 13, 14, 15, 16].map((i) => safe(() => nodes[i % SIZE].agent.callSkill('pinboard', 'postRequest', { intent: 'ask', text: `vraag ${i} voor de markt`, groupId: GROUP }))));
    const fiveOn = async (n) => (await asksOn(n)).filter((x) => /^vraag \d+ voor de markt/.test(x.text ?? x.body ?? '')).length;
    const allFive = await until(async () => ((await Promise.all(nodes.map(fiveOn))).every((c) => c === 5) ? true : null), { timeout: 120_000, step: 500 }).catch(() => null);
    fiveAsksRes.allFiveOnEveryMemberMs = allFive ? ms(t) : null;
    fiveAsksRes.countsPerMember = tally(await Promise.all(nodes.map(fiveOn)));
    say('five-asks', fiveAsksRes);

    // a member answers while the asker is offline; does the answer arrive when the asker is back
    const offlineAnswerRes = {};
    const ASK3 = /geluidsinstallatie/;
    await safe(() => asker.agent.callSkill('pinboard', 'postRequest', { intent: 'ask', text: 'wie heeft een geluidsinstallatie?', groupId: GROUP }));
    await until(async () => ((await askOn(nodes[12], ASK3)) ? true : null), { timeout: 60_000, step: 500 }).catch(() => null);
    await asker.agent.sa.relay.disconnect();
    await until(() => (asker.agent.sa.relay.connected ? null : true), { timeout: 5000, step: 50 });
    const a12 = await askOn(nodes[12], ASK3);
    offlineAnswerRes.answerWhileAskerOffline = a12 ? brief(await safe(() => nodes[12].agent.callSkill('pinboard', 'respondToItem', { itemId: a12.id, body: 'ja, ik neem hem mee' }))) : 'no ask on m12';
    await new Promise((r) => setTimeout(r, 3000));
    t = performance.now();
    await asker.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => asker._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([asker], GROUP);
    const arrived = await until(async () => ((await respondersOn(asker, ASK3)) >= 1 ? true : null), { timeout: 60_000, step: 500 }).catch(() => null);
    offlineAnswerRes.answerOnAskerAfterReturnMs = arrived ? ms(t) : null;
    offlineAnswerRes.respondersOnAsker = await respondersOn(asker, ASK3);
    say('answer-while-asker-offline', offlineAnswerRes);

    // ── a vote, on the same circle (the pod setups' governance) ──────────────────────────────────────────
    const step8 = {};
    const policy = normalizeCirclePolicy({ kind: 'team', governance: { changeRule: 'member-vote' } });
    policies.set(GROUP, { policy, version: 1 });
    await safe(() => founder.agent.emitPolicyUpdate({ groupId: GROUP, policy, version: 1 }));
    const govs = nodes.map(govOf);
    m = inFrames; t = performance.now();
    const p = await safe(() => govs[0].propose({ circleId: GROUP, action: 'changeRule', subject: { name: 'Marktregels' }, actor: { ref: founder.pubKey } }));
    step8.proposed = p?.proposalId ? 'ok' : brief(p);
    if (p?.proposalId) {
      const sees = async (g) => { try { return ((await g.view(GROUP))?.open ?? []).some((x) => x.proposalId === p.proposalId); } catch { return false; } };
      const everywhere = await until(async () => ((await Promise.all(govs.map(sees))).every(Boolean) ? true : null), { timeout: 120_000, step: 1000 }).catch(() => null);
      step8.proposalEverywhereMs = everywhere ? ms(t) : null;
      const half = Math.floor(SIZE / 2) + 1;
      const answers = await Promise.all(nodes.slice(1, half + 1).map((n, i) => safe(() => govs[i + 1].vote({ circleId: GROUP, proposalId: p.proposalId, voter: n.pubKey, choice: 'yes' }))));
      step8.votes = tally(answers.map((v) => (v?.ok === true ? 'ok' : String(v?.reason ?? v?.error ?? 'refused').slice(0, 60))));
      let tl = null;
      const decided = await until(async () => { tl = await govs[0].tally({ circleId: GROUP, proposalId: p.proposalId }); return tl?.status === 'approved' ? true : null; }, { timeout: 120_000, step: 1000 }).catch(() => null);
      step8.decidedOnFounderMs = decided ? ms(t) : null; step8.status = tl?.status ?? null;
    }
    step8.relayFramesIn = frames(m);
    say('8-vote', step8);

    // on a shared pod: what reached the pod at all
    if (pod) {
      const keys = await safe(async () => { const out = []; for await (const k of (pod.backend.keys?.() ?? [])) out.push(k); return out; });
      const list = Array.isArray(keys) ? keys : [];
      say('9-pod-content', { resources: list.length, byKind: tally(list.map((k) => String(k).split('/').slice(3, 5).join('/'))) });
    }
    say('heap', { mb: Math.round(process.memoryUsage().heapUsed / 1e6) });
  }, 3_600_000);
});
