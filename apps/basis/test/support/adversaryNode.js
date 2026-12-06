/**
 * THE ADVERSARY NODE: a real app agent that misbehaves on purpose, one method per attack.
 *
 * A malicious client runs the same code as everyone else until it chooses not to: it is a real member with real keys,
 * reached over the real relay, that sends what an honest device never would. So this is `bootRealAgentNode` plus a set
 * of behaviours, each one attack from the malicious-clients cases, each built from the production pieces an honest
 * device uses (the same builders, the same send ops), changed only where the attack changes them. The gates live at
 * the OTHER end, so a journey asserts what an honest member does with what arrives.
 *
 * Every behaviour returns what it sent, so a journey can name it in a failure. A journey that uses one is only worth
 * something if it goes red when its gate is removed: each was seen red that way once, and the journey says which gate.
 */
import { bootRealAgentNode, bindCircleAddresses, sendCircleChat } from './pairRealAgents.js';
import { ownAnnouncementFor, CIRCLE_ADDRESS_ANNOUNCE_KIND } from '../../src/v2/circleAddressAnnounce.js';

/**
 * Boot a real node and give it the adversary's behaviours (`node.adversary`).
 * @param {string} label
 * @param {object} [opts]  as `bootRealAgentNode` takes them
 */
export async function bootAdversaryNode(label = 'adversary', opts = {}) {
  const node = await bootRealAgentNode(label, opts);
  const agent = node.agent;
  const remembered = new Map();   // circleId → [[co-member address, key]] (rememberCircle)
  node.adversary = {
    /**
     * ANNOUNCES AN ADDRESS IT DOES NOT HOLD: its own, honestly built announcement for `circleId`, with the address
     * swapped for `address` (a co-member's, say). Its proof was made by its own address key over its own address, and
     * it holds no key for `address` to make another, so the proof cannot be for the address it claims. The honest fan
     * op checks its own announcements before it sends (a courtesy, not a gate), so the adversary skips it and sends the
     * announce envelope straight to each of `to` (circle addresses), as the circle's own messages travel.
     * @returns {Promise<{announcement: object, sent: number}>}
     */
    async announceAddressItDoesNotHold({ circleId, address, to }) {
      const honest = ownAnnouncementFor({ agent, circleId });
      if (!honest) throw new Error('adversary: no announcement of its own to start from (not in the circle yet?)');
      // as strong as a real member can make it: its OWN member key signs for the claimed address (it holds that key),
      // so only the proof by the key BEHIND the address is left to refuse it
      const memberProof = agent.memberProofFor?.(circleId, address) ?? null;
      const announcement = { ...honest, circleAddress: address, ...(memberProof ? { memberProof } : {}) };
      const envelope = { type: 'p2p-chat', subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, msgId: `ca-forged-${Date.now().toString(36)}`, ts: Date.now(), announcements: [announcement] };
      let sent = 0;
      for (const addr of to ?? []) {
        try { await agent.sendPeerMessage(addr, envelope, { circleId }); sent += 1; } catch { /* counted as not sent */ }
      }
      return { announcement, sent };
    },

    /**
     * Remember what a member's device knows about a circle's other members, while it is still one: their circle
     * addresses and the keys this device sealed to them with. An honest device forgets both when it folds its own
     * removal (its alias goes, the keys go: its own app then refuses to send); an adversary keeps a copy.
     * @returns {number} how many co-member keys it kept
     */
    async rememberCircle(circleId) {
      const rows = (await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
      const keys = [];
      for (const r of rows) {
        if (r?.webid === node.pubKey) continue;
        for (const addr of new Set([r?.circleAddress, ...(r?.circleAddresses ?? [])].filter(Boolean))) {
          const key = agent.sa.agent.security.getPeerKey(addr);
          if (key) keys.push([addr, key]);
        }
      }
      remembered.set(circleId, keys);
      return keys.length;
    },

    /**
     * KEEPS TALKING AFTER ITS REVOKE: removed from `circleId`, it undoes what its own device did on the removal (binds
     * its circle address on the relay again, puts back the co-member keys `rememberCircle` kept) and sends a chat line
     * the way the product does (`sendCircleChat`: the chat rail's signed statement through the circle fan).
     * @returns {Promise<object>} the fan's result
     */
    async keepTalkingAfterRevoke({ circleId, text, msgId }) {
      const keys = remembered.get(circleId);
      if (!keys?.length) throw new Error('adversary: rememberCircle first, while still a member');
      await bindCircleAddresses([node], circleId);
      for (const [addr, key] of keys) agent.sa.agent.security.registerPeer(addr, key);
      return sendCircleChat(node, { groupId: circleId, msgId, text });
    },

    /**
     * WRITES ON A CIRCLE LANE IT IS NO LONGER IN (items, key, membership, governance): signs a statement with the lane's
     * own rail (`rail.append`, the one write path, which stores it here and fans nothing) and sends it straight to each
     * of `to` in the lane's wire shape (`{ subtype, circleId, event }`, every circle lane's). Call `keepTalkingAfterRevoke`
     * or `rememberCircle` + its rebind first when the node was removed, or nothing leaves it.
     * @returns {Promise<{statement: object|null, sent: number}>}
     */
    async writeOnLane({ circleId, rail, subtype, kind, subject, payload, to }) {
      const res = await rail.append(circleId, { kind, subject, payload });
      const statement = res?.statement ?? null;
      if (!statement) throw new Error(`adversary: the ${subtype} rail signed nothing (no circle signer here?)`);
      const msgId = `adv-${subtype}-${String(statement.body?.hash ?? '').slice(0, 12)}`;
      let sent = 0;
      for (const addr of to ?? []) {
        try { await agent.sendPeerMessage(addr, { subtype, circleId, event: statement, msgId, ts: Date.now() }, { circleId }); sent += 1; } catch { /* counted as not sent */ }
      }
      return { statement, sent };
    },
  };
  return node;
}
