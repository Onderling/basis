/**
 * A ROLE SIGNED WITH AN ADDRESS THAT HAS NOT ARRIVED YET IS NOT LOST. Anna moves to a new address (a device of hers is
 * revoked) and makes Bram an admin, signed with the new address. On Bram's device the role arrives BEFORE the address
 * statements that bind that key to Anna: it is refused for its binding. It used to be dropped, and nothing sent it
 * again, so Bram never saw he was an admin (a walk on a loaded machine, 2026-12-31). Held, it lands once the address
 * does (`v2/heldBindings.js`).
 *
 * Real agents over a shared bus; Bram's inbound address statements are held back by the test, the rest flows.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown } from './support/pairRealAgents.js';
import { MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { EventLog } from '../src/eventLog.js';

const boot = async (label) => {
  const deviceLog = new EventLog({ initial: [], muted: [] });
  return Object.assign(await bootRealAgentNode(label, { agentOpts: { deviceLog }, verifyChatBinding: 'production' }), { log: deviceLog });
};
const ADDRESS_KINDS = new Set(['address', 'address-revoke', 'person-key']);

describe('a role that reaches a member before the address it was signed with', () => {
  let A; let B; let G;
  afterAll(async () => { await teardown(A, B); });

  it('is held, and lands once the address does', async () => {
    [A, B] = await Promise.all(['anna', 'bram'].map(boot));
    await connectNodesOverBus([A, B]);
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Rollen', handle: 'bram' });
    const row = async (n, who) => (await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === who.pubKey);

    // Bram's device does not hear Anna's move (her address statements, her announce, a catch-up) until the test lets it through
    const heldBack = [];
    const route = B._routerRef.fn;
    B._routerRef.fn = (env) => {
      const p = env?.payload;
      const carriesTheMove = (p?.subtype === MEMBERSHIP_BROADCAST && ADDRESS_KINDS.has(p?.event?.body?.kind))
        || p?.subtype === 'circle-address-announce' || p?.subtype === 'circle-membership-catchup-batch';
      if (carriesTheMove) { heldBack.push(env); return undefined; }
      return route(env);
    };

    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    expect((await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-0', circleIds: [G] })).ok).toBe(true);
    const moved = A.agent.circleAddressFor(G);
    expect(await until(() => heldBack.length > 0, { timeout: 15_000, step: 50 }), 'Anna\'s address statements were sent').toBe(true);
    expect((await row(B, A))?.circleAddresses ?? []).not.toContain(moved);

    // the role, signed with the new address, reaches Bram first: refused for its binding
    expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: B.pubKey, role: 'admin' }))?.ok).toBe(true);
    expect(await until(() => B.agent.membershipRail.storedStatements(G).some((s) => s.body?.kind === 'role'), { timeout: 3_000, step: 100 }), 'the role cannot bind yet').toBeFalsy();

    // what a landing sets off (the roster, the shell, the person's other devices) runs for the held copy too
    const carried = [];
    const carry = B.agent.siblingCarry.carry;
    B.agent.siblingCarry.carry = (payload, o) => { carried.push(payload); return carry(payload, o); };

    // now the address statements arrive: the held role lands with them
    B._routerRef.fn = (env) => (env?.payload?.subtype === 'circle-membership-catchup-batch' ? undefined : route(env));
    // only the move itself: a catch-up batch would bring the role again, and the point is the copy that already came
    for (const env of heldBack) if (env.payload?.subtype !== 'circle-membership-catchup-batch') await route(env);
    expect(await until(async () => (await row(B, A))?.circleAddresses?.includes(moved), { timeout: 15_000, step: 100 }), 'Bram took the move').toBe(true);
    expect(await until(async () => (await row(B, B))?.role === 'admin', { timeout: 15_000, step: 100 }), 'Bram is an admin on his own device').toBe(true);
    const role = B.agent.membershipRail.storedStatements(G).find((s) => s.body?.kind === 'role');
    expect(await until(() => carried.some((p) => p.msgId === `mem:${role.body.hash}`), { timeout: 5_000, step: 100 }), 'the held role went on to Bram\'s other devices').toBe(true);
  }, 120_000);
});
