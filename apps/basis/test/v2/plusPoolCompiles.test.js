/**
 * THE "+" SUGGESTION POOL COMPILES ITS PHRASES ONCE, NOT PER EXAMPLE: one pool read goes through every gate example (163
 * of them) and reads each as the "+" reads a line. That read compiled every gate pattern of both languages again per
 * example and per list word it tried (the add-to-list reading tried the line's last one to three words as a list's name),
 * and on a phone the pool took about 7 s after every start (a line typed meanwhile waited 13 s). Counted here over the
 * real gate words and two circles: the compiles of one pool read stay bounded, whatever the number of examples.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/v2/gatePhrases.js', async (importOriginal) => {
  const m = await importOriginal();
  return { ...m, compilePhrase: vi.fn(m.compilePhrase) };
});

const { compilePhrase } = await import('../../src/v2/gatePhrases.js');
const { plusSuggestionPool } = await import('../../src/v2/vandaagPlus.js');
const { catalogueManifests } = await import('../../src/v2/manifestSources.js');
const { GATE_WORDS } = await import('../../src/v2/gateWords.js');

const manifestsByOrigin = Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
const list = (name, extra = {}) => ({ name, kind: 'list', defaultChild: null, aliases: [], ...extra });
const circles = [
  { id: 'k1', name: 'Thuis', manifestsByOrigin, lists: [list('boodschappen', { kind: 'shopping' }), list('klusjes', { defaultChild: 'task' })] },
  { id: 'k2', name: 'Buurt', manifestsByOrigin, lists: [list('feest')] },
];
const patterns = Object.values(GATE_WORDS).reduce((n, entries) => n + Object.entries(entries ?? {})
  .filter(([id]) => !id.startsWith('_')).reduce((k, [, e]) => k + (e?.patterns?.length ?? 0), 0), 0);

describe('one "+" pool read', () => {
  it('compiles the gate phrases a bounded number of times, not again per example', () => {
    plusSuggestionPool({ circles, lang: 'nl' });   // warm: what is compiled once for good is compiled here
    compilePhrase.mockClear();
    const pool = plusSuggestionPool({ circles: circles.map((c) => ({ ...c })), lang: 'en' });
    expect(pool.length).toBeGreaterThan(0);
    // a few compiles of the whole table (one per set of list words a read meets) is the most it may take
    expect(compilePhrase.mock.calls.length).toBeLessThanOrEqual(4 * patterns);
  });
});
