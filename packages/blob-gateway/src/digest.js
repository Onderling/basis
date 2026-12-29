// digest.js — the name of a sealed file's CONTENT, carried in its manifest line (`enc.digest`).
//
// A bucket key names WHERE a file is, and every reader of the post holds it: a key alone cannot tell the file the poster
// sealed from other sealed text put under the same key. The line carries the digest of the sealed text the poster's
// device made, so any copy (from a bucket, a member, a box) is checked against it before it is opened or kept. The
// digest is of the SEALED text, so a holder without the key (a box, the bucket) can check it too.
import { hashHex } from '@onderling/core';

/** The digest shape a line carries: `sha256:` and 64 lowercase hex. */
export const SEALED_DIGEST_SHAPE = /^sha256:[0-9a-f]{64}$/;

/** The digest of a sealed envelope string, as a manifest line names it. */
export function sealedDigest(sealed) {
  if (typeof sealed !== 'string') throw new Error('sealedDigest: sealed text required');
  return `sha256:${hashHex(sealed)}`;
}

/** Whether `sealed` is the text the digest names (false for a digest of the wrong shape). */
export function matchesSealedDigest(sealed, digest) {
  return typeof sealed === 'string' && typeof digest === 'string' && SEALED_DIGEST_SHAPE.test(digest) && sealedDigest(sealed) === digest;
}
