// Personal-drivers matcher (#4) — on-device, explainable-only. Deterministic tag overlap + an
// optional injected LLM judge. Every surfaced match carries a plain-language reason; a raw score
// never gates (the explainability invariant that replaced TF-IDF).
import { describe, it, expect, vi } from 'vitest';
import {
  deriveSignature, sharedTags, jaccard, matchDrivers, matchDriversSemantic, createDriver, fits,
} from '../index.js';

const DRIVERS = {
  goals:   createDriver({ kind: 'goal',   text: 'learn to sail', tags: ['sailing', 'learning'] }),
  hobby:   createDriver({ kind: 'hobby',  text: 'board games',   tags: ['boardgames', 'social'] }),
};

describe('driver matcher (#4)', () => {
  it('deriveSignature normalises tags into the driver tag space', () => {
    expect(deriveSignature({ text: '  Sail trip ', tags: ['Sailing', 'sailing', 'Open Water'] }))
      .toEqual({ text: 'Sail trip', tags: ['sailing', 'open-water'] });
  });

  it('sharedTags + jaccard', () => {
    expect(sharedTags(['sailing', 'learning'], ['sailing', 'x'])).toEqual(['sailing']);
    expect(jaccard(['a', 'b'], ['a', 'b'])).toBe(1);
    expect(jaccard(['a', 'b'], ['b', 'c'])).toBeCloseTo(1 / 3);
    expect(jaccard([], [])).toBe(0);
  });

  it('fits: a match only when tags overlap, carrying the shared-tags reason', () => {
    const sig = deriveSignature({ tags: ['sailing', 'weekend'] });
    const m = fits(sig, DRIVERS.goals);
    expect(m.sharedTags).toEqual(['sailing']);
    expect(m.reason).toEqual({ kind: 'tags', tags: ['sailing'] });
    expect(m.kind).toBe('goal');
    expect(fits(sig, DRIVERS.hobby)).toBe(null);   // no overlap → no match
  });

  it('matchDrivers: only explainable (tag-overlapping) drivers, ranked by score', () => {
    const item = { tags: ['sailing', 'learning', 'boardgames'] };
    const matches = matchDrivers({ drivers: DRIVERS, signature: item });
    // both overlap; goals shares 2/... higher jaccard than hobby (shares 1)
    expect(matches.map((m) => m.key)).toEqual(['goals', 'hobby']);
    expect(matches[0].sharedTags).toEqual(['sailing', 'learning']);
    expect(matches.every((m) => m.reason.kind === 'tags')).toBe(true);
  });

  it('matchDrivers: no overlap ⇒ no matches (never an unexplainable one)', () => {
    expect(matchDrivers({ drivers: DRIVERS, signature: { tags: ['cooking'] } })).toEqual([]);
  });

  it('matchDrivers: accepts an array of driver values (keys null)', () => {
    const matches = matchDrivers({ drivers: [DRIVERS.goals], signature: { tags: ['sailing'] } });
    expect(matches).toHaveLength(1);
    expect(matches[0].key).toBe(null);
  });

  it('matchDriversSemantic: without a judge == deterministic', async () => {
    const item = { tags: ['sailing'] };
    expect(await matchDriversSemantic({ drivers: DRIVERS, signature: item }))
      .toEqual(matchDrivers({ drivers: DRIVERS, signature: item }));
  });

  it('matchDriversSemantic: judge adds synonym matches (no shared tags) with ITS reason', async () => {
    // Item about "boating" — synonym of sailing, but NO tag overlap with any driver.
    const item = { text: 'weekend boating meetup', tags: ['boating', 'weekend'] };
    const judge = vi.fn(async ({ driver }) =>
      driver.kind === 'goal'
        ? { match: true, reason: 'boating is sailing by another name' }
        : { match: false });

    const matches = await matchDriversSemantic({ drivers: DRIVERS, signature: item, judge, modelConsent: true });
    expect(matches).toHaveLength(1);
    expect(matches[0].key).toBe('goals');
    expect(matches[0].reason).toEqual({ kind: 'llm', text: 'boating is sailing by another name' });
    // judge was asked about the non-tag-overlapping drivers only
    expect(judge).toHaveBeenCalledTimes(2);
  });

  it('matchDriversSemantic: tag matches are NOT re-judged (cheaper + stronger) and rank first', async () => {
    const item = { text: 'learn to sail', tags: ['sailing'] };   // tag-overlaps `goals`
    const judge = vi.fn(async () => ({ match: true, reason: 'x' }));
    const matches = await matchDriversSemantic({ drivers: DRIVERS, signature: item, judge, modelConsent: true });
    // goals matched on tags (not judged); hobby had no overlap → judged, judge said match.
    expect(matches[0].key).toBe('goals');
    expect(matches[0].reason.kind).toBe('tags');
    expect(judge).toHaveBeenCalledTimes(1);          // only the non-overlapping `hobby`
    expect(judge).toHaveBeenCalledWith(expect.objectContaining({ driver: DRIVERS.hobby }));
  });

  it('matchDriversSemantic: a judge that throws never removes the deterministic layer', async () => {
    const item = { tags: ['sailing', 'boating'] };
    const judge = vi.fn(async () => { throw new Error('model offline'); });
    const matches = await matchDriversSemantic({ drivers: DRIVERS, signature: item, judge, modelConsent: true });
    expect(matches.map((m) => m.key)).toEqual(['goals']);   // tag layer stands
    expect(matches[0].reason.kind).toBe('tags');
  });
});

describe('driver matcher (#5) — profile + item bridge', () => {
  it('driversFromProperties keeps only driver values (drops coarse-enum etc.)', async () => {
    const { driversFromProperties, createDriver } = await import('../index.js');
    const props = {
      place: 'Groningen',                                     // coarse-enum string — not a driver
      ageBand: '35-54',
      goals: createDriver({ text: 'learn to sail', tags: ['sailing'] }),
    };
    expect(Object.keys(driversFromProperties(props))).toEqual(['goals']);
  });

  it('itemSignature prefers an explicit driverSignature, else falls back to text/tags', async () => {
    const { itemSignature } = await import('../index.js');
    expect(itemSignature({ driverSignature: { tags: ['Sailing'] }, text: 'ignored' })).toEqual({ text: '', tags: ['sailing'] });
    expect(itemSignature({ title: 'Weekend sail', tags: ['Sailing'] })).toEqual({ text: 'Weekend sail', tags: ['sailing'] });
  });

  it('itemSignature also reads a post\'s skillTags / requiredSkills (existing author tags)', async () => {
    const { itemSignature } = await import('../index.js');
    expect(itemSignature({ text: 'anyone?', skillTags: ['Sailing'], requiredSkills: ['Rigging'] }))
      .toEqual({ text: 'anyone?', tags: ['sailing', 'rigging'] });
    // explicit driverSignature still wins over skillTags
    expect(itemSignature({ driverSignature: { tags: ['boating'] }, skillTags: ['sailing'] }))
      .toEqual({ text: '', tags: ['boating'] });
  });

  it('matchProfileDrivers: matches an item against the profile\'s stored drivers', async () => {
    const { matchProfileDrivers, createDriver } = await import('../index.js');
    const properties = {
      place: 'Groningen',
      goals: createDriver({ kind: 'goal', text: 'learn to sail', tags: ['sailing', 'learning'] }),
    };
    const item = { title: 'anyone up for sailing lessons?', driverSignature: { tags: ['sailing'] } };
    const matches = await matchProfileDrivers({ properties, item, side: 'offers' });
    expect(matches).toHaveLength(1);
    expect(matches[0].key).toBe('goals');
    expect(matches[0].reason).toEqual({ kind: 'tags', tags: ['sailing'] });
  });
});

describe('matchable-aware matcher (P4c) — profile↔profile on the matchable surface', () => {
  it('matchableSignature: flattens a releasedForMatching value-set into a normalised signature', async () => {
    const { matchableSignature, createDriver } = await import('../index.js');
    const candidateMatchable = {
      hobby: createDriver({ kind: 'hobby', text: 'bird watching', tags: ['Bird-Watching'] }),
      place: 'Groningen',                                    // a coarse-enum string → matches as a tag
    };
    expect(matchableSignature(candidateMatchable)).toEqual({ text: 'bird watching', tags: ['bird-watching', 'groningen'] });
  });

  it('two profiles both matchable on the same hobby → the matcher finds the match', async () => {
    const { releasedForMatching, matchProfilesMatchable } = await import('../index.js');
    const { own } = await import('../index.js');
    const { createDisclosurePolicy, setDisclosure, createDriver } = await import('../index.js');

    // My profile (the searcher) — my drivers never leave my device.
    const myProperties = { hobby: createDriver({ kind: 'hobby', text: 'birding', tags: ['bird-watching'] }) };

    // The candidate exposes their hobby as matchable-but-NOT-disclosed, on THEIR device.
    const candProfile = (id) => ({ default: { properties: {
      hobby: own(createDriver({ kind: 'hobby', text: 'bird-watching', tags: ['bird-watching'] })),
    } } }[id] ?? null);
    let candPolicy = createDisclosurePolicy();
    candPolicy = setDisclosure(candPolicy, 'circle-42', 'hobby', { matchable: true });
    const candidateMatchable = releasedForMatching(
      { getProfile: candProfile, profileId: 'default', defaultProfileId: 'default' }, null, candPolicy, 'circle-42');

    const matches = await matchProfilesMatchable({ properties: myProperties, candidateMatchable });
    expect(matches).toHaveLength(1);
    expect(matches[0].key).toBe('hobby');
    expect(matches[0].reason).toEqual({ kind: 'tags', tags: ['bird-watching'] });
  });

  it('no shared matchable tag ⇒ no match (never an unexplainable one)', async () => {
    const { matchProfilesMatchable, createDriver } = await import('../index.js');
    const myProperties = { hobby: createDriver({ kind: 'hobby', text: 'cooking', tags: ['cooking'] }) };
    const candidateMatchable = { hobby: createDriver({ kind: 'hobby', text: 'sailing', tags: ['sailing'] }) };
    expect(await matchProfilesMatchable({ properties: myProperties, candidateMatchable })).toEqual([]);
  });

  it('a candidate that exposed NOTHING matchable (empty set) yields no match', async () => {
    const { matchProfilesMatchable, createDriver } = await import('../index.js');
    const myProperties = { hobby: createDriver({ kind: 'hobby', text: 'birding', tags: ['bird-watching'] }) };
    expect(await matchProfilesMatchable({ properties: myProperties, candidateMatchable: {} })).toEqual([]);
  });
});

describe('reading drivers back from a profile — the stored shape is mode-wrapped', () => {
  it('driversFromProperties reads VALUES: a driver set with setOwn is only visible after effectiveProperties', async () => {
    // `setDriver` stores `{ mode: 'own', value: driver }` like any property. Handing that raw map to
    // `driversFromProperties` yields `{}` — the composition an app must use is resolve-then-filter.
    const { driversFromProperties, createDriver, setOwn, effectiveProperties } = await import('../index.js');
    const driver = createDriver({ kind: 'need', text: 'een boormachine lenen', tags: ['tools'] });
    const profile = { agentId: 'p1', properties: setOwn({}, 'tuinhulp', driver) };
    expect(driversFromProperties(profile.properties)).toEqual({});                       // the raw map: nothing
    const resolved = effectiveProperties((id) => (id === 'p1' ? profile : null), 'p1');
    expect(Object.keys(driversFromProperties(resolved))).toEqual(['tuinhulp']);        // resolved: the driver
  });
});

describe('the taxonomy category is one tag on both sides', () => {
  it('a post with a category and no tags matches an offering of that category; another category does not', async () => {
    const { matchProfileDrivers } = await import('../src/driverMatch.js');
    const properties = { fiets: { kind: 'offering', text: 'Fietsen maken', tags: ['fiets'], categoryId: 'vervoer' } };
    expect((await matchProfileDrivers({ properties, item: { text: 'iemand?', categoryId: 'vervoer' }, side: 'seeks' })).length).toBe(1);
    expect((await matchProfileDrivers({ properties, item: { text: 'iemand?', source: { categoryId: 'vervoer' } }, side: 'seeks' })).length).toBe(1);
    expect((await matchProfileDrivers({ properties, item: { text: 'iemand?', categoryId: 'tuin' }, side: 'seeks' })).length).toBe(0);
  });
});

describe('which things meet: the post\'s side and the driver\'s kind', () => {
  const mine = {
    offers:  createDriver({ kind: 'offering',   text: 'I lend my hammer',      tags: ['hamer'] }),
    wants:   createDriver({ kind: 'desire',     text: 'looking for a hammer',  tags: ['hamer'] }),
    goal:    createDriver({ kind: 'goal',       text: 'build a shed',          tags: ['hamer'] }),
    hobby:   createDriver({ kind: 'hobby',      text: 'woodwork',              tags: ['hamer'] }),
    cares:   createDriver({ kind: 'interest',   text: 'tools',                 tags: ['hamer'] }),
    why:     createDriver({ kind: 'motivation', text: 'making things',         tags: ['hamer'] }),
  };
  const keys = (side) => matchDrivers({ drivers: mine, signature: { tags: ['hamer'], side } }).map((m) => m.key).sort();

  it('an ask meets my offering and what I share an interest in; two seekers do not meet', () => {
    expect(keys('seeks')).toEqual(['cares', 'hobby', 'offers', 'why']);
  });
  it('an offer (or something to lend) meets what I look for, never my own offering', () => {
    expect(keys('offers')).toEqual(['cares', 'goal', 'hobby', 'wants', 'why']);
  });
  it('a post that neither asks nor offers meets only what I share an interest in', () => {
    expect(keys('topic')).toEqual(['cares', 'hobby', 'why']);
  });
  it('a signature that states no side meets every kind (a profile\'s matchable surface has none)', () => {
    expect(keys(undefined)).toEqual(['cares', 'goal', 'hobby', 'offers', 'wants', 'why']);
  });
  it('fits() is the one comparison: the same answer for one pair, with its reason', async () => {
    const { fits } = await import('../src/driverMatch.js');
    expect(fits({ tags: ['hamer'], side: 'seeks' }, mine.offers)).toMatchObject({ reason: { kind: 'tags', tags: ['hamer'] } });
    expect(fits({ tags: ['hamer'], side: 'seeks' }, mine.wants)).toBeNull();
    expect(fits({ tags: ['zaag'], side: 'seeks' }, mine.offers)).toBeNull();
  });
  it('a judge is not asked about a pair that may not meet', async () => {
    const judge = vi.fn(async () => ({ match: true, reason: 'both about tools' }));
    const out = await matchDriversSemantic({ drivers: { wants: mine.wants, offers: mine.offers }, signature: { tags: ['boor'], side: 'seeks' }, judge, modelConsent: true });
    expect(out.map((m) => m.key)).toEqual(['offers']);
    expect(judge).toHaveBeenCalledTimes(1);
  });
});

describe('a match on the category alone is weaker', () => {
  it('says the category, not a label, and is marked weak; a shared label is not', async () => {
    const { matchProfileDrivers } = await import('../src/driverMatch.js');
    const properties = { fiets: { kind: 'offering', text: 'Fietsen maken', tags: ['fiets'], categoryId: 'vervoer' } };
    const [onCategory] = await matchProfileDrivers({ properties, item: { text: 'iemand?', categoryId: 'vervoer' }, side: 'seeks' });
    expect(onCategory).toMatchObject({ weak: true, reason: { kind: 'category', categoryId: 'vervoer' } });
    const [onLabel] = await matchProfileDrivers({ properties, item: { text: 'band lek', tags: ['fiets'], categoryId: 'vervoer' }, side: 'seeks' });
    expect(onLabel.reason).toEqual({ kind: 'tags', tags: ['fiets'] });
    expect(onLabel.weak).toBeUndefined();
  });
});

describe('fits compares LABELS: the accepted ones plus the word table\'s labels found in the text', () => {
  const offering = (text, tags = []) => ({ kind: 'offering', text, tags });

  it('an ask in English meets an offering in Dutch that nobody labelled, and says the label', () => {
    const hit = fits(deriveSignature({ text: 'my bike is broken', side: 'seeks' }), offering('Ik repareer fietsen'));
    // in the words of the one who is told: their own `fietsen`, not the table's `bicycle`
    expect(hit?.reason).toEqual({ kind: 'tags', tags: ['fietsen'] });
  });

  it('an accepted label that is a word of the table counts as its one label', () => {
    expect(fits(deriveSignature({ tags: ['fiets'], side: 'seeks' }), offering('', ['bike']))?.sharedTags).toEqual(['bike']);
  });

  it('a hyphenated word is read by its parts when the table does not know it whole', () => {
    expect(fits(deriveSignature({ text: 'fiets kapot', side: 'seeks' }), offering('Fiets-reparatie en onderhoud'))?.sharedTags).toEqual(['fiets']);
  });

  it('the same plain word on both sides is NOT a match: a word the table does not know is no label', () => {
    expect(fits(deriveSignature({ text: 'zonnepanelen schoonmaken', side: 'seeks' }), offering('zonnepanelen schoonmaken'))).toBe(null);
  });

  it('a word accepted as a label on both sides does match, whatever the table knows', () => {
    expect(fits(deriveSignature({ text: '', tags: ['zonnepanelen'], side: 'seeks' }), offering('', ['zonnepanelen']))?.sharedTags).toEqual(['zonnepanelen']);
  });

  it('a label found in the text is no evidence of the category: no weak match from it', () => {
    expect(fits(deriveSignature({ text: 'wie heeft een auto', side: 'seeks' }), offering('Ik repareer fietsen'))).toBe(null);
  });
});

describe('an item that states no kind meets nobody', () => {
  it('a post with no side (not an ask, offer or topic) matches no driver; the same post with a side does', async () => {
    const { matchProfileDrivers } = await import('../src/driverMatch.js');
    const properties = {
      wants: createDriver({ kind: 'desire', text: 'looking for a hammer', tags: ['hamer'] }),
      offers: createDriver({ kind: 'offering', text: 'I lend my hammer', tags: ['hamer'] }),
    };
    expect(await matchProfileDrivers({ properties, item: { text: 'hamer?', tags: ['hamer'] } })).toEqual([]);
    expect((await matchProfileDrivers({ properties, item: { text: 'hamer?', tags: ['hamer'] }, side: 'seeks' })).map((m) => m.key)).toEqual(['offers']);
  });
  it('the judge is not asked about an untyped item either', async () => {
    const { matchProfileDrivers } = await import('../src/driverMatch.js');
    const judge = vi.fn(async () => ({ match: true, reason: 'both about tools' }));
    const properties = { wants: createDriver({ kind: 'desire', text: 'a drill', tags: ['boor'] }) };
    expect(await matchProfileDrivers({ properties, item: { text: 'zaag?' }, judge, modelConsent: true })).toEqual([]);
    expect(judge).not.toHaveBeenCalled();
  });
});

describe('a judge match needs a reason; an unusable answer is dropped and heard', () => {
  const drivers = { hobby: createDriver({ kind: 'hobby', text: 'woodwork', tags: ['hout'] }) };
  const sig = { text: 'a carpentry evening', tags: ['timmeren'], side: 'topic' };
  const run = async (answer) => {
    const heard = [];
    const out = await matchDriversSemantic({ drivers, signature: sig, judge: async () => answer, modelConsent: true, onUnusable: (x) => heard.push(x) });
    return { out, heard };
  };
  it('a loose reason is enough (a related word)', async () => {
    const { out, heard } = await run({ match: true, reason: 'carpentry is like woodwork' });
    expect(out).toEqual([expect.objectContaining({ key: 'hobby', reason: { kind: 'llm', text: 'carpentry is like woodwork' } })]);
    expect(heard).toEqual([]);
  });
  it('a yes with an empty or wordless reason is dropped and heard', async () => {
    for (const answer of [{ match: true }, { match: true, reason: '  ' }, { match: true, reason: '…?!' }, { match: true, reason: 42 }]) {
      const { out, heard } = await run(answer);
      expect(out).toEqual([]);
      expect(heard).toEqual([{ key: 'hobby', kind: 'hobby' }]);
    }
  });
  it('a garbled answer (no yes/no) is dropped and heard; a plain no is neither', async () => {
    for (const answer of [null, 'yes', { match: 'yes', reason: 'tools' }]) {
      const { out, heard } = await run(answer);
      expect(out).toEqual([]);
      expect(heard).toHaveLength(1);
    }
    expect(await run({ match: false })).toEqual({ out: [], heard: [] });
  });
});
