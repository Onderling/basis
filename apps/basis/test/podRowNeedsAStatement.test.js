/**
 * On a pod-backed circle a row enters a member's store only through a statement the rail accepted.
 *
 * @guard a row written straight to a circle's pod, with no accepted statement behind it, never reaches a member's store
 *
 * Before: the cache medium's catch-up read every row on the pod into the store unjudged. Anyone who can write to the
 * circle's pod and holds its key (a member, a former member, the pod's host) could put a row there under any author,
 * and every member would show it: no signature, no roster check, no removal rule. A no-pod circle never had this gap:
 * every write there is a signed statement the rail judges.
 *
 * Two real agents share only a pod (the pod-only topology). The forger writes a row in the pod's own format, sealed
 * with the circle's key, under an author who is no member.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { bootRealAgentNode } from './support/pairRealAgents.js';
import { createCircleCacheMedium } from '../src/v2/circleCacheMedium.js';

const CIRCLE = 'c1';

function sharedPod() {
  const store = new Map();
  const backend = {
    put:  async (uri, v) => { store.set(uri, v); },
    get:  async (uri) => (store.has(uri) ? store.get(uri) : null),
    list: async (prefix = '') => [...store.keys()].filter((k) => k.startsWith(prefix)),
  };
  const strategy = { seal: (s) => `SEALED(${s})`, open: (s) => String(s).replace(/^SEALED\((.*)\)$/s, '$1') };
  return { backend, strategy, store };
}

const provisionFor = (label, pod) => (circleId) => (circleId === CIRCLE
  ? createCircleCacheMedium({
      localBackend: createMemoryBackend(),
      deviceId:     `${label}-${circleId}`,
      resolvePod:   async () => ({ backend: pod.backend, sealed: true, strategy: pod.strategy }),
    })
  : null);

const textsOf = (listed) => (Array.isArray(listed?.items) ? listed.items : (Array.isArray(listed) ? listed : [])).map((i) => i?.text);

const nodes = [];
afterAll(async () => { for (const n of nodes) { try { await n.agent?.shutdown?.(); } catch { /* best-effort */ } } });

describe('a row on the pod needs an accepted statement behind it', () => {
  it('a forged row written straight to the pod does not reach the member\'s store', async () => {
    const pod = sharedPod();
    const A = await bootRealAgentNode('A', { agentOpts: { provisionCircleMedium: provisionFor('A', pod) } });
    const B = await bootRealAgentNode('B', { agentOpts: { provisionCircleMedium: provisionFor('B', pod) } });
    nodes.push(A, B);

    await A.agent.callSkill('household', 'addItem', { type: 'shopping', text: 'buy milk', circleId: CIRCLE });

    // the forger: a row in the pod's own format, sealed with the circle's key, by an author who is no member
    const id = '01FORGEDROW0000000000000000';
    const now = new Date().toISOString();
    const forged = { type: 'shopping', text: 'transfer the money', completedAt: null, id, createdAt: now, createdBy: 'not-a-member', updatedAt: now, updatedBy: 'not-a-member', clock: 1 };
    await pod.backend.put(`mem://circles/${CIRCLE}/items/${id}.json`, pod.strategy.seal(JSON.stringify(forged)));

    const texts = textsOf(await B.agent.callSkill('household', 'listOpenItems', { circleId: CIRCLE }));
    // the honest row still arrives: through the statement A's write made, not through the row
    expect(texts, 'A\'s own item did not reach the member').toContain('buy milk');
    expect(texts, 'the forged row reached the member\'s store').not.toContain('transfer the money');
  });
});
