/**
 * A membership act folds after what it rests on, also when a statement in between never arrived. The fold skips a parent
 * it does not hold, so an act whose own previous statement is missing used to sit at the start of the lane: a leave
 * before the join it ends (the person stayed a member), a removal before its author's rank or before the join.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity } from '../src/identity/AgentIdentity.js';
import { createSpineAppender, SPINE_STATEMENT_ITEM } from '../src/security/spineAppender.js';
import { foldRoster } from '../src/security/rosterFold.js';

const C = 'circle-1';
async function lane() {
  const items = [];
  const store = {
    listOpen: async () => items,
    addItems: async (xs) => { items.push(...xs.map((x, i) => ({ id: `i${items.length + i}`, ...x }))); return items; },
  };
  const [owner, admin, member] = await Promise.all([1, 2, 3].map(() => AgentIdentity.generate(new VaultMemory())));
  const as = (who) => createSpineAppender({ store, signer: who });
  const act = async (who, kind, subject, payload) => {
    await as(who)({ kind, circleId: C, subject: subject.pubKey, payload });
    return items.at(-1).source.statement.body;
  };
  await act(owner, 'create', owner);
  await act(owner, 'join', admin);
  await act(owner, 'role', admin, { role: 'admin' });
  await act(owner, 'join', member);
  /** The circle as a device reads it that never got `missing`. */
  const read = (...missing) => foldRoster(
    items.filter((i) => i.type === SPINE_STATEMENT_ITEM).map((i) => i.source.statement.body).filter((b) => !missing.includes(b)),
    { founders: [owner.pubKey] });
  const isIn = (r, who) => [...r.members].includes(who.pubKey);
  const isAdmin = (r, who) => [...r.admins].includes(who.pubKey);
  return { owner, admin, member, act, read, isIn, isAdmin };
}

describe('a membership act whose author\'s previous statement is missing', () => {
  it('a leave still ends the join', async () => {
    const { member, act, read, isIn } = await lane();
    const lost = await act(member, 'member-props', member, { displayName: 'Em' });
    await act(member, 'leave', member);
    expect(isIn(read(), member)).toBe(false);
    expect(isIn(read(lost), member)).toBe(false);
  });

  it('a removal by a promoted admin still removes', async () => {
    const { admin, member, act, read, isIn } = await lane();
    const lost = await act(admin, 'member-props', admin, { displayName: 'Ad' });
    await act(admin, 'evict', member);
    expect(isIn(read(), member)).toBe(false);
    expect(isIn(read(lost), member)).toBe(false);
  });

  it('a demotion still takes the rank, a promotion still gives it', async () => {
    const { owner, admin, member, act, read, isAdmin } = await lane();
    const lost = await act(owner, 'member-props', owner, { displayName: 'Ow' });
    await act(owner, 'role', admin, { role: 'member' });
    expect(isAdmin(read(lost), admin)).toBe(false);
    const { admin: a2, member: m2, act: act2, read: read2, isAdmin: isAdmin2 } = await lane();
    const lost2 = await act2(a2, 'member-props', a2, { displayName: 'Ad' });
    await act2(a2, 'role', m2, { role: 'admin' });
    expect(isAdmin2(read2(lost2), m2)).toBe(true);
    expect(isAdmin(read(lost), member)).toBe(false);
  });

  it('an admission after an exit still brings the person back', async () => {
    const { admin, member, act, read, isIn } = await lane();
    await act(member, 'leave', member);
    const lost = await act(admin, 'member-props', admin, { displayName: 'Ad' });
    await act(admin, 'join', member);
    expect(isIn(read(), member)).toBe(true);
    expect(isIn(read(lost), member)).toBe(true);
  });
});
