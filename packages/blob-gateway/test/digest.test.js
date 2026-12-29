// A sealed file's line names its content (enc.digest): openBlob opens only the copy it names, and a reader that takes
// copies from others (requireDigest) opens no line without one.
import { describe, it, expect } from 'vitest';
import { generateKeypair, makeSealer, makeOpener } from '@onderling/pod-client/sealing';
import { uploadBlob, openBlob, createBlobGatekeeper } from '../src/index.js';
import { sealedDigest, matchesSealedDigest } from '../src/digest.js';
import { makeMemoryBucket, makeVerifier, makeAcl } from './helpers.js';

async function posted() {
  const { publicKey, privateKey } = generateKeypair();
  const bucket = makeMemoryBucket();
  const up = await uploadBlob({ bytes: new Uint8Array([5, 6, 7]), bucket, sealer: makeSealer([publicKey]), keyRef: 'grpkey://res/1' });
  const gate = createBlobGatekeeper({ verifyToken: makeVerifier({ t: 'me' }), acl: makeAcl([['me', up.ref]]), bucket });
  const open = (ref, o = {}) => openBlob({ ref, gate, token: 't', opener: makeOpener(privateKey), fetch: (url) => bucket.fetchPresigned(url), ...o });
  return { up, bucket, open, sealer: makeSealer([publicKey]) };
}

describe('the digest of a sealed file', () => {
  it('is sha256 of the sealed text, and matches only that text', () => {
    const d = sealedDigest('fp1:abc');
    expect(d).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(matchesSealedDigest('fp1:abc', d)).toBe(true);
    expect(matchesSealedDigest('fp1:abd', d)).toBe(false);
    expect(matchesSealedDigest('fp1:abc', 'md5:00')).toBe(false);
  });

  it('openBlob opens the copy the line names', async () => {
    const { up, open } = await posted();
    expect([...(await open(up.manifestLine, { requireDigest: true })).bytes]).toEqual([5, 6, 7]);
  });

  it('openBlob refuses other sealed text under the same key, though the key opens it', async () => {
    const { up, bucket, open, sealer } = await posted();
    await bucket.put(up.key, sealer('BQYI'));   // another file, sealed for the same reader, under the post's key
    await expect(open(up.manifestLine)).rejects.toMatchObject({ code: 'BLOB_DIGEST_MISMATCH' });
  });

  it('requireDigest: a line without a digest, or a bare ref, is not opened', async () => {
    const { up, open } = await posted();
    const { digest: _d, ...enc } = up.manifestLine.enc;
    await expect(open({ ...up.manifestLine, enc }, { requireDigest: true })).rejects.toMatchObject({ code: 'BLOB_NO_DIGEST' });
    await expect(open(up.ref, { requireDigest: true })).rejects.toMatchObject({ code: 'BLOB_NO_DIGEST' });
  });
});
