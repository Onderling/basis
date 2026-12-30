/**
 * A RESTORED DEVICE THAT JOINS A CIRCLE ASKS ITS MEMBERS ONCE.
 *
 * While a restored device waits for its history, a circle on its restore list is asked again when someone in it is heard
 * (heldCircleHeard.js). A join writes that list beside its reachability work, so the circle's first messages, heard
 * before the join's own pull left, made it ask every member for every lane, and the pull then asked them all again. On a
 * phone in a circle of 20 that was 40 answers per lane and 10 s of work.
 *
 * The announcement is slowed here, as it is on a phone: it is the time between the first message heard and the pull.
 */
import { it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, until, teardown } from './support/pairRealAgents.js';

const MEMBERS = 4;
const agentOpts = () => ({ allowAddressFallback: false, registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) });
const nodes = []; let relay = null;
afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

it('every member answers each lane once', async () => {
  relay = await startJourneyRelay();
  const circle = [];
  for (let i = 0; i < MEMBERS; i += 1) circle.push(await bootRealAgentNode(`member-${i}`, { agentOpts: agentOpts() }));
  nodes.push(...circle);
  await connectNodesOverRelay(circle, { relayUrl: relay.url });
  const { groupId } = await createCircle(circle[0], { name: 'Buurt', handle: 'founder' });
  for (const [i, n] of circle.slice(1).entries()) expect((await joinExistingCircle(circle[0], n, { groupId, handle: `lid${i}` })).joined?.ok).toBe(true);

  // a device restored from a phrase, with nobody yet who gave its history back
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory() };
  const lost = await bootRealAgentNode('lost', { agentOpts: agentOpts() });
  const { mnemonic } = await lost.agent.callSkill('household', 'revealOwnerPhrase', {});
  const pre = await bootRealAgentNode('restoring', { agentOpts: vaults });
  expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic })).toMatchObject({ ok: true });
  await teardown(lost, pre);
  const phone = await bootRealAgentNode('phone', { agentOpts: { ...agentOpts(), ...vaults } });
  nodes.push(phone);
  await connectNodesOverRelay([phone], { relayUrl: relay.url });
  expect(phone.agent.restoreHeld(), 'the phone is not waiting for its history').toBe(true);

  const answers = new Map();
  const hears = phone._routerRef.fn;
  phone._routerRef.fn = (env) => {
    const lane = /^circle-(.+)-catchup-batch$/.exec(env?.payload?.subtype ?? '')?.[1];
    if (lane) { const by = answers.get(lane) ?? []; by.push(env.from); answers.set(lane, by); }
    return hears(env);
  };
  phone.joinPresenceTakes(3000);
  expect((await joinExistingCircle(circle[0], phone, { groupId, handle: 'noor' })).joined?.ok).toBe(true);

  expect(await until(async () => ((answers.get('membership')?.length ?? 0) >= MEMBERS ? true : null), { timeout: 30_000, step: 200 }), 'the members did not answer').toBe(true);
  await new Promise((r) => { setTimeout(r, 3000); });   // a second round came within two seconds of the first
  for (const [lane, by] of answers) expect(by.length, `${lane}: a member answered twice`).toBe(new Set(by).size);
}, 180_000);
