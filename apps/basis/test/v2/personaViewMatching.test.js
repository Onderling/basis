/**
 * The screen line per driver per circle: for each circle, every driver of the self that is in it, with its "use for
 * matching" value (off · quiet · notify) and whether the person chose it or it is the kind's default. Shown for
 * drivers the circle does not see too: matching is not showing.
 */
import { describe, it, expect } from 'vitest';
import { setDisclosure, createDisclosurePolicy } from '@onderling/agent-registry';
import { buildMijViewModel } from '../../src/v2/personaView.js';

const driver = (kind, text, tags = []) => ({ kind, text, tags });
const C = 'circle-1';

describe('buildMijViewModel — the matching rows of a circle', () => {
  const general = {
    id: 'default', name: 'Ann',
    properties: { fiets: driver('offering', 'Fietsen maken', ['fiets']), schaken: driver('hobby', 'Schaken', ['schaken']) },
    disclosure: setDisclosure(createDisclosurePolicy(), C, 'fiets', { matchMode: 'quiet' }),
  };

  it('lists every driver with its value; a default is marked as not chosen', () => {
    const model = buildMijViewModel({ personas: [general], circles: [{ id: C, name: 'Straat' }] });
    expect(model.circles[0].matching).toEqual([
      { personaId: 'default', key: 'fiets', kind: 'offering', text: 'Fietsen maken', mode: 'quiet', chosen: true },
      { personaId: 'default', key: 'schaken', kind: 'hobby', text: 'Schaken', mode: 'quiet', chosen: false },
    ]);
  });

  it('is per circle: the choice in one circle says nothing about another', () => {
    const model = buildMijViewModel({ personas: [general], circles: [{ id: C }, { id: 'circle-2' }] });
    expect(model.circles[1].matching.map((m) => [m.key, m.mode, m.chosen])).toEqual([['fiets', 'notify', false], ['schaken', 'quiet', false]]);
  });

  it('a driver the circle does not see is listed all the same, and showing one adds no row here', () => {
    const shown = { ...general, disclosure: setDisclosure(general.disclosure, C, 'schaken', { enabled: true }) };
    const model = buildMijViewModel({ personas: [shown], circles: [{ id: C }] });
    expect(model.circles[0].matching.map((m) => m.key)).toEqual(['fiets', 'schaken']);
  });

  it('a person with no drivers has no matching rows', () => {
    const model = buildMijViewModel({ personas: [{ id: 'default', properties: {}, disclosure: createDisclosurePolicy() }], circles: [{ id: C }] });
    expect(model.circles[0].matching).toEqual([]);
  });

  it('a text-less driver is named by its labels', () => {
    const p = { id: 'default', properties: { interests: driver('interest', '', ['tuin', 'koken']) }, disclosure: createDisclosurePolicy() };
    expect(buildMijViewModel({ personas: [p], circles: [{ id: C }] }).circles[0].matching[0]).toMatchObject({ text: 'tuin, koken', mode: 'quiet' });
  });
});
