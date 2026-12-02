/**
 * The way back for a person whose key forked (two statements off one parent): what the roster fold does TODAY when
 * the circle wants that person in again. A fork removes the person from the fork on and discounts everything their key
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

  // TODAY: the discount is by PERSON and has no end. An admin's new admission puts the person on the roster again, but
  // nothing they sign from the fork on counts, on the forked key or on a new device's key: a member nobody hears. Whether
  // an admission after the fork should restore their voice is an open decision; this pins what the fold does until then.
  it('back in, the person is still not heard: what they sign after the admission does not count, on any of their keys', async () => {
    const { founder, bob, forkA, forkB, upToFork } = await bobForked();
    const readmit = body(founder, 'join', bob, { payload: { peerDisplay: 'bob' }, deps: [forkA.hash, forkB.hash] });
    const sameKey = body(bob, 'member-props', bob, { parent: forkA.hash, deps: [readmit.hash], payload: { authorRef: bob.pubKey, displayName: 'Bob again' } });
    const onSameKey = foldRoster([...upToFork, readmit, sameKey], { founders: [founder.pubKey] });
    expect(onSameKey.members).toContain(bob.pubKey);
    expect(onSameKey.props[bob.pubKey]?.displayName).toBeUndefined();
    // a new device of the same person: its own signing key, its own chain (no parent), the same person as author
    const newDevice = { ...body(bob, 'member-props', bob, { deps: [readmit.hash], payload: { authorRef: bob.pubKey, displayName: 'Bob, new phone' } }), authorKey: 'a-new-device-key' };
    const onNewKey = foldRoster([...upToFork.map((s) => ({ ...s, authorKey: 'the-forked-key' })), readmit, newDevice], { founders: [founder.pubKey] });
    expect(onNewKey.members).toContain(bob.pubKey);
    expect(onNewKey.props[bob.pubKey]?.displayName).toBeUndefined();
    // the control: the same statement from a new device counts for a person whose key never forked
    const freshFromNewDevice = { ...body(bob, 'member-props', bob, { payload: { authorRef: bob.pubKey, displayName: 'Bob, new phone' } }), authorKey: 'a-new-device-key' };
    const control = foldRoster([upToFork[0], freshFromNewDevice], { founders: [founder.pubKey] });
    expect(control.props[bob.pubKey]?.displayName, 'the control does not count either: the pin above proves nothing').toBe('Bob, new phone');
    // and they cannot leave either: their own leave is discounted like the rest
    const leave = body(bob, 'leave', bob, { parent: forkA.hash, deps: [readmit.hash] });
    expect(foldRoster([...upToFork, readmit, leave], { founders: [founder.pubKey] }).members).toContain(bob.pubKey);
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
