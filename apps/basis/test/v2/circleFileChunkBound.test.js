// @reads-source
/**
 * THE REASSEMBLER IS BOUNDED BY THE ASKED FILE (ruled 2026-12-23): a file over the fan's cap comes as the answer to an
 * ask, in chunks the secure agent reassembles before the app sees it. The reassembler holds no more for one transfer
 * than the largest such answer (ASKED_FILE_MAX_BYTES, sealed, with its few fields), instead of a fixed 24 MB; every shell
 * gets that bound through the one composition of the agent (realAgent). That the reassembler drops a transfer over its
 * `maxTransferChars` is the secure agent's own test (peerChunking); here the two numbers are pinned to agree.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ASKED_FILE_MAX_BYTES, CHUNK_TRANSFER_MAX_CHARS } from '../../src/v2/circleMediaFan.js';

// what the reassembler counts: the serialised payload (peerChunking chunks the JSON of it)
const answerChars = (fileBytes) => JSON.stringify({
  subtype: 'circle-media-bytes', circleId: 'c'.repeat(64), msgId: 'm'.repeat(96), ts: Date.now(), key: 'k'.repeat(128),
  sealed: `fp1:${'A'.repeat(Math.ceil((fileBytes * 64) / 27))}`,   // sealed as a post seals it
}).length;

describe('the chunk bound and the asked file agree', () => {
  it('an answer carrying a file at the asked limit fits the bound; one carrying twice that does not', () => {
    expect(answerChars(ASKED_FILE_MAX_BYTES)).toBeLessThanOrEqual(CHUNK_TRANSFER_MAX_CHARS);
    expect(answerChars(ASKED_FILE_MAX_BYTES * 2)).toBeGreaterThan(CHUNK_TRANSFER_MAX_CHARS);
    expect(CHUNK_TRANSFER_MAX_CHARS).toBeLessThan(24 * 1024 * 1024);   // the reassembler's default it replaces
  });

  it('the one composition of the agent hands the bound to the secure agent, which hands it to its reassembler', () => {
    const real = readFileSync(fileURLToPath(new URL('../../src/core/agent/realAgent.js', import.meta.url)), 'utf8');
    expect(real).toMatch(/chunkMaxTransferChars: CHUNK_TRANSFER_MAX_CHARS/);
    const secure = readFileSync(fileURLToPath(new URL('../../../../packages/secure-agent/src/createSecureAgent.js', import.meta.url)), 'utf8');
    expect(secure).toMatch(/makeChunkReassembler\(\{[^]*?maxTransferChars: opts\.chunkMaxTransferChars/);
  });
});
