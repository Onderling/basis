/**
 * ONE ENTRY, MORE THAN ONE COPY IN THE MIRROR: which copy a restore lands. A signed one always stands over an unsigned
 * one, wherever each is; between two signed versions of one author the rule of an arrival decides, so a device that was
 * online and one that is restored keep the same version.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../../src/eventLog.js';
import { makeChatRail } from '../../src/v2/chatRail.js';
import { hydrateHistory, exportHistoryArchive, archiveSource } from '../../src/v2/historyMirror.js';
import { settingsSealStrategyForIdentity } from '../../src/v2/sharedCopyOpener.js';

const C = 'c1';
const log = () => new EventLog({ initial: [], muted: [] });
const person = () => AgentIdentity.generate(new VaultMemory());
const line = (text, statement = null) => ({ id: 'm1', type: 'chat-message', ts: 1_000, actor: 'ann', payload: { circleId: C, text, ...(statement ? { statement } : {}) } });
const sign = (who, text, parent = null) => signSpine(who, { kind: 'message', circleId: C, subject: 'm1', payload: { msgId: 'm1', ts: 1_000, text, authorRef: 'ann' }, parent, deps: [] });
const podOf = (batches) => {
  const map = new Map(batches.map((entries, i) => [`basis/history/log/root/batch-${i + 1}.json`, JSON.stringify({ n: i + 1, entries })]));
  return { read: async (k) => map.get(k) ?? null, list: async (p) => [...map.keys()].filter((k) => k.startsWith(p)) };
};
const restored = async (batches) => {
  const fresh = log();
  const r = await hydrateHistory({ source: podOf(batches), eventLog: fresh, recencyDays: 1e6, logger: { info() {}, warn() {} } });
  await r.tailDone;
  return fresh.query({}).filter((e) => e.id === 'm1');
};
/** What a device that was online keeps, after the same statements arrived in this order. */
const arrived = async (statements) => {
  const l = log();
  const rail = makeChatRail({ eventLog: l, circleIdentityFor: async () => person(), myRef: 'bea', callSkill: async () => null, verifyBinding: async () => true });
  for (const s of statements) expect((await rail.ingest(C, s)).ok).toBe(true);
  return l.query({}).find((e) => e.id === 'm1').payload.statement.body.hash;
};

describe('a restore with more than one copy of an entry', () => {
  it('the signed copy stands, in one batch or in two, before or after the unsigned one', async () => {
    const s = line('hoi', sign(await person(), 'hoi')); const u = line('hoi');
    for (const batches of [[[u, s]], [[s, u]], [[u], [s]], [[s], [u]]]) {
      const got = await restored(batches);
      expect(got.map((e) => !!e.payload.statement?.sig)).toEqual([true]);
    }
  });

  it('a line with only an unsigned copy lands as it is', async () => {
    expect((await restored([[line('hoi')]])).map((e) => e.payload.text)).toEqual(['hoi']);
  });

  it('two signed versions, an edit or a fork: the copy a device that was online keeps, in either order', async () => {
    const ann = await person();
    const first = sign(ann, 'een');
    const edit = sign(ann, 'twee', first.body.hash);
    const forked = sign(ann, 'drie');
    for (const [a, b] of [[first, edit], [first, forked]]) {
      const online = await arrived([a, b]);
      expect(await arrived([b, a]), 'arrival order decided').toBe(online);
      for (const order of [[a, b], [b, a]]) {
        const [got] = await restored([order.map((s) => line(s.body.payload.text, s))]);
        expect(got.payload.statement.body.hash).toBe(online);
      }
    }
    expect(await arrived([first, edit])).toBe(edit.body.hash);
  });

  it('two signed copies by different people: the id stays the first one\'s, as at an arrival', async () => {
    const a = sign(await person(), 'een'); const b = sign(await person(), 'twee');
    const [got] = await restored([[line('een', a), line('twee', b)]]);
    expect(got.payload.statement.body.hash).toBe(a.body.hash);
  });

  it('the export file: a line written first and signed after comes back signed', async () => {
    const l = log(); const strategy = settingsSealStrategyForIdentity(await person());
    l.append(line('hoi')); l.append(line('hoi', sign(await person(), 'hoi')));
    const json = await exportHistoryArchive({ eventLog: l, strategy });
    const fresh = log();
    await (await hydrateHistory({ source: archiveSource(json, strategy), eventLog: fresh, recencyDays: 1e6 })).tailDone;
    expect(fresh.query({}).map((e) => !!e.payload.statement?.sig)).toEqual([true]);
  });
});
