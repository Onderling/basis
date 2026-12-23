/**
 * THE REASSEMBLER IS BOUNDED BY THE ASKED FILE (ruled 2026-12-23): a file over the fan's cap comes as the answer to an
 * ask, in chunks the secure agent reassembles before the app sees it. The reassembler holds no more for one transfer
 * than the largest such answer (ASKED_FILE_MAX_BYTES, sealed, with its few fields), instead of a fixed 24 MB; every shell
 * gets that bound through the one composition of the agent (realAgent).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeChunkReassembler, chunkPayloadForRoute } from '../../../../packages/secure-agent/src/peerChunking.js';
import { ASKED_FILE_MAX_BYTES, CHUNK_TRANSFER_MAX_CHARS } from '../../src/v2/circleMediaFan.js';

const sealedAnswer = (fileBytes) => ({ subtype: 'circle-media-bytes', circleId: 'c1', key: 'k7abcdefgh', sealed: `fp1:${'A'.repeat(Math.ceil((fileBytes * 4) / 3))}` });
const through = (payload) => {
  const got = []; const dropped = [];
  const re = makeChunkReassembler({ onPayload: (w) => got.push(w), onDrop: (r) => dropped.push(r), maxTransferChars: CHUNK_TRANSFER_MAX_CHARS });
  for (const part of chunkPayloadForRoute(payload, 256 * 1024)) re({ _from: 'ann', payload: part });
  return { got, dropped };
};

describe('the chunk bound and the asked file agree', () => {
  it('an answer carrying a file at the asked limit is reassembled', () => {
    const { got, dropped } = through(sealedAnswer(ASKED_FILE_MAX_BYTES));
    expect(dropped).toEqual([]);
    expect(got).toHaveLength(1);
  });

  it('a transfer well over it is dropped, never held whole', () => {
    const { got, dropped } = through(sealedAnswer(ASKED_FILE_MAX_BYTES * 2));
    expect(dropped[0]).toBe('chunk-too-large');   // the rest of that transfer's chunks then meet a gap: dropped too
    expect(got).toEqual([]);
    expect(CHUNK_TRANSFER_MAX_CHARS).toBeLessThan(24 * 1024 * 1024);
  });

  it('the one composition of the agent hands the bound to the secure agent, which hands it to its reassembler', () => {
    const real = readFileSync(fileURLToPath(new URL('../../src/core/agent/realAgent.js', import.meta.url)), 'utf8');
    expect(real).toMatch(/chunkMaxTransferChars: CHUNK_TRANSFER_MAX_CHARS/);
    const secure = readFileSync(fileURLToPath(new URL('../../../../packages/secure-agent/src/createSecureAgent.js', import.meta.url)), 'utf8');
    expect(secure).toMatch(/makeChunkReassembler\(\{[^]*?maxTransferChars: opts\.chunkMaxTransferChars/);
  });
});
