/**
 * The way back for a person whose key forked (two statements off one parent): what the roster fold does when the
 * circle wants that person in again. A fork removes the person from the fork on and discounts everything their key
 * signs from there; these tests say what that leaves an admin, the person, and a circle whose only founder forked.
 */
import { describe, it, expect } from 'vitest';
import { foldRoster } from '../src/security/rosterFold.js';
import { signSpine } from '../src/security/spineStatement.js';
import { AgentIdentity } from '../src/identity/AgentIdentity.js';
import { VaultMemory } from '@onderling/vault';

const person = () => AgentIdentity.generate(new VaultMemory());
const body = (id, kind, subject, { payload, parent = null, deps = [] } = {}) =>
  signSpine(id, { kind, circleId: 'c', subject: subject.pubKey ?? subject, payload, parent, deps }).body;

/** bob joined, then his key forked: two different statements about himself off one parent. */
async function bobForked() {
  const founder = await person();
  const bob = await person();
  const joinBob = body(bob, 'join', bob, { payload: { peerDisplay: 'bob' } });
  const forkA = body(bob, 'member-props', bob, { parent: joinBob.hash, payload: { authorRef: bob.pubKey, displayName: 'Bob' } });
  const forkB = body(bob, 'member-props', bob, { parent: joinBob.hash, payload: { authorRef: bob.pubKey, displayName: 'Robert' } });
  return { founder, bob, joinBob, forkA, forkB, upToFork: [joinBob, forkA, forkB] };
}

describe('the way back after a fork', () => {
  it('the fork puts the person out, and the fold records it as a removal', async () => {
    const { founder, bob, upToFork } = await bobForked();
    const r = foldRoster(upToFork, { founders: [founder.pubKey] });
    expect(r.members).not.toContain(bob.pubKey);
    expect(r.lastExit[bob.pubKey]).toBe('evict');
  });

  it('an admin admits the person again with a join that has SEEN the fork: the person is a member again', async () => {
    const { founder, bob, forkA, forkB, upToFork } = await bobForked();
    const readmit = body(founder, 'join', bob, { payload: { peerDisplay: 'bob' }, deps: [forkA.hash, forkB.hash] });
    const r = foldRoster([...upToFork, readmit], { founders: [founder.pubKey] });
    expect(r.members, 'an admin cannot bring a forked person back').toContain(bob.pubKey);
  });

  it('the person cannot bring themselves back: their own join after the fork does not count', async () => {
    const { founder, bob, forkA, upToFork } = await bobForked();
    const selfJoin = body(bob, 'join', bob, { payload: { peerDisplay: 'bob' }, parent: forkA.hash });
    const r = foldRoster([...upToFork, selfJoin], { founders: [founder.pubKey] });
    expect(r.members).not.toContain(bob.pubKey);
  });

  // THE WAY BACK (Frits 2026-12-04): an admission after the fork gives the person's voice back for the NEW address the
  // admission names; the forked key stays dead. Without a named address the person is back on the roster and unheard.
  it('back in with no address named: the person is still not heard, on any of their keys', async () => {
    const { founder, bob, forkA, forkB, upToFork } = await bobForked();
    const readmit = body(founder, 'join', bob, { payload: { peerDisplay: 'bob' }, deps: [forkA.hash, forkB.hash] });
    const newDevice = { ...body(bob, 'member-props', bob, { deps: [readmit.hash], payload: { authorRef: bob.pubKey, displayName: 'Bob, new phone' } }), authorKey: 'a-new-device-key' };
    const r = foldRoster([...upToFork.map((s) => ({ ...s, authorKey: 'the-forked-key' })), readmit, newDevice], { founders: [founder.pubKey] });
    expect(r.members).toContain(bob.pubKey);
    expect(r.props[bob.pubKey]?.displayName).toBeUndefined();
  });

  it('back in at a new address the admission names: what that address signs counts; the forked key stays dead', async () => {
    const { founder, bob, forkA, forkB, upToFork } = await bobForked();
    const forked = upToFork.map((s) => ({ ...s, authorKey: 'the-forked-key' }));
    const readmit = body(founder, 'join', bob, { payload: { peerDisplay: 'bob', circleAddress: 'a-new-device-key' }, deps: [forkA.hash, forkB.hash] });
    const newDevice = { ...body(bob, 'member-props', bob, { deps: [readmit.hash], payload: { authorRef: bob.pubKey, displayName: 'Bob, new phone' } }), authorKey: 'a-new-device-key' };
    const heard = foldRoster([...forked, readmit, newDevice], { founders: [founder.pubKey] });
    expect(heard.members).toContain(bob.pubKey);
    expect(heard.props[bob.pubKey]?.displayName, 'the new address the admission named is heard').toBe('Bob, new phone');
    // the forked key stays dead, after the admission as before it
    const sameKey = { ...body(bob, 'member-props', bob, { parent: forkA.hash, deps: [readmit.hash], payload: { authorRef: bob.pubKey, displayName: 'Bob again' } }), authorKey: 'the-forked-key' };
    expect(foldRoster([...forked, readmit, sameKey], { founders: [founder.pubKey] }).props[bob.pubKey]?.displayName).toBeUndefined();
    // an admission that names the forked key itself gives it nothing
    const readmitForked = body(founder, 'join', bob, { payload: { peerDisplay: 'bob', circleAddress: 'the-forked-key' }, deps: [forkA.hash, forkB.hash] });
    const viaForked = { ...body(bob, 'member-props', bob, { parent: forkA.hash, deps: [readmitForked.hash], payload: { authorRef: bob.pubKey, displayName: 'Bob again' } }), authorKey: 'the-forked-key' };
    expect(foldRoster([...forked, readmitForked, viaForked], { founders: [founder.pubKey] }).props[bob.pubKey]?.displayName).toBeUndefined();
    // the person cannot name their own way back: a self-join naming a new address does not count
    const selfNamed = body(bob, 'join', bob, { payload: { peerDisplay: 'bob', circleAddress: 'a-new-device-key' }, parent: forkA.hash });
    const viaSelf = { ...body(bob, 'member-props', bob, { deps: [selfNamed.hash], payload: { authorRef: bob.pubKey, displayName: 'Bob, new phone' } }), authorKey: 'a-new-device-key' };
    const notBack = foldRoster([...forked, { ...selfNamed, authorKey: 'the-forked-key' }, viaSelf], { founders: [founder.pubKey] });
    expect(notBack.members).not.toContain(bob.pubKey);
    // and from the new address they can leave
    const leave = { ...body(bob, 'leave', bob, { parent: newDevice.hash }), authorKey: 'a-new-device-key' };
    expect(foldRoster([...forked, readmit, newDevice, leave], { founders: [founder.pubKey] }).members).not.toContain(bob.pubKey);
  });

  // the control: the same statement from a new device counts for a person whose key never forked
  it('control: a new device of a person who never forked is heard', async () => {
    const { founder, bob, upToFork } = await bobForked();
    const freshFromNewDevice = { ...body(bob, 'member-props', bob, { payload: { authorRef: bob.pubKey, displayName: 'Bob, new phone' } }), authorKey: 'a-new-device-key' };
    const control = foldRoster([upToFork[0], freshFromNewDevice], { founders: [founder.pubKey] });
    expect(control.props[bob.pubKey]?.displayName).toBe('Bob, new phone');
  });

  it('the only founder forks in a circle with another member: the founder is out, that member becomes caretaker and can admit the founder again', async () => {
    const founder = await person();
    const bob = await person();
    const joinBob = body(bob, 'join', bob, { payload: { peerDisplay: 'bob' } });
    const root = body(founder, 'member-props', founder, { payload: { displayName: 'F' } });
    const forkA = body(founder, 'member-props', founder, { parent: root.hash, payload: { displayName: 'F1' } });
    const forkB = body(founder, 'member-props', founder, { parent: root.hash, payload: { displayName: 'F2' } });
    const out = foldRoster([joinBob, root, forkA, forkB], { founders: [founder.pubKey] });
    expect(out.members).toEqual([bob.pubKey]);
    expect(out.admins).toEqual([bob.pubKey]);
    const readmit = body(bob, 'join', founder, { parent: joinBob.hash, deps: [forkA.hash, forkB.hash], payload: { peerDisplay: 'f' } });
    const back = foldRoster([joinBob, root, forkA, forkB, readmit], { founders: [founder.pubKey] });
    expect(back.members).toContain(founder.pubKey);
    expect(back.admins, 'back as an ordinary member: the caretaker stays the admin').toEqual([bob.pubKey]);
  });

  it('the only founder forks in a circle of one: nobody is left, so nobody can admit them again', async () => {
    const founder = await person();
    const root = body(founder, 'member-props', founder, { payload: { displayName: 'F' } });
    const forkA = body(founder, 'member-props', founder, { parent: root.hash, payload: { displayName: 'F1' } });
    const forkB = body(founder, 'member-props', founder, { parent: root.hash, payload: { displayName: 'F2' } });
    const r = foldRoster([root, forkA, forkB], { founders: [founder.pubKey] });
    expect({ members: r.members, admins: r.admins }).toEqual({ members: [], admins: [] });
  });
});
