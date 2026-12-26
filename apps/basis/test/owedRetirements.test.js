/**
 * What a re-key still owes when the app closes in it: kept before the move, finished at the next start, and never sent
 * for a move that did not happen.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createOwedRetirements, OWED_RETIREMENTS_KEY } from '../src/core/agent/owedRetirements.js';

const P = 'default';
const G = 'circle-1';
/** One device: its vault outlives a start, its rows and what it said do not depend on the module. */
function device({ epoch = 1, at = 'new' } = {}) {
  const d = {
    vault: new VaultMemory(), epoch, at, may: true, sends: true, says: true, online: true, handed: [], said: [], resent: [], order: [],
    row: { circleAddresses: ['new', 'old'], retiredAddresses: [] },
    async start() {
      const o = createOwedRetirements({
        vault: d.vault, epochOf: () => d.epoch, nextEpochOf: () => d.next ?? null, circleAddressFor: () => d.at, mayRetire: async () => d.may, ownRowOf: async () => d.row,
        sayRetirement: async (k, o) => {
          if (!d.says) return false;
          d.said.push({ ...k, ...(o?.asKept ? { asKept: true } : {}) }); d.order.push('retire');
          if (d.lands !== false) d.row = { ...d.row, retiredAddresses: [...d.row.retiredAddresses, { address: k.address }] };
          return true;
        },
        resendRetirement: async (k) => { if (!d.online) return false; d.resent.push(k.address); return true; },
        introduceAgain: async () => { d.order.push('introduce'); if (!d.online) throw new Error('offline'); d.row = { ...d.row, circleAddresses: ['old', 'new'] }; return true; },
        sendRoot: async (pid, r) => { if (!d.sends) return false; d.handed.push(r); d.order.push('root'); return true; },
      });
      await o.load();
      return o;
    },
    stored: async () => JSON.parse((await d.vault.get(OWED_RETIREMENTS_KEY)) ?? '{}'),
  };
  return d;
}
const left = (over = {}) => ({ circleId: G, address: 'old', reveal: { r: 1 }, upTo: 'tip-1', introduced: true, ...over });
const root = { proofs: [{ circleId: G }], to: ['box'] };
const finish = async (o) => { await o.handRoots(); await o.retireOwed(); };

describe('what a cut-off re-key still owes', () => {
  it('closed after the move: the next start hands the root over first, then retires, and keeps nothing', async () => {
    const d = device();
    await (await d.start()).keep(P, { epoch: 1, root, left: [left()] });
    await finish(await d.start());
    expect(d.order).toEqual(['root', 'retire']);
    expect(d.handed).toMatchObject([root]);
    expect(d.said).toMatchObject([{ address: 'old', upTo: 'tip-1', reveal: { r: 1 } }]);
    expect(await d.stored()).toEqual({});
    await finish(await d.start());
    expect(d.order, 'a second start sends nothing again').toHaveLength(2);
  });

  it('closed before the move: nothing is sent and what was kept is dropped, also when a later re-key does move', async () => {
    const d = device({ epoch: 0, at: 'old' });
    await (await d.start()).keep(P, { epoch: 1, root, left: [left()] });
    const o = await d.start();
    await finish(o);
    expect([d.order, await d.stored()]).toEqual([[], {}]);
    await o.keep(P, { epoch: 1, left: [left({ upTo: 'tip-2' })] });
    d.epoch = 1; d.at = 'new';
    await finish(await d.start());
    expect(d.said.map((k) => k.upTo), 'one cut, the newest').toEqual(['tip-2']);
  });

  it('a move that failed while the app runs on drops its own entries, not what an earlier re-key owes', async () => {
    const d = device();
    await (await d.start()).keep(P, { epoch: 1, left: [left()] });
    const o = await d.start();
    await o.keep(P, { epoch: 2, root, left: [left({ address: 'new', upTo: 'tip-9' })] });
    await o.notMoved(P, 2);
    expect((await d.stored())[P]).toMatchObject({ root: null, left: [{ address: 'old', epoch: 1 }] });
    await finish(o);
    expect(d.said.map((k) => k.address)).toEqual(['old']);
  });

  it('never the address this device presents, nor while the re-key itself still runs', async () => {
    const d = device();
    const o = await d.start();
    await o.keep(P, { epoch: 1, root, left: [left()] });
    await finish(o);
    expect(d.order, 'the ceremony retires by itself, after its rotation').toEqual([]);
    d.at = 'old';
    await finish(await d.start());
    expect(d.said).toEqual([]);
  });

  it('waits until the row shows the address presented now, and until this device may retire', async () => {
    const d = device(); d.row = { circleAddresses: ['old'] , retiredAddresses: [] };
    await (await d.start()).keep(P, { epoch: 1, left: [left()] });
    const o = await d.start();
    await o.retireOwed(); expect(d.said).toEqual([]);
    d.row = { circleAddresses: ['old', 'new'], retiredAddresses: [] }; d.may = false;
    await o.retireOwed(); expect(d.said).toEqual([]);
    d.may = true;
    await o.retireOwed(); expect(d.said).toHaveLength(1);
  });

  it('THE GATE: an address nobody was told of holds the retirement back, also when the own row shows it; once told, or on the lane, it goes', async () => {
    const d = device(); d.online = false;
    await (await d.start()).keep(P, { epoch: 1, left: [left({ introduced: false })] });
    const o = await d.start();
    await o.retireOwed();
    expect([d.said, (await d.stored())[P].left.length]).toEqual([[], 1]);
    d.online = true;
    await o.retireOwed();
    expect([d.said.length, await d.stored()]).toEqual([1, {}]);

    const e = device(); e.online = false; e.row.movedAddresses = [{ from: 'old', to: 'new' }];
    await (await e.start()).keep(P, { epoch: 1, left: [left({ introduced: false })] });
    await (await e.start()).retireOwed();
    expect(e.order).toEqual(['retire']);
  });

  it('kept until the row shows it retired: said once in a start, again at the next', async () => {
    const d = device(); d.lands = false;
    await (await d.start()).keep(P, { epoch: 1, left: [left()] });
    const o = await d.start();
    await o.retireOwed(); await o.retireOwed();
    expect(d.said).toHaveLength(1);
    expect((await d.stored())[P].left).toHaveLength(1);
    d.lands = true;
    await (await d.start()).retireOwed();
    expect([d.said.length, await d.stored()]).toEqual([2, {}]);
  });

  it('a hand-over that did not go out is kept, and the re-key that ran to its end keeps nothing', async () => {
    const d = device(); d.sends = false;
    await (await d.start()).keep(P, { epoch: 1, root, left: [left()] });
    await finish(await d.start());
    expect((await d.stored())[P].root).toMatchObject(root);
    d.sends = true;
    await finish(await d.start());
    expect(await d.stored()).toEqual({});

    const e = device(); const o = await e.start();
    await o.keep(P, { epoch: 1, root, left: [left()] });
    e.row.retiredAddresses = [{ address: 'old' }];
    await o.ran(P, { retired: [{ circleId: G, address: 'old' }], rootHanded: true });
    expect([e.order, await e.stored()]).toEqual([[], {}]);
  });

  it('closed before the move with the next root kept: everything stays, nothing is sent before the move, and all of it after', async () => {
    const d = device({ epoch: 0, at: 'old' }); d.next = 1;
    const other = left({ address: 'older', upTo: null });   // not the address presented: only the epoch says it is too soon
    await (await d.start()).keep(P, { epoch: 1, root, left: [left({ early: true }), other] });
    const o = await d.start(); d.sends = false;   // the hand-over goes with the seed the device stands at: not yet
    await finish(o);
    expect([d.order, (await d.stored())[P].left.length]).toEqual([[], 2]);
    d.epoch = 1; d.at = 'new'; d.next = null; d.sends = true;
    await finish(o);
    expect([d.order, await d.stored()]).toEqual([['root', 'retire', 'retire'], {}]);
  });

  it('a retirement that went out before the move stands on the row already: the same statement is sent again once somebody is reached, and nothing new is signed', async () => {
    const d = device(); d.row.retiredAddresses = [{ address: 'old' }];
    await (await d.start()).keep(P, { epoch: 1, left: [left({ early: true, upTo: 'intro' })] });
    // signed anew by the next address it could fork that address: another device of the person stands there too
    const o = await d.start(); d.online = false;
    await o.retireOwed(); expect([d.resent, (await d.stored())[P].left.length]).toEqual([[], 1]);
    d.online = true;
    await o.retireOwed(); await o.retireOwed();
    expect([d.resent, d.said, await d.stored()]).toEqual([['old'], [], {}]);
  });

  it('a retirement that was to go early and never went out: the start says it as the whole statement kept', async () => {
    const d = device(); const statement = { body: { hash: 'h', author: 'old' } };
    await (await d.start()).keep(P, { epoch: 1, left: [left({ early: true, statement })] });
    await finish(await d.start());
    expect(d.said).toMatchObject([{ address: 'old', asKept: true, statement }]);
    expect(await d.stored()).toEqual({});
  });

  it('closed between an introduction and the write of its cut: the lane does not count, the members are told live first', async () => {
    const d = device(); d.online = false; d.row.movedAddresses = [{ from: 'old', to: 'new' }];
    await (await d.start()).keep(P, { epoch: 1, left: [left({ introduced: false, ahead: true })] });
    const o = await d.start();
    await o.retireOwed(); expect(d.said, 'its cut would refuse the lane\'s introduction').toEqual([]);
    d.online = true;
    await o.retireOwed(); expect(d.said).toHaveLength(1);
  });

  it('another device moved this one on: what was kept for the move it did not make is dropped, not what went out or an earlier one owes', async () => {
    const d = device({ epoch: 1, at: 'one' }); d.next = 2;
    const o = await d.start();
    await o.keep(P, { epoch: 1, left: [left({ address: 'zero' })] }); await o.ran(P, { retired: [], rootHanded: true });
    d.row = { circleAddresses: [], retiredAddresses: [] };
    await o.keep(P, { epoch: 2, root, left: [left({ address: 'one' }), left({ circleId: 'circle-2', address: 'one', early: true })] }); o.interrupted(P);
    await o.movedOtherwise(P, 1);
    expect((await d.stored())[P]).toMatchObject({ root: null, left: [{ address: 'zero', epoch: 1 }, { circleId: 'circle-2', early: true }] });
    expect((await d.stored())[P].left).toHaveLength(2);
  });

  it('says whether a re-key runs now, and lets go of it when it was interrupted', async () => {
    const d = device({ epoch: 0, at: 'old' }); d.next = 1; const o = await d.start();
    expect(o.running(P)).toBe(false);
    await o.keep(P, { epoch: 1, left: [left()] });
    expect([o.running(P), o.owes()]).toEqual([true, false]);
    o.interrupted(P);
    expect([o.running(P), o.owes(), (await d.stored())[P].left.length]).toEqual([false, true, 1]);
  });
});
