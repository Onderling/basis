/**
 * THE BOX'S TELEGRAM DOOR FOLLOWS THE ROUTE TOO (decision 2026-12-25, "A circle's chat keeps other people's words off a
 * route somebody outside can read"). The door builds the same assistant engine as web and the phone; it used to build it
 * with no route, so the engine took it for a door with nobody else's words and sent the circle's items to whichever
 * model it had. Now the route the model answers by comes with the model (`buildAssistantLlm`'s `route`), and on a route
 * somebody outside can read, or one nobody named, the items stay on the box.
 */
import { describe, it, expect } from 'vitest';
import { InMemoryBridge } from '@onderling/chat-agent';
import { mergeManifests } from '../../src/manifestMerge.js';
import { createMockHouseholdAgent, mockHouseholdManifest } from '../../src/core/agent/mockAgent.js';
import { createTelegramRunner } from '../../src/telegram/runner.js';
import { interpretToCommand } from '../../src/v2/interpretCommand.js';

const t = (k, p) => (p && typeof p === 'object' && Object.keys(p).length ? `${k}:${JSON.stringify(p)}` : k);
const ITEMS = [{ id: 'n1', kind: 'note', label: 'the garage code is with Bram' }];

async function ask(llmRoute, line = 'who has the garage code') {
  const bridge = new InMemoryBridge({ id: 'telegram' });
  const agent = createMockHouseholdAgent();
  const sent = [];
  const llm = { invoke: async (req) => { sent.push(JSON.stringify({ system: req.system, messages: req.messages })); return { replyText: 'I cannot tell.' }; } };
  const runner = createTelegramRunner({
    bridge, callSkill: (app, op, args) => agent.callSkill(app, op, args),
    catalogue: mergeManifests([{ manifest: mockHouseholdManifest }]), manifestsByOrigin: { household: mockHouseholdManifest },
    allowedChatIds: ['42'], t, lang: 'en', interpret: interpretToCommand, llm, loadItems: async () => ITEMS, collectMs: 0,
    ...(llmRoute !== undefined ? { llmRoute } : {}),
  });
  await runner.start();
  bridge.clearOutbox();
  await bridge.simulateIncoming({ chatId: '42', text: line, sender: { bridgeUid: '42', displayName: 'Anna' } });
  await runner.idle('42');
  return { sent, out: bridge.outbox.map((m) => m.text) };
}

describe('the Telegram door follows the route its model answers by', () => {
  it('a confidential route this box checked: the circle\'s items go, as before', async () => {
    const { sent } = await ask({ kind: 'confidential', confidential: true, host: 'enclave.example' });
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.join('\n')).toContain('with Bram');
  });

  it('a company\'s route: the person\'s line goes, the circle\'s items stay, and the reply says something stayed', async () => {
    const { sent, out } = await ask({ kind: 'cloud', confidential: false, host: 'model.example' });
    expect(sent.join('\n')).toContain('who has the garage code');
    expect(sent.join('\n')).not.toContain('with Bram');
    expect(out.join('\n')).toContain('circle.bot.words_stayed');
  });

  it('a model with no route named: counted as one somebody outside can read', async () => {
    const { sent } = await ask(undefined);
    expect(sent.join('\n')).not.toContain('with Bram');
  });
});
