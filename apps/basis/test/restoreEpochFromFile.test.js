/**
 * THE EPOCH A RESTORE COMES BACK AT, from the recovery file's own address while the phrase is in hand
 * (restoreEpochFromFile.js; the walk is restoredDeviceStaysAtV1.relay.test.js). The address is only a hint: an epoch
 * counts when the phrase's root derives that very address, the search is bounded, and an address no epoch derives is
 * named, never read as epoch 0.
 */
import { describe, it, expect } from 'vitest';
import { Bootstrap, deriveCircleRoot, deriveCircleAddress } from '@onderling/core';
import { createEpochReader, epochsFromOwnAddresses, restoreEpochsOf, receivedSelfEpochs, CIRCLE_ROOT_EPOCH_BOUND } from '../src/core/agent/restoreEpochFromFile.js';
import { initialState, submitRestore, restoreErrorKey } from '../src/core/wizards/restoreFromMnemonicState.js';

const root = Bootstrap.create().bootstrap;
const other = Bootstrap.create().bootstrap;
const seedOf = (r) => (pid) => r.deriveAgentSeed(pid);
const at = (r, pid, epoch, circleId) => deriveCircleAddress(deriveCircleRoot(r.deriveAgentSeed(pid), epoch), circleId);

describe('epochsFromOwnAddresses', () => {
  it('finds the epoch each self\'s own address was derived at, the highest per self', () => {
    const snapshots = { c1: { own: { circleAddress: at(root, 'default', 2, 'c1') } }, c2: { own: { circleAddress: at(root, 'default', 1, 'c2') } },
      c3: { own: { circleAddress: at(root, 'p-0123456789ab', 3, 'c3') } }, c4: { rows: [] } };
    expect(epochsFromOwnAddresses({ profileSeedOf: seedOf(root), pids: ['default', 'p-0123456789ab'], snapshots }))
      .toEqual({ epochs: { default: 2, 'p-0123456789ab': 3 }, unmatched: [] });
  });

  it('an address another phrase derives proves nothing: it is named, and no epoch is set from it', () => {
    const snapshots = { c1: { own: { circleAddress: at(other, 'default', 2, 'c1') } } };
    expect(epochsFromOwnAddresses({ profileSeedOf: seedOf(root), pids: ['default'], snapshots })).toEqual({ epochs: {}, unmatched: ['c1'] });
  });

  it('a person who retired their devices forty times still has their file read', () => {
    const snapshots = { c1: { own: { circleAddress: at(root, 'default', 40, 'c1') } } };
    expect(epochsFromOwnAddresses({ profileSeedOf: seedOf(root), pids: ['default'], snapshots })).toEqual({ epochs: { default: 40 }, unmatched: [] });
  });

  it('ten circles of one self cost one search and nine derivations', () => {
    let derivations = 0;
    const counting = (r, c) => { derivations += 1; return deriveCircleAddress(r, c); };
    const reader = createEpochReader(root.deriveAgentSeed('default'), 64, counting);
    for (let i = 0; i < 10; i += 1) expect(reader.epochOf(`c${i}`, at(root, 'default', 12, `c${i}`))).toBe(12);
    expect(derivations).toBe((64 - 12 + 1) + 9);
    expect(reader.known('c0', at(root, 'default', 11, 'c0')), 'an epoch not found yet is not known').toBeNull();
    expect(reader.epochOf('c0', at(root, 'default', 11, 'c0'))).toBe(11);
    expect(reader.epochOf('c0', at(other, 'default', 11, 'c0'))).toBeNull();
  });

  it('the search is bounded: an epoch past the bound is not found', () => {
    const snapshots = { c1: { own: { circleAddress: at(root, 'default', CIRCLE_ROOT_EPOCH_BOUND + 1, 'c1') } } };
    expect(epochsFromOwnAddresses({ profileSeedOf: seedOf(root), pids: ['default'], snapshots }).unmatched).toEqual(['c1']);
  });
});

describe('restoreEpochsOf: what the restore does with the file', () => {
  const ofFile = (snapshots) => restoreEpochsOf(epochsFromOwnAddresses({ profileSeedOf: seedOf(root), pids: ['default'], snapshots }));

  it('one proven circle is enough: a circle that proves nothing (a persona received later, an address past the bound) does not refuse the file', () => {
    expect(ofFile({
      c1: { own: { circleAddress: at(root, 'default', 2, 'c1') } },
      c2: { own: { circleAddress: at(root, 'p-0123456789ab', 1, 'c2') } },   // a persona this restore does not try
      c3: { own: { circleAddress: at(root, 'default', CIRCLE_ROOT_EPOCH_BOUND + 1, 'c3') } },
    })).toEqual({ ok: true, epochs: { default: 2 } });
  });

  it('a file whose own addresses prove nothing is refused, never read as epoch 0', () => {
    expect(ofFile({ c1: { own: { circleAddress: at(other, 'default', 2, 'c1') } } })).toEqual({ ok: false, error: 'file-epoch-unproven' });
  });

  it('a file with no own address at all hands nothing: there is no circle to come back to', () => {
    expect(ofFile({ c1: { rows: [] } })).toEqual({ ok: true, epochs: {} });
  });
});

describe('the restore wizard carries the optional file', () => {
  it('the phrase step sends the file when one was chosen, and nothing when none was', async () => {
    const calls = [];
    const callSkill = async (app, op, args) => { calls.push(args); return { ok: true, reloadRequired: true }; };
    await submitRestore({ state: { ...initialState(), mnemonic: ' a b ', fileText: '{"kind":"x"}' }, callSkill });
    await submitRestore({ state: { ...initialState(), mnemonic: 'a b' }, callSkill });
    expect(calls).toEqual([{ mnemonic: 'a b', file: '{"kind":"x"}' }, { mnemonic: 'a b' }]);
  });

  it('each file refusal has its words; another code is shown as it came', () => {
    expect(restoreErrorKey('not-your-file')).toBe('circle.wizard.recovery.err_not_yours');
    expect(restoreErrorKey('unreadable-file')).toBe('circle.wizard.recovery.err_unreadable');
    expect(restoreErrorKey('file-epoch-unproven')).toBe('circle.wizard.restore.err_file_epoch');
    expect(restoreErrorKey('restore-failed')).toBeNull();
  });
});

describe('receivedSelfEpochs: a self received after the restore', () => {
  it('each self\'s own row proves its epoch; a self with none proven is left out (the first epoch, then the seek)', async () => {
    const P = 'p-0123456789ab'; const Q = 'p-ba9876543210';
    const rows = { [P]: { c1: { circleAddress: at(root, P, 2, 'c1') } }, [Q]: { c2: { circleAddress: at(other, Q, 1, 'c2') } } };
    const epochs = await receivedSelfEpochs({
      pids: [P, Q], profileSeedOf: seedOf(root),
      circlesOf: async (pid) => Object.keys(rows[pid] ?? {}),
      ownRowOf: async (pid, cid) => rows[pid]?.[cid] ?? null,
    });
    expect(epochs).toEqual({ [P]: 2 });
  });
});
