/**
 * ONE comparison on both phones. The asker's phone (their ask against what members released) and the offerer's phone
 * (what arrives against their own offerings) must give the same answer for one pair: before this, the asker's side
 * compared the words of the two texts and the offerer's side compared tags, so one could be told of a match the
 * other never saw.
 */
import { describe, it, expect } from 'vitest';
import { askFitsOffering, findOfferingMatches } from '../../src/v2/offeringFit.js';
import { askMatchChoices } from '../../src/v2/askMatches.js';
import { evaluateItemForDrivers } from '../../src/core/handlers/driverMatchNotify.js';

/** Does the OFFERER's phone see the pair: the ask arriving against that one offering as their own driver. */
const offererSees = async (ask, offering) => {
  const out = await evaluateItemForDrivers({ item: { text: ask, intent: 'ask' }, getDrivers: async () => ({ mine: { kind: 'offering', text: offering, tags: [] } }), side: 'seeks' });
  return out.some((m) => !m.weak);
};

const PAIRS = [
  ['Heeft iemand een hamer?', 'Ik leen mijn hammer uit'],
  ['my bike is broken', 'Ik repareer fietsen'],
  ['wie kan helpen met mijn belasting', 'Tax returns and forms'],
  ['zonnepanelen schoonmaken', 'zonnepanelen schoonmaken'],
  ['ik zoek hulp', 'ik help graag'],
  ['wie heeft een ladder', 'Fietsen repareren'],
];

describe('the asker\'s phone and the offerer\'s phone agree on every pair', () => {
  for (const [ask, offering] of PAIRS) {
    it(`"${ask}" and "${offering}"`, async () => {
      expect(Boolean(askFitsOffering(ask, { text: offering }))).toBe(await offererSees(ask, offering));
    });
  }

  it('and the answers are the ones a label gives: the first three meet, the last three do not', () => {
    expect(PAIRS.map(([ask, offering]) => Boolean(askFitsOffering(ask, { text: offering })))).toEqual([true, true, true, false, false, false]);
  });
});

describe('askFitsOffering — on labels, in the offerer\'s words', () => {
  it('a Dutch ask meets an English offering through the table, and names the offering\'s word', () => {
    expect(askFitsOffering('Heeft iemand een hamer?', { text: 'Ik leen mijn hammer uit' })).toMatchObject({ words: ['hammer'] });
  });

  it('"help" on both sides is not a match (it was: the two texts shared the word)', () => {
    expect(askFitsOffering('I need help', { text: 'Happy to help with anything' })).toBe(null);
  });

  it('the same plain word on both sides is not a match until someone accepts it as a label', () => {
    expect(askFitsOffering('zonnepanelen schoonmaken', { text: 'zonnepanelen schoonmaken' })).toBe(null);
    expect(askFitsOffering('zonnepanelen schoonmaken', { text: 'zonnepanelen schoonmaken', tags: ['zonnepanelen'] })).toBe(null);
  });

  it('a label the offerer accepted is matched by the same word in the ask only through the table', () => {
    expect(askFitsOffering('fiets kapot', { text: 'Ik sleutel graag', tags: ['bike'] })).toMatchObject({ words: ['bike'] });
  });
});

describe('the callers hand the comparison in', () => {
  const members = [
    { id: 'bram', circleAddress: 'addr-bram', displayName: 'Bram', offerings: [{ text: 'Ik repareer fietsen' }] },
    { id: 'cato', circleAddress: 'addr-cato', displayName: 'Cato', offerings: [{ text: 'Happy to help' }] },
  ];

  it('findOfferingMatches finds the member whose offering shares a label, not the one who shares a filler word', () => {
    expect(findOfferingMatches({ query: 'Can someone help with my bike?', members }).map((m) => m.id)).toEqual(['bram']);
  });

  it('the matches under my own ask are the same ones', () => {
    const ask = { id: 'p1', text: 'Can someone help with my bike?', addedBy: 'ann', source: { intent: 'ask', type: 'ask' }, intent: 'ask' };
    const out = askMatchChoices(ask, { viewerId: 'ann', members });
    expect(out.map((m) => [m.webid, m.offering])).toEqual([['bram', 'Ik repareer fietsen']]);
  });
});
