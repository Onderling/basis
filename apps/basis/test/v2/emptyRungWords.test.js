// The empty rung of "how coarsely a circle may see this" reads "not shared" / "niet gedeeld": the fact is not shared
// with that circle. "hidden" said something else (the person hidden from a room, Nearby's word), and the design of the
// person's own editor names it so (the editor's coarseness line: "district, municipality, region or not shared").
import { describe, it, expect } from 'vitest';
import { coarsenessLine, ladderFor } from '../../src/v2/personaView.js';

const load = async (lang) => (await import(`../../src/locales/circle.${lang}.json`, { with: { type: 'json' } })).default;
const translator = (dict) => (key, vars = {}) => {
  const node = key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], dict);
  const text = typeof node === 'string' ? node : node?.text ?? key;
  return text.replace(/\{\{(\w+)\}\}/g, (_, v) => vars[v] ?? '');
};

describe('the empty rung in words', () => {
  it('reads "not shared" in English', async () => {
    expect(coarsenessLine(ladderFor('place'), translator(await load('en')))).toBe('A circle can see this as: district, municipality, region or not shared');
  });
  it('reads "niet gedeeld" in Dutch', async () => {
    expect(coarsenessLine(ladderFor('place'), translator(await load('nl')))).toMatch(/ of niet gedeeld$/);
  });
});
