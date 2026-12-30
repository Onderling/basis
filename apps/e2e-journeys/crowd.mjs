/**
 * crowd — a circle that already has many members, for a phone to join (`walk-peer.mjs --members=20`).
 *
 * The walk peer founds the circle; the others are real agents beside it in this process, each with its own device log
 * and its own sockets on the same relay, each let in through the real invite. They stay up, so the phone is a member
 * among live ones: what it writes reaches all of them, and they can all write at once.
 */
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, sendCircleChat, until,
} from '../basis/test/support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../basis/src/v2/householdRosterPairing.js';
import { wireLanes } from './journeys/_app.mjs';

/** A device with a person behind it (owner root, its own vaults), as a shell boots one. */
export const personOpts = () => ({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() });

const hasAddress = (m) => !!m?.circleAddress || (Array.isArray(m?.circleAddresses) && m.circleAddresses.length > 0);
const holds = (node, circleId, text) => (node.chatRail?.storedStatements(circleId) ?? []).some((s) => s?.body?.payload?.text === text);

/**
 * @param {object} a
 * @param {object} a.founder      the walk peer, connected, its lanes wired
 * @param {string} a.relayUrl
 * @param {number} a.members      how many the circle has when this returns, the founder among them
 * @param {string} [a.name]
 * @param {(line: string) => void} [a.say]
 * @returns {Promise<{circleId: string, nodes: object[], everyone: Function, whoHas: Function, close: Function}>}
 */
export async function gatherCrowd({ founder, relayUrl, members, name = 'Crowd', say = () => {} }) {
  const others = [];
  const close = async () => { for (const n of others) { try { await n.agent.stop?.(); } catch { /* best-effort */ } } };
  try {
    if (founder.relayRef) founder.relayRef.url = relayUrl;   // the relay the circle is made on, and its invites name
    // room for phones after the crowd: the default ceiling of a household would be used up
    const { groupId: circleId } = await createCircle(founder, { name, handle: 'm0', inviteMaxRedemptions: members + 10 });
    await bindCircleAddresses([founder], circleId);
    for (let i = 1; i < members; i += 1) {
      const n = await bootRealAgentNode(`crowd:m${i}`, { redeemTimeoutMs: 45_000, itemsLane: true, agentOpts: personOpts() });
      others.push(n);
      await connectNodesOverRelay([n], { relayUrl });
      wireLanes(n);
      const { joined } = await joinExistingCircle(founder, n, { groupId: circleId, handle: `m${i}` });
      if (!joined?.ok) throw new Error(`m${i} could not join: ${JSON.stringify(joined)}`);
      await bindCircleAddresses([founder, n], circleId);
      if (i % 5 === 0 || i === members - 1) say(`${i + 1} of ${members} members in`);
    }
    const nodes = [founder, ...others];
    // a row is a name; an address on it is a way to write: wait for both, or a first line misses members. Its own row
    // is left out: a member does not write to itself.
    const gaps = async () => (await Promise.all(nodes.map(async (n, i) => {
      const rows = await readRoster(n, circleId);
      return { who: i, lists: rows.length, lacks: nodes.map((_, k) => k).filter((k) => k !== i && !rows.some((m) => m.webid === nodes[k].pubKey && hasAddress(m))) };
    }))).filter((g) => g.lists < members || g.lacks.length);
    let left = [];
    await until(async () => { left = await gaps(); return left.length ? null : true; }, { timeout: 120_000, step: 500 }).catch(() => null);
    const words = left.map((g) => `m${g.who} lists ${g.lists}, no address for ${g.lacks.map((k) => `m${k}`).join(' ') || 'nobody'}`);
    if (left.length) throw new Error(`not every member can write to all ${members}: ${words.join('; ')}`);
    const bindAll = () => Promise.all(nodes.map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId })));
    await bindAll();

    let round = 0;
    return {
      circleId, nodes, close,
      /** A line from every member of the crowd, all at once. */
      async everyone(text) {
        round += 1;
        await bindAll();   // whoever joined since (the phone) is written to at their own address
        const sent = await Promise.all(nodes.map((n, i) => sendCircleChat(n, { groupId: circleId, msgId: `crowd-${Date.now()}-${round}-${i}`, text: `${text} (m${i})` })));
        return { lines: sent.length, errors: sent.flatMap((r) => r?.errors ?? []).length };
      },
      /** How many of the crowd hold a line with exactly this text, and how long each member's list is. */
      async whoHas(text) {
        const missing = nodes.map((n, i) => (holds(n, circleId, text) ? null : `m${i}`)).filter(Boolean);
        const lists = await Promise.all(nodes.map(async (n) => (await readRoster(n, circleId)).length));
        return { have: nodes.length - missing.length, of: nodes.length, missing, shortestList: Math.min(...lists), longestList: Math.max(...lists) };
      },
    };
  } catch (err) { await close(); throw err; }
}
