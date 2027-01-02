// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE HOLD QUEUE'S LIMITS ARE IN THE PARAMETER REGISTER (docs/conventions/parameters.md). How long a held message
 * waits for its peer, how many wait for one peer and how many failed attempts stop the attempts are tunables, so each
 * is declared with `param({ key, scope, kind, default })` and the option falls back to that declaration, not to a bare
 * literal at the use site. Every shell (web, phone, box) builds its secure agent with these defaults, so one
 * declaration covers all three. The 24 h stays tied to the relay's queue TTL by queueRetentionMatchesTheApp.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { VaultMemory } from '@onderling/vault';
import { createSecureAgent } from '../src/createSecureAgent.js';

const SRC = readFileSync(new URL('../src/createSecureAgent.js', import.meta.url), 'utf8');

const LIMITS = [
  { opt: 'holdTtlMs', key: 'secureAgent.holdTtlMs', stat: 'ttlMs', value: 24 * 60 * 60 * 1000 },
  { opt: 'holdMaxPerPeer', key: 'secureAgent.holdMaxPerPeer', stat: 'maxPerPeer', value: 50 },
  { opt: 'holdMaxDeliveryFailures', key: 'secureAgent.holdMaxDeliveryFailures', stat: 'maxDeliveryFailures', value: 3 },
  // the two waits of the hold (holdWaitsAreBounded.test.js): for the stored outbox to be read, for one held message to be sent
  { opt: 'outboxRestoreWaitMs', key: 'secureAgent.outboxRestoreWaitMs', stat: 'outboxRestoreWaitMs', value: 30_000 },
  { opt: 'flushPutWaitMs', key: 'secureAgent.flushPutWaitMs', stat: 'flushPutWaitMs', value: 2 * 60 * 1000 },
];

describe('the hold limits are params', () => {
  for (const { opt, key } of LIMITS) {
    it(`${opt} is declared in the register as ${key}, and the option falls back to it`, () => {
      const decl = new RegExp(`const ([A-Z_]+) = param\\(\\{ key: '${key.replace('.', '\\.')}', scope: PARAM_SCOPE\\.DEVICE, kind: PARAM_KIND\\.INTERNAL, default: `);
      const m = SRC.match(decl);
      expect(m, `no param({ key: '${key}' }) in createSecureAgent.js`).toBeTruthy();
      const use = SRC.match(new RegExp(`opts\\.${opt}\\)\\s*\\?\\s*opts\\.${opt}\\s*:\\s*([^;\\n]+)`));
      expect(use?.[1]?.trim(), `opts.${opt} falls back to a bare value, not to ${m?.[1]}`).toBe(m?.[1]);
    });
  }

  it('an agent built with no options holds by the declared defaults', async () => {
    const a = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false });
    const { limits } = a.holdStats();
    for (const { stat, value } of LIMITS) expect(limits[stat]).toBe(value);
  });

  it('for the two waits, Infinity through the option means no bound, as 0 and less do, and never the declared default', async () => {
    for (const none of [Infinity, 0, -1]) {
      const a = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, outboxRestoreWaitMs: none, flushPutWaitMs: none });
      expect(a.holdStats().limits, `given ${none}`).toMatchObject({ outboxRestoreWaitMs: 0, flushPutWaitMs: 0 });
      await a.shutdown();
    }
  });
});
