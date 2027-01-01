/**
 * AN OFFER SHOWS AS AN OFFER on the board both shells paint, read back through the agent.
 *
 * The agent's reply adapter writes the chat shell's `type: 'post'` onto every board row, so the badge translator,
 * which reads the stored type, saw no offer and said "ask" for every post (a two-phone walk: Offer chosen, ASK shown).
 * The adapter keeps the stored type beside it (`postType`); the translator reads that first.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from '../support/pairRealAgents.js';
import { noticeboardIntentOf } from '../../src/v2/circlePinboardScope.js';

describe('the board says what was posted', () => {
  let A;
  afterAll(async () => { await teardown(A); });
  it('ask, offer and lend come back as themselves', async () => {
    A = await bootRealAgentNode('ada');
    for (const intent of ['ask', 'offer', 'lend']) {
      await A.agent.callSkill('pinboard', 'postRequest', { intent, text: `post ${intent}`, groupId: 'c-ada', ...(intent === 'lend' ? { dueAt: Date.now() + 86_400_000 } : {}) });
    }
    const feed = await A.agent.callSkill('pinboard', 'listFeed', {});
    for (const intent of ['ask', 'offer', 'lend']) {
      const row = (feed?.items ?? []).find((x) => x?.text === `post ${intent}`);
      expect(row, intent).toBeTruthy();
      expect(row.type, 'the chat shell still reads its own type').toBe('post');
      expect(noticeboardIntentOf(row), intent).toBe(intent);
    }
  }, 60_000);
});
