/**
 * Probes for the team-story measurement (TEAM_PROBE=1): five members, each question in isolation, each probe naming
 * its branch. Prints `TEAM-PROBE <name> {json}`; asserts nothing.
 */
import { describe, it, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { normalizeCircleMembers } from '@onderling/kring-host/circleMembers';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';

let G;
const say = (k, o) => console.log(`TEAM-PROBE ${k} ${JSON.stringify(o)}`);
const brief = (x) => JSON.stringify(x)?.slice(0, 300) ?? null;
const safe = async (f) => { try { return await f(); } catch (e) { return { error: `threw: ${String(e?.message ?? e).slice(0, 200)}` }; } };

describe.skipIf(!process.env.TEAM_PROBE)('team story probes', () => {
  let relay; const n = [];
  afterAll(async () => { await teardown(...n); await relay?.close?.(); });
  it('probes', async () => {
    relay = await startJourneyRelay();
    for (let i = 0; i < 5; i += 1) n.push(await bootRealAgentNode(`p${i}`, { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } }));
    await connectNodesOverRelay(n, { relayUrl: relay.url });
    await createCircle(n[0], { setId: (id) => { G = id; }, name: 'Probe', handle: 'p0', kind: 'team' });
    for (let i = 1; i < 5; i += 1) { await joinExistingCircle(n[0], n[i], { groupId: G, handle: `p${i}` }); await bindCircleAddresses([n[0], n[i]], G); }
    await bindCircleAddresses(n, G);
    await Promise.all(n.map((x) => bindCircleAddressKeysFor({ agent: x.agent, circleId: G })));
    const tasks = (x, op, a = {}) => safe(() => x.agent.callSkill('tasks', op, { circleId: G, ...a }));
    const open = async (x) => (await tasks(x, 'listOpen'))?.items ?? [];
    const idOf = (r) => r?.itemId ?? r?.id ?? r?.task?.id ?? null;

    // a completion by another member, alone: p1 holds a task, p2 completes it; nothing else touches it
    const t1 = idOf(await tasks(n[0], 'addTask', { text: 'alleen deze' }));
    await tasks(n[0], 'reassignTask', { id: t1, newAssignee: n[1].pubKey });
    await until(async () => ((await Promise.all(n.map(async (x) => (await open(x)).find((r) => r.id === t1)?.assignees?.includes(n[1].pubKey)))).every(Boolean) ? true : null), { timeout: 30_000, step: 300 });
    const done = await tasks(n[2], 'completeTask', { id: t1 });
    await new Promise((r) => setTimeout(r, 4000));
    say('complete-held-alone', { complete: brief(done), openOnCompleter: !!(await open(n[2])).find((r) => r.id === t1), openOnHolder: !!(await open(n[1])).find((r) => r.id === t1), openOnFounder: !!(await open(n[0])).find((r) => r.id === t1) });

    // two edits of one task at once, twice: two edits at once
    for (const round of [1, 2]) {
      const t2 = idOf(await tasks(n[0], 'addTask', { text: `bewerk mij ${round}` }));
      await until(async () => ((await Promise.all(n.map(async (x) => !!(await open(x)).find((r) => r.id === t2)))).every(Boolean) ? true : null), { timeout: 30_000, step: 300 });
      await Promise.all([tasks(n[3], 'editTask', { id: t2, text: `nieuwe titel ${round}` }), tasks(n[4], 'editTask', { id: t2, dueAt: 1803902400000 })]);
      await new Promise((r) => setTimeout(r, 4000));
      say(`two-edits-${round}`, { rows: await Promise.all(n.map(async (x) => { const r = (await open(x)).find((y) => y.id === t2); return [r?.text, r?.dueAt ?? null]; })) });
    }

    // listMine for a member who holds exactly one task
    const mine3 = (await tasks(n[1], 'listMine'))?.items ?? [];
    say('mine', { p1Holds: 1, listMineCount: mine3.length, sample: mine3.slice(0, 3).map((r) => ({ text: r.text, assignees: (r.assignees ?? []).map((a) => a.slice(0, 8)), assignee: r.assignee?.slice?.(0, 8) ?? null })), p1: n[1].pubKey.slice(0, 8) });

    // offerings on the roster after a release
    const rel = await safe(() => n[2].agent.callSkill('agents', 'setProfileDriver', { id: 'default', key: 'teken', kind: 'offering', text: 'plattegrond tekenen', tags: '' }));
    const dis = await safe(() => n[2].agent.callSkill('agents', 'setProfileDisclosure', { id: 'default', contextId: G, key: 'teken', enabled: true }));
    await new Promise((r) => setTimeout(r, 4000));
    const rows = normalizeCircleMembers(await safe(() => n[0].agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })));
    const own = normalizeCircleMembers(await safe(() => n[2].agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })));
    say('offerings', { release: brief(rel), disclose: brief(dis), onAsker: rows.filter((r) => r?.offerings?.length).length, onOfferersOwn: own.filter((r) => r?.offerings?.length).length });

    // what arrives at the asker when a member answers (subtypes + whether a threadId and body ride it)
    const seen = [];
    const live = n[0]._routerRef.fn;
    n[0]._routerRef.fn = async (env) => { const p = env?.payload ?? {}; seen.push({ subtype: p.subtype ?? p.type ?? null, threadId: typeof p.threadId === 'string', body: typeof p.body === 'string' }); return live(env); };
    await safe(() => n[0].agent.callSkill('pinboard', 'postRequest', { intent: 'ask', text: 'wie tekent de plattegrond?', groupId: G }));
    const onP3 = await until(async () => ((await safe(() => n[3].agent.callSkill('pinboard', 'listOpenRequests', {})))?.items ?? []).find((i) => /plattegrond/.test(i.text ?? '')) ?? null, { timeout: 20_000, step: 300 });
    seen.length = 0;
    const ans = onP3 ? await safe(() => n[3].agent.callSkill('pinboard', 'respondToItem', { itemId: onP3.id, body: 'ik' })) : { error: 'no ask on p3' };
    await new Promise((r) => setTimeout(r, 4000));
    const askerCopy = ((await safe(() => n[0].agent.callSkill('pinboard', 'listOpenRequests', {})))?.items ?? []).find((i) => /plattegrond/.test(i.text ?? ''));
    say('answer', { answer: brief(ans), arrivedAtAsker: seen, responders: askerCopy?.source?.responders?.length ?? null, toPubKeyIsAskerKey: ans?.toPubKey === n[0].pubKey, toPubKeyIsAskerCircleAddr: ans?.toPubKey === n[0].agent.circleAddressFor?.(G) });
    n[0]._routerRef.fn = live;

    // cancel, and where it goes
    const mine = ((await safe(() => n[0].agent.callSkill('pinboard', 'listOpenRequests', {})))?.items ?? []).find((i) => /plattegrond/.test(i.text ?? ''));
    const cancel = await safe(() => n[0].agent.callSkill('pinboard', 'cancelRequest', { requestId: mine?.id, groupId: G }));
    await new Promise((r) => setTimeout(r, 6000));
    say('cancel', { cancel: brief(cancel), stillOn: await Promise.all(n.map(async (x) => !!((await safe(() => x.agent.callSkill('pinboard', 'listOpenRequests', {})))?.items ?? []).find((i) => /plattegrond/.test(i.text ?? '')))) });
  }, 240_000);
});
