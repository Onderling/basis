/**
 * A RETIRED ADDRESS'S KEY STATEMENTS, ON THE KEY LANE: kept when the live chain builds on them.
 *
 * A re-key retires the address a person signed with. On a content lane a retired address binds by POSITION only (what
 * landed here before the retirement did), and a statement arriving at ingest has no position. On the key lane that
 * refused the key versions the old address sealed whenever the retirement reached a device first: a member catching up
 * after a re-key, or the box itself when its own rotations reached it late. What was sealed under them was unreadable.
 *
 * The key lane's rule (docs/decisions.md): a retired address's key statement binds when a later version, bound by an
 * address NOT retired, descends from it through parents. A statement the old address signs after its retirement has no
 * such descendant: a forged sibling is never taken, and does not make the old chain a fork.
 *
 * Unit level, real signatures: the receiver is a member whose roster says the admin moved from `old` to `live`.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../../src/eventLog.js';
import { makeKeyRail, keyEventsFromRail, KEY_KEPT_PER_CIRCLE } from '../../src/v2/keyRail.js';
import { KEY_EVENT_KIND } from '@onderling/pod-client';

const CIRCLE = 'key-lane-retired-descent';
const evt = (version, recipients, extra = {}) => ({ kind: KEY_EVENT_KIND, version, sealed: `sealed-v${version}-${recipients.join('+')}`, members: recipients.length, recipients, groupId: CIRCLE, ...extra });
const rosterSkill = (rows) => async (app, op) => {
  if (app === 'pinboard' && op === 'listGroupMembers') return { members: rows };
  throw new Error(`unexpected callSkill ${app}.${op}`);
};

async function scene({ onUnknownSigner = null } = {}) {
  const old = await AgentIdentity.generate(new VaultMemory());
  const live = await AgentIdentity.generate(new VaultMemory());
  const me = await AgentIdentity.generate(new VaultMemory());
  // the admin's row as the receiver folds it after the re-key: `old` retired (its retirement landed first here)
  const admin = { webid: 'ref-admin', role: 'admin', circleAddress: live.pubKey, circleAddresses: [live.pubKey], retiredAddresses: [{ address: old.pubKey, atSeq: 0 }] };
  const member = { webid: 'ref-me', role: 'member', circleAddress: me.pubKey, circleAddresses: [me.pubKey] };
  const sign = (id, kind, event, parent, deps = []) => signSpine(id, { kind, circleId: CIRCLE, subject: `v${event.version}`, payload: { event, authorRef: 'ref-admin' }, parent, deps });
  // the old address, while live: the first key, then a grant (the same version re-wrapped to one more recipient)
  const establish = sign(old, 'key-establish', evt(1, ['r-admin']), null);
  const grant = sign(old, 'key-establish', evt(1, ['r-admin', 'r-me']), establish.body.hash);
  // the re-key: the live address rotates, building on the old chain's head
  const rotate = sign(live, 'key-rotate', evt(2, ['r-admin', 'r-me']), null, [grant.body.hash]);
  // a forgery by the old address after its retirement (its key was lost): a sibling off the grant's parent, a rotation
  // to a recipient of the thief's; nothing live builds on it
  const forged = sign(old, 'key-rotate', evt(2, ['r-thief']), establish.body.hash);
  const rail = makeKeyRail({
    eventLog: new EventLog({ initial: [], muted: [] }),
    circleIdentityFor: async () => me,
    myRef: 'ref-me',
    callSkill: rosterSkill([admin, member]),   // the rail's own verifier, as the agent builds it
    onUnknownSigner,
  });
  return { rail, establish, grant, rotate, forged, old, sign, admin };
}

/** Deliver in `order`, as the fan does, one at a time: no catch-up. A version refused for want of its live descendant is
 *  kept by the rail and judged again when a statement lands. */
async function deliver(rail, order) {
  for (const st of order) await rail.ingest(CIRCLE, st);
}

const versionsOf = async (rail) => (await keyEventsFromRail(rail, CIRCLE)).map((e) => `v${e.version}:${(e.recipients ?? []).join('+')}`).sort();
const EXPECTED = ['v1:r-admin', 'v1:r-admin+r-me', 'v2:r-admin+r-me'];

describe('a retired address\'s key statements bind when a live version descends from them', () => {
  it('the old chain first, then the live rotation (a member catching up after the re-key)', async () => {
    const s = await scene();
    await deliver(s.rail, [s.establish, s.grant, s.rotate]);
    expect(await versionsOf(s.rail)).toEqual(EXPECTED);
  });

  it('the live rotation first, then the old chain it builds on', async () => {
    const s = await scene();
    await deliver(s.rail, [s.rotate, s.establish, s.grant]);
    expect(await versionsOf(s.rail)).toEqual(EXPECTED);
  });

  it('a forged sibling by the retired address is never taken, and is no fork: the old chain stays whole', async () => {
    for (const order of [[s0 => s0.forged, s0 => s0.establish, s0 => s0.grant, s0 => s0.rotate], [s0 => s0.establish, s0 => s0.grant, s0 => s0.rotate, s0 => s0.forged]]) {
      const s = await scene();
      const sts = order.map((f) => f(s));
      await deliver(s.rail, sts);
      const held = s.rail.storedStatements(CIRCLE).map((st) => st.body.hash);
      expect(held, 'the forgery landed').not.toContain(s.forged.body.hash);
      expect(s.rail.keptAwaitingDescendant(CIRCLE), 'only the forgery is left waiting').toEqual([s.forged.body.hash]);
      const { disputed } = await s.rail.readVerified(CIRCLE);
      expect([...(disputed ?? [])], 'the forgery made the old chain a fork').toEqual([]);
      expect(await versionsOf(s.rail)).toEqual(EXPECTED);
    }
  });

  it('a retired address\'s tip with no live descendant is not taken', async () => {
    const s = await scene();
    await deliver(s.rail, [s.establish, s.grant]);
    expect(await versionsOf(s.rail)).toEqual([]);
    expect(s.rail.keptAwaitingDescendant(CIRCLE).length, 'kept, to be judged again when its descendant lands').toBe(2);
  });

  it('a revoked device signing as the retired address cannot flood the kept set: capped per circle, the oldest out', async () => {
    const s = await scene();
    const flood = [];
    let parent = s.establish.body.hash;
    for (let i = 0; i < KEY_KEPT_PER_CIRCLE + 5; i += 1) {
      const st = s.sign(s.old, 'key-rotate', { ...evt(2, [`r-thief-${i}`]) }, parent);
      flood.push(st); parent = st.body.hash;
    }
    await deliver(s.rail, flood);
    const kept = s.rail.keptAwaitingDescendant(CIRCLE);
    expect(kept.length).toBe(KEY_KEPT_PER_CIRCLE);
    expect(kept, 'the oldest stayed').not.toContain(flood[0].body.hash);
    expect(kept, 'the newest went').toContain(flood[flood.length - 1].body.hash);
    expect(await versionsOf(s.rail), 'a flooded statement landed').toEqual([]);
  });

  it('only a retired address\'s statement is kept: a stranger\'s refusal is not', async () => {
    const s = await scene();
    const stranger = await AgentIdentity.generate(new VaultMemory());
    await deliver(s.rail, [s.sign(stranger, 'key-rotate', evt(2, ['r-x']), null)]);
    expect(s.rail.keptAwaitingDescendant(CIRCLE)).toEqual([]);
  });

  it('a version signed by an address the member\'s row does not show yet is refused and SAID, once per arrival, so its circle is asked again; once the address is known it is taken', async () => {
    const said = [];
    const s = await scene({ onUnknownSigner: (circleId) => said.push(circleId) });
    const next = await AgentIdentity.generate(new VaultMemory());
    const early = s.sign(next, 'key-rotate', evt(2, ['r-admin', 'r-me']), null, [s.rotate.body.hash]);
    expect((await s.rail.ingest(CIRCLE, early))?.ok ?? false).toBe(false);
    expect(said).toEqual([CIRCLE]);
    expect(s.rail.keptAwaitingDescendant(CIRCLE), 'the statement itself is not kept').toEqual([]);
    s.admin.circleAddresses.push(next.pubKey);
    expect((await s.rail.ingest(CIRCLE, early))?.ok, 'the copy that comes again').toBe(true);
    expect(said, 'a statement that is taken says nothing').toEqual([CIRCLE]);
  });

  it('nothing is said for a version refused for another reason: a retired address\'s, or one a member who is no admin signed', async () => {
    const said = [];
    const s = await scene({ onUnknownSigner: (circleId) => said.push(circleId) });
    await deliver(s.rail, [s.establish, s.forged]);
    s.admin.role = 'member';
    await deliver(s.rail, [s.rotate]);
    expect(said).toEqual([]);
  });
});
