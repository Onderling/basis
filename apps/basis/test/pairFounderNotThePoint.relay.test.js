/**
 * A PAIR CIRCLE FOUNDED BY A DEVICE THAT IS NOT THE POINT. The pair roster's founder is the webid that sorts first, so
 * for a person with two devices it is a coin flip whether the device that receives a contact's first word founds. When
 * that device is not the point (the primary-device claim), it does not sign the circle's creation itself: it hands the
 * act to the point, and the creation lands on it a moment later. Its invite was asked for BEFORE that landing, refused
 * as admin-only, and nothing asked again — so the contact, who only sent a request, never joined (the feedback path's
 * red: a maker's box founding the pair with a tester while the maker's tab held the point).
 *
 * The contract: the founding side's answer to a request is an invite the contact can redeem, whichever of the person's
 * devices founded; and when the point cannot be reached at all, the request is answered at once (no invite yet) and
 * the roster completes on the next turn of either side.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown, shareDeviceRecords,
} from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { pairCircleIdFor, pairFounderOf } from '../src/v2/pairCircleId.js';

const GROUP = 'pair-founder-home';
const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
const membersOf = async (node, groupId) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []).map((m) => m.webid);

describe('a pair circle founded by a device that is not the point', () => {
  let relay; let A; let A2; let B; const spare = [];
  /** A contact whose webid sorts AFTER the person's, so the person's side founds the pair circle. */
  const contactAfter = async (label) => {
    for (let i = 0; i < 12; i += 1) {
      const n = await bootRealAgentNode(`${label}${i}`, { agentOpts: log() });
      if (pairFounderOf(A.pubKey, n.pubKey) === A.pubKey) return n;
      spare.push(n);
    }
    throw new Error('no contact key sorted after the person in twelve tries');
  };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    // a person key that sorts early enough for a contact key to sort after it in a few tries
    for (let i = 0; i < 12; i += 1) {
      A = await bootRealAgentNode(`phone${i}`, { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), ...log() } });
      if (A.pubKey < 'V') break;
      spare.push(A);
    }
    B = await bootRealAgentNode('bea', { agentOpts: log() });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    // the person's devices share a circle, so the box follows the phone's point there as in the spine walk
    await pairCircle(A, B, { groupId: GROUP, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([A, B], GROUP);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('box-pre', { agentOpts: vaults });
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'box' })).ok).toBe(true);
    await teardown(pre);
    A2 = await bootRealAgentNode('box', { agentOpts: { ...vaults, ...log() } });
    await connectNodesOverRelay([A2], { relayUrl: relay.url });
    await bindCircleAddresses([A2], GROUP);
    await shareDeviceRecords([A, A2], 'default');
    expect(A2.pubKey, 'the box speaks as the person').toBe(A.pubKey);
    // the phone is the point: it claims, and the box holds the claim (the sibling carry)
    await A.agent.claimPrimaryDevice();
    await A2.agent.spinePoint?.requestFromSiblings?.();
    expect(await until(() => (A2.agent.spinePointClaim()?.deviceId === A.agent.spinePointClaim()?.deviceId ? true : null), { timeout: 15000, step: 200 }),
      'the box never learned that the phone is the point').toBe(true);
  }, 240_000);
  afterAll(async () => { await teardown(A, A2, B, ...spare); await relay?.close?.(); });

  it('the box founds on a contact\'s request: its answer is an invite, and the contact ends up on the pair roster', async () => {
    const V = await contactAfter('visitor');
    await connectNodesOverRelay([V], { relayUrl: relay.url });
    const pairId = pairCircleIdFor(A.pubKey, V.pubKey);
    const boxHeard = [];
    const boxIngest = A2.agent.membershipRail.ingest.bind(A2.agent.membershipRail);
    A2.agent.membershipRail.ingest = async (cid, st) => {
      const res = await boxIngest(cid, st);
      if (cid === pairId) boxHeard.push(`${st?.body?.kind}:${String(st?.body?.hash ?? '').slice(0, 6)}:${res?.ok ? (res.existed ? 'dup' : 'ok') : `refused(${res?.reason ?? res?.error ?? '?'})`}`);
      return res;
    };
    const phoneSent = [];
    const ppeer = A.agent.sa.peer;
    const psend = ppeer.sendTo.bind(ppeer);
    const nameOf = (addr) => (addr === A2.agent.ownDeviceAddress?.('default') ? 'box-device' : addr === V.pubKey ? 'visitor' : addr === V.agent.circleAddressFor?.(pairId) ? 'visitor-circle' : String(addr).slice(0, 6));
    ppeer.sendTo = async (to, env, o) => { const out = await psend(to, env, o); const p = env?.payload ?? env; if (p?.circleId === pairId || env?.circleId === pairId) phoneSent.push(`${p?.subtype ?? env?.subtype ?? '?'}:${p?.event?.body?.kind ?? ''}->${nameOf(to)}`); return out; };
    const boxRouted = [];
    const prior = A2._routerRef.fn;
    A2._routerRef.fn = (env) => { if (env?.payload?.circleId === pairId) boxRouted.push(`${env.payload.subtype}:${env.payload?.event?.body?.kind ?? env.payload?.statement?.body?.kind ?? ''}<${String(env.from).slice(0, 6)}`); return prior?.(env); };
    const fanLines = [];
    const ci = console.info; const cw = console.warn;
    const keep = (t) => { if (/membership-fan|sibling-carry|pair-roster|redeem|fallback|no-address|hold/.test(t)) fanLines.push(`${t.slice(0, 200)}@${Date.now() % 100000}`); };
    console.info = (...a) => { keep(a.map(String).join(' ')); ci(...a); };
    console.warn = (...a) => { keep(a.map(String).join(' ')); cw(...a); };
    const phoneStacks = [];
    for (const fn of ['append', 'appendOne', 'ingest']) {
      const rail = A.agent.membershipRail;
      if (typeof rail[fn] !== 'function') continue;
      const raw = rail[fn].bind(rail);
      rail[fn] = async (...x) => {
        const r = await raw(...x);
        const json = JSON.stringify(x).slice(0, 400);
        if (json.includes(pairId) && /"join"|"role"/.test(json)) phoneStacks.push(`${fn}: ${(new Error().stack ?? '').split('\n').slice(2, 9).map((l) => l.trim().replace(/^at /, '').replace(/\(.*\/(src|test)\//, '(')).join(' < ')}`);
        return r;
      };
    }
    const boxAppends = [];
    const boxAppend = A2.agent.membershipRail.append.bind(A2.agent.membershipRail);
    A2.agent.membershipRail.append = async (...x) => { const r = await boxAppend(...x); if (x[0] === pairId || x[0]?.circleId === pairId) boxAppends.push(JSON.stringify(x).slice(0, 80)); return r; };
    // the box receives the contact's first turn, which carries only a request (the contact does not found)
    const t0 = Date.now();
    // the point answers a hand-over a moment later, as over a real network (in-process it is near-instant)
    const phoneRouter = A._routerRef.fn;
    A._routerRef.fn = (env) => (env?.payload?.subtype === A.agent.spineActSubtype
      ? new Promise((res) => { setTimeout(() => res(phoneRouter?.(env)), 1500); })
      : phoneRouter?.(env));
    const asked = await A2.pairRoster.onRequest(V.pubKey);
    const boxRail = (A2.agent.membershipRail?.storedStatements?.(pairId) ?? []).map((x) => x?.body?.kind);
    expect(asked?.pairInvite, `the box answered the request with no invite: ${JSON.stringify(asked)}; the box's rail for the pair holds ${JSON.stringify(boxRail)}`).toBeTruthy();
    const joined = await V.pairRoster.onInvite(A.pubKey, asked.pairInvite);
    expect(joined?.joined, JSON.stringify(joined)).toBe(true);
    const onRoster = await until(async () => ((await membersOf(A2, pairId)).includes(V.pubKey) ? true : null), { timeout: 90000, step: 500 });
    console.info = ci; console.warn = cw; ci(`FANLINES t0=${t0 % 100000}\n${fanLines.join("\n")}`);
    const railOf = (n) => (n.agent.membershipRail?.storedStatements?.(pairId) ?? []).map((x) => `${x?.body?.kind}:${String(x?.body?.author ?? '').slice(0, 6)}`);
    expect(onRoster, `the contact is not on the box's pair roster: ${JSON.stringify(await membersOf(A2, pairId))}; box rail at the invite ${JSON.stringify(boxRail)}, now ${JSON.stringify(railOf(A2))}; phone rail ${JSON.stringify(railOf(A))}, roster ${JSON.stringify(await membersOf(A, pairId))}; visitor rail ${JSON.stringify(railOf(V))}, roster ${JSON.stringify(await membersOf(V, pairId))}; the box heard ${JSON.stringify(boxHeard)}, signed itself ${JSON.stringify(boxAppends)}; the phone sent ${JSON.stringify(phoneSent)}; the box's router got ${JSON.stringify(boxRouted)}\n${fanLines.join('\n')}\nPHONE WROTE:\n${phoneStacks.join('\n')}`).toBe(true);
  }, 200_000);
});
