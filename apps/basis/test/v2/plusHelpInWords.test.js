/**
 * "WHAT CAN YOU DO?" IS ANSWERED IN A PERSON'S WORDS. The "+" help named its reads by their "/" names ("/get-note,
 * /list-entries") and a person read op ids. Each read is said in its description's words (the words the household bot's
 * help uses), and what it makes by the noun's own name; no op id, no "/" name and no locale key in either language.
 */
import { describe, it, expect } from 'vitest';
import { createPlusDoor } from '../../src/assistant/plusDoor.js';
import { EventLog } from '../../src/eventLog.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';
import { sharedLocale } from '../../src/locales/index.js';

// a translator over the shared bundle as both shells compose it (the noun block merged in; a `count` picks the plural
// form), echoing the key on a miss as t() does
const tOf = (lang) => (k, v = {}) => {
  const parts = k.split('.');
  const last = parts.pop();
  const parent = parts.reduce((o, p) => o?.[p], sharedLocale[lang]);
  const node = v.count != null ? (parent?.[`${last}_${v.count === 1 ? 'one' : 'other'}`] ?? parent?.[last]) : parent?.[last];
  const s = typeof node === 'string' ? node : node?.text;
  return (typeof s === 'string' ? s : (v.defaultValue ?? k)).replace(/\{\{(\w+)\}\}/g, (_, n) => String(v[n] ?? ''));
};

const helpIn = async (lang, line) => {
  const d = createPlusDoor({ llm: null, t: tOf(lang), lang, threads: createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() }), threadId: 'own:me', circles: async () => [], ownListsOf: async () => [] });
  return (await d.read(line)).done;
};

describe('the "+" help is in a person\'s words', () => {
  for (const [lang, line] of [['en', 'what can you do'], ['nl', 'wat kan je']]) {
    it(`${lang}: no "/" name, no op id, no locale key`, async () => {
      const said = await helpIn(lang, line);
      expect(said, 'help said something').toBeTruthy();
      // the two lines that list what it shows and makes (the examples further down may teach a typed line)
      const [shows, makes] = said.split('\n');
      expect(shows, 'no "/" name').not.toMatch(/(^|[\s,;:])\/[a-z]/);
      expect(shows, 'no op id (camelCase or dashed)').not.toMatch(/\b[a-z]+[A-Z][A-Za-z]*\b|\b[a-z]+-[a-z]+\b/);
      expect(`${shows}\n${makes}`, 'no locale key').not.toMatch(/\bnoun\.|\bcircle\.|\{\{/);
      expect(makes, 'makes by the noun\'s own name').toContain(lang === 'nl' ? 'notitie' : 'note');
    });
  }
});
