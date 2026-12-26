// A device asks a circle's key lane before it rotates by itself, and once after a version of its own (keyLaneAsk.js).
import { describe, it, expect } from 'vitest';
import { createKeyLaneAsk } from '../../src/core/agent/keyLaneAsk.js';
import { checkKeyAudience } from '../../src/v2/keyAudienceCheck.js';

const quiet = { info() {}, warn() {} };
// one author's chain: each names the one before it, or the lane reads it as a fork
const rotation = (version) => ({ body: { kind: 'key-rotate', author: 'anna', authorKey: 'anna', hash: `h${version}`, parentHash: version > 1 ? `h${version - 1}` : null, payload: { event: { version, recipients: ['k'], sealed: 's', keyId: `id${version}` } } } });

function lane({ waitMs = 200, againMs = 60_000, onAsk = null, bound = true } = {}) {
  const statements = []; const asks = []; let t = null;
  const rail = {
    storedStatements: () => statements,
    readVerifiedBodies: async () => ({ bodies: statements.map((s) => s.body) }),
  };
  const ref = { current: bound ? async (circleId, o) => { asks.push({ circleId, ...o }); onAsk?.(statements); } : null };
  const made = createKeyLaneAsk({
    keyRail: () => rail, spineCatchUpRef: ref, ownDevicesIn: async () => [{ address: 'my-box' }], waitMs, againMs, stepMs: 5,
    now: () => t ?? Date.now(),
  });
  return { ...made, statements, asks, at: (x) => { t = x; } };
}

describe('asking before a rotation', () => {
  it('asks the key lane alone, own devices first, and goes on as soon as something lands', async () => {
    const l = lane({ waitMs: 5_000, onAsk: (s) => { setTimeout(() => s.push(rotation(2)), 20); } });
    const from = Date.now();
    expect(await l.askFirst('c')).toBe(true);
    expect(Date.now() - from).toBeLessThan(2_000);
    expect(l.asks).toEqual([{ circleId: 'c', own: ['my-box'], only: 'key' }]);
  });

  it('a silent circle: the wait ends, and the caller judges again', async () => {
    const l = lane({ waitMs: 40 });
    expect(await l.askFirst('c')).toBe(true);
  });

  it('asked a moment ago: not again, so an answer cannot start the next ask; another circle is asked', async () => {
    const l = lane({ waitMs: 20 });
    await l.askFirst('c');
    expect(await l.askFirst('c')).toBe(false);
    expect(await l.askFirst('d')).toBe(true);
    expect(l.asks.map((a) => a.circleId)).toEqual(['c', 'd']);
  });

  it('nobody to ask through yet: false at once', async () => {
    expect(await lane({ bound: false }).askFirst('c')).toBe(false);
  });
});

describe('asking after an own version', () => {
  it('once per new version; a re-wrap of the same version and a first key do not ask', async () => {
    const l = lane();
    l.statements.push(rotation(1)); await l.askAfterOwn('c');
    expect(l.asks.length).toBe(0);
    l.statements.push(rotation(2)); await l.askAfterOwn('c'); await l.askAfterOwn('c');
    await new Promise((r) => { setTimeout(r, 5); });
    expect(l.asks.length).toBe(1);
    l.statements.push(rotation(3)); await l.askAfterOwn('c');
    await new Promise((r) => { setTimeout(r, 5); });
    expect(l.asks.length).toBe(2);
  });
});

describe('the round that would take somebody out', () => {
  const circle = ({ news = false, asks = true } = {}) => {
    let recipients = ['own', 'gone']; const did = { asked: 0, revoked: 0 };
    const producer = {
      ownsRoot: true, sealingIdentity: { publicKey: async () => 'own' },
      keyHolders: { of: (k) => (k === 'gone' ? 'cas' : null), forget: async () => {}, markTakenOut: async () => {} },
      keyLane: asks ? { askFirst: async () => { did.asked += 1; if (news) recipients = ['own']; return true; } } : {},
      controlAgent: {
        keyStore: { read: async () => ({ version: 1, recipients }) },
        revokeRecipients: async ({ publicKeys, stillOut }) => { did.revoked += 1; return { rotated: true, taken: await stillOut(publicKeys) }; },
      },
    };
    return { did, round: () => checkKeyAudience({ circleId: 'c', producer, storagePosture: 'p2', memberStatusOf: async () => 'out', log: quiet }) };
  };

  it('somebody rotated already: this device does not', async () => {
    const { did, round } = circle({ news: true });
    await round();
    expect(did).toEqual({ asked: 1, revoked: 0 });
  });

  it('nobody did: it rotates, after one ask', async () => {
    const { did, round } = circle();
    expect((await round()).revoked).toBe(1);
    expect(did).toEqual({ asked: 1, revoked: 1 });
  });

  it('a shell without the ask rotates as before', async () => {
    const { did, round } = circle({ asks: false });
    expect((await round()).revoked).toBe(1);
    expect(did).toEqual({ asked: 0, revoked: 1 });
  });
});
