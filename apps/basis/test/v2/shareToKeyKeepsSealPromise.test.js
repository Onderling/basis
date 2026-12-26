/**
 * A SHARE TO A PERSON'S PUBLISHED KEY KEEPS THE CIRCLE'S PROMISE TO SEAL, as the two circle doors do.
 *
 * A circle whose posture promises client-side sealing (p2, p3) has nothing to seal or grant with once the pod session
 * is gone. The share is then refused, in words, and nothing is written, sent or announced. Before, the silent way wrote
 * and sent a PLAIN copy and the notify way announced a grant nobody had been given; both answered ok.
 */
import { describe, it, expect } from 'vitest';
import { generateKeypair, recipientStrategy } from '@onderling/pod-client';
import { sealItem } from '@onderling/item-store';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { shareItemToPublishedKey, shareFailureKey } from '../../src/v2/circleShare.js';

const sealCopy = (item, keys) => sealItem(item, (text) => recipientStrategy({ recipients: keys }).seal(text));

async function share({ storagePosture, shareOutOfCircle, enforcement = null, extra = {} }) {
  const svc = makeCircleLists();
  const src = await svc.createList('A', 'boodschappen', 'alice');
  const bob = generateKeypair();
  const sent = []; const notices = [];
  const r = await shareItemToPublishedKey({
    resolveService: async () => svc,
    enforcementFor: () => enforcement,
    policyOf: () => ({ storagePosture, shareOutOfCircle }),
    itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'alice', recipient: 'webid:bob', recipientNetworkKey: 'net-bob',
    sealCopy, sealingKeyFromNetworkKey: () => bob.publicKey,
    sendSharedCopy: (to, envelope) => { sent.push({ to, envelope }); },
    notify: (n) => { notices.push(n); },
    ...extra,
  });
  const rows = (await svc.stores.getStore('A').listByType('list')) ?? [];
  return {
    r, sent, notices,
    copies: rows.filter((x) => x?.sharedCopyOf),
    refs: (await svc.stores.getStore('B').listByType('shared-ref')) ?? [],
  };
}
const nothingLeft = ({ sent, notices, copies, refs }) => expect({ sent, notices, copies, refs }).toEqual({ sent: [], notices: [], copies: [], refs: [] });

describe('a share to a published key, in a circle that promised sealing', () => {
  for (const storagePosture of ['p2', 'p3']) {
    for (const shareOutOfCircle of ['silent', 'notify']) {
      it(`${storagePosture}, ${shareOutOfCircle}: no pod session → refused, and nothing left the circle`, async () => {
        const out = await share({ storagePosture, shareOutOfCircle });
        expect(out.r).toEqual({ ok: false, error: 'seal-unavailable', posture: storagePosture });
        nothingLeft(out);
      });
    }
  }

  it('silent, with a pod session but nothing to seal the copy with: refused, never a plain copy', async () => {
    for (const extra of [{ sealCopy: undefined }, { sealingKeyFromNetworkKey: undefined }, { sealingKeyFromNetworkKey: () => null }]) {
      const out = await share({ storagePosture: 'p2', shareOutOfCircle: 'silent', enforcement: { onShare: async () => {} }, extra });
      expect(out.r).toEqual({ ok: false, error: 'seal-unavailable', posture: 'p2' });
      nothingLeft(out);
    }
  });

  it('a circle that promised no sealing keeps its no-pod way', async () => {
    const silent = await share({ storagePosture: 'p0', shareOutOfCircle: 'silent' });
    expect(silent.r.ok).toBe(true);
    expect(silent.sent).toHaveLength(1);
    expect((await share({ storagePosture: 'p0', shareOutOfCircle: 'notify' })).r.ok).toBe(true);
  });

  it('the person is told what to do, in the sentence the circle doors use', () => {
    expect(shareFailureKey({ ok: false, error: 'seal-unavailable' }, { toPerson: true })).toBe('circle.share.error.seal_unavailable');
  });
});
