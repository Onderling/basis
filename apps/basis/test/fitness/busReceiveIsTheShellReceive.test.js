/**
 * THE BUS TAKES THE RECEIVE A SHELL'S TRANSPORT TAKES. Real-agent tests on an in-process bus (test/support/pairRealAgents.js)
 * reach the secure agent without connectPeerTransport. Until 2027-01-01 the harness handed the bus the shell router
 * itself, so a bus walk skipped the agent's routed receive: the ask-back filter, `speakAsHeard.read`, the pairing request,
 * the cut old envelope, the not-understood answers, a held circle heard, and the shell door a message inside another goes
 * through. Four bus cases of a retired-address bug were green while the relay walk showed it.
 *
 * Pinned two ways. The sources: connectPeerTransport builds its receive from the one composition (`routedReceive`,
 * routedReceive.js), the agent hands the same one out as `receiveThrough`, and the harness's bus handler goes through
 * it. And a crossing: a kind the hearer does not route, sent over the bus, is answered not-understood by her agent, as
 * on a relay (notUnderstood.relay.test.js); the bare router never answered it.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { WIRE_VERSION } from '@onderling/core';
import { bootRealAgentNode, connectAgentsOverBus, addCardOf, teardown, until } from '../support/pairRealAgents.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.resolve(HERE, rel), 'utf8');
const AGENT = read('../../src/core/agent/realAgent.js');
const HARNESS = read('../support/pairRealAgents.js');

/** The text of connectPeerTransport's body, up to the next method of the agent. */
function connectBody() {
  const at = AGENT.indexOf('async connectPeerTransport(');
  expect(at, 'connectPeerTransport is in realAgent.js').toBeGreaterThan(0);
  const end = AGENT.indexOf('retryPendingCompanionRevokes', at);
  return AGENT.slice(at, end > at ? end : undefined);
}

describe('the bus receive is the shell receive', () => {
  it('connectPeerTransport builds its receive from the one composition, and hands every transport that one', () => {
    const body = connectBody();
    expect(body).toMatch(/const routedOnPeerMessage = routedReceive\(onPeerMessage\);/);
    // no second receive beside it: the router is reached only through the routed one
    expect(body, 'a receive step written inline in connectPeerTransport (put it in routedReceive.js)').not.toMatch(/speakAsHeard\.read|restoredAskBack\.receive|__pairReq|__ntfyEnv|shellDoorRef\.current\s*=/);
    const handed = [...body.matchAll(/onPeerMessage:\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
    expect(handed.length, 'connectPeerTransport hands a receive to its transports').toBeGreaterThan(0);
    expect(new Set(handed)).toEqual(new Set(['routedOnPeerMessage']));
  });

  it('the agent builds the routed receive once, from routedReceive.js, and hands the same out as receiveThrough', () => {
    expect(AGENT).toMatch(/import \{ createRoutedReceive \} from '\.\/routedReceive\.js';/);
    expect(AGENT.match(/createRoutedReceive\(/g)?.length, 'one composition of the routed receive').toBe(1);
    expect(AGENT).toMatch(/receiveThrough: \(shellRouter\) => routedReceive\(shellRouter\)/);
  });

  it('the harness bus handler goes through receiveThrough, never to the router itself', () => {
    const opts = HARNESS.slice(HARNESS.indexOf('secureAgentOpts: {'));
    const handler = opts.match(/onPeerMessage:\s*([^\n,]+)/)?.[1] ?? '';
    expect(handler, 'the bus handler of bootRealAgentNode').toMatch(/busReceiveRef\.fn/);
    expect(handler).not.toMatch(/routerRef/);
    expect(HARNESS).toMatch(/busReceiveRef\.fn = agent\.receiveThrough\(\(env\) => routerRef\.fn\?\.\(env\)\);/);
  });

  describe('a crossing over the bus', () => {
    const nodes = [];
    afterEach(async () => { await teardown(...nodes.splice(0)); });

    it('a kind the hearer does not route, sent over the bus, is answered not-understood by the routed receive', { timeout: 60_000 }, async () => {
      const opts = () => ({ contactChannel: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() } });
      const me = await bootRealAgentNode('me', opts()); nodes.push(me);
      const ann = await bootRealAgentNode('ann', opts()); nodes.push(ann);
      await connectAgentsOverBus(me, ann);
      await addCardOf(me, ann); await addCardOf(ann, me);
      // the answers her agent sends: they leave through its own send gate, then the secure agent
      const answers = [];
      const peer = ann.agent.sa.peer;
      const sendTo = peer.sendTo;
      peer.sendTo = (to, payload, o) => { if (payload?.subtype === 'not-understood') answers.push(payload); return sendTo(to, payload, o); };
      try {
        await me.agent.sendPeerMessage(ann.pubKey, { subtype: 'from-a-sibling-shell', msgId: 'bus-1' });
        // the bus handed her router the envelope without the routed receive before 2027-01-01: no answer came
        expect(await until(() => (answers.length ? answers : null), { timeout: 10_000, step: 100 }), 'she answered, over the bus')
          .toEqual([{ subtype: 'not-understood', of: 'from-a-sibling-shell', wire: WIRE_VERSION }]);
      } finally { peer.sendTo = sendTo; }
    });
  });
});
