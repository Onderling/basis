/**
 * The check around a model client reads everything a call says: the instruction and every part of a message, not only
 * messages that are one string. What it misses leaves the device without a question.
 */
import { describe, it, expect } from 'vitest';
import { createSendCheck } from '../../src/assistant/sendCheck.js';

const IBAN = 'NL91 ABNA 0417 1643 00';
const FOUND = [{ kind: 'iban', value: IBAN }];
const user = (content) => [{ role: 'user', content }];

const PLACES = {
  'the instruction': { system: `The rent goes to ${IBAN}.`, messages: user('when is the rent due') },
  'a text part': { system: 's', messages: user([{ type: 'text', text: `pay ${IBAN}` }]) },
  'a part that is a bare string': { system: 's', messages: user(['pay', IBAN]) },
  'a part inside a part': { system: 's', messages: user([{ type: 'tool_result', content: [{ type: 'text', text: `account ${IBAN}` }] }]) },
};

const model = (reply = { replyText: 'ok' }) => {
  const sent = [];
  return { sent, invoke: async (req) => { sent.push(req); return reply; } };
};

describe('the question before sending reads the whole call', () => {
  for (const [place, req] of Object.entries(PLACES)) {
    it(`asks about an account number in ${place}, and nothing leaves`, async () => {
      const llm = model();
      const check = createSendCheck();
      await expect(check.around(llm).invoke(req)).rejects.toThrow('asked-before-sending');
      expect(check.asked).toEqual(FOUND);
      expect(llm.sent).toEqual([]);
    });

    it(`sends a placeholder for it in ${place} when the person said "without"`, async () => {
      const llm = model({ replyText: 'paid to [iban]' });
      const r = await createSendCheck({ answer: { how: 'without', found: FOUND } }).around(llm).invoke(req);
      const said = JSON.stringify(llm.sent[0]);
      expect(said).not.toContain('0417');
      expect(said).toContain('[iban]');
      expect(said).toContain('stands for a value the member kept back');
      expect(r.replyText).toBe(`paid to ${IBAN}`);
    });
  }

  it('leaves a call with nothing to ask about as it was', async () => {
    const llm = model();
    const req = { system: 's', messages: user([{ type: 'text', text: 'hello' }]), tools: [{ id: 'addNote' }] };
    await createSendCheck().around(llm).invoke(req);
    expect(llm.sent).toEqual([req]);
  });
});
