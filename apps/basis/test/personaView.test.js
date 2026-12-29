/**
 * The "Mij → persona's" surface: the shared read-model (buildMijViewModel) and the web renderer (renderMij); the
 * phone paints the same model (CircleMijScreen).
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { buildMijViewModel, PROPERTY_LADDERS } from '../src/v2/personaView.js';
import { renderMij } from '../web/v2/circleMij.js';
import { attributeKeys } from '@onderling/attribute-charter';

// Minimal t(): return the key with any {{placeholder}} substituted (mirrors the
// app's i18n enough for structural assertions; exact copy isn't under test).
const t = (k, v) => {
  let s = k;
  if (v && typeof v === 'object') {
    for (const [kk, vv] of Object.entries(v)) {
      if (kk === 'defaultValue') continue;
      s = s.replace(new RegExp(`{{${kk}}}`, 'g'), String(vv));
    }
  }
  return s;
};

const view = {
  ok: true,
  id: 'persona-a',
  properties: { place: 'Amsterdam', ageBand: '35-54' },
  disclosure: { perContext: { 'circle-1': { place: { enabled: true, rung: null } } } },
};
const circles = [{ id: 'circle-1', name: 'Circle' }, { id: 'circle-2', name: 'Werk' }];

const mijPersonas = [
  {
    id: 'default', name: 'default',
    properties: {
      place:   { mode: 'own', value: 'Amsterdam' },
      ageBand: { mode: 'own', value: '35-54' },
      zeilen:  { mode: 'own', value: { kind: 'hobby', text: 'leren zeilen', tags: ['zeilen', 'water'] } },
    },
    disclosure: { perContext: { 'circle-1': { place: { enabled: true, rung: 'municipality' }, ageBand: { enabled: false } } } },
  },
  {
    id: 'werk', name: 'Werk',
    properties: {
      place:   { mode: 'own', value: 'Utrecht' },   // override
      ageBand: { mode: 'inherit' },                  // declared inherit
      // role/tenure/household/zeilen undeclared → implicit inherit / absent
    },
    disclosure: { perContext: { 'circle-2': { place: { enabled: true, rung: null } } } },
  },
];
const mijCircles = [
  { id: 'circle-1', name: 'Circle', charter: { requests: [{ key: 'place', maxRung: 'municipality', purpose: 'spreiding' }] } },
  { id: 'circle-2', name: 'Werkclub' },
];
const mijReleases = {
  default: { 'circle-1': { place: 'Amsterdam' } },
  werk:    { 'circle-2': { place: 'Utrecht' } },
};

describe('buildMijViewModel', () => {
  it('builds the general (truth-layer) section with ladder hints + skills chips', () => {
    const m = buildMijViewModel({ personas: mijPersonas, circles: mijCircles, releases: mijReleases });
    expect(m.ok).toBe(true);
    expect(m.defaultId).toBe('default');
    const place = m.general.properties.find((p) => p.key === 'place');
    expect(place.value).toBe('Amsterdam');
    expect(place.ladder).toEqual(PROPERTY_LADDERS.place);
    // every charter attribute gets a row + the folded-in availability row, each with a ladder; the place (location) is
    // set on top of the editor ("Your place") and rides beside the rows
    expect(m.general.properties.map((p) => p.key).sort()).toEqual([...attributeKeys(), 'availability'].sort());
    expect(m.general.place).toMatchObject({ key: 'location', ladder: expect.any(Array) });
    for (const p of m.general.properties) expect(Array.isArray(p.ladder)).toBe(true);
    // the driver shows as a chip entry, not as a coarse property
    expect(m.general.drivers).toHaveLength(1);
    expect(m.general.drivers[0]).toMatchObject({ key: 'zeilen', kind: 'hobby', text: 'leren zeilen', tags: ['zeilen', 'water'] });
    expect(m.general.properties.find((p) => p.key === 'zeilen')).toBeUndefined();
  });

  it('marks per persona per key: own / inherit (declared + implicit) / absent', () => {
    const m = buildMijViewModel({ personas: mijPersonas, circles: [], releases: {} });
    const werk = m.personas.find((p) => p.id === 'werk');
    expect(werk.isDefault).toBe(false);
    const entry = (k) => werk.entries.find((e) => e.key === k);
    expect(entry('place')).toMatchObject({ state: 'own', value: 'Utrecht' });          // override
    expect(entry('ageBand')).toMatchObject({ state: 'inherit', value: '35-54' });      // declared inherit
    expect(entry('zeilen')).toMatchObject({ state: 'inherit', value: 'leren zeilen' }); // implicit inherit (undeclared)
    expect(entry('role').state).toBe('absent');                                        // nothing anywhere → ∅
    // the root card is marked and holds its own values
    const root = m.personas.find((p) => p.id === 'default');
    expect(root.isDefault).toBe(true);
    expect(root.entries.find((e) => e.key === 'place')).toMatchObject({ state: 'own', value: 'Amsterdam' });
    expect(root.entries.find((e) => e.key === 'role').state).toBe('absent');
  });

  it('builds the per-circle table: persona × key × rung × released value + charter + addable', () => {
    const m = buildMijViewModel({ personas: mijPersonas, circles: mijCircles, releases: mijReleases });
    const c1 = m.circles.find((c) => c.circleId === 'circle-1');
    // only ENABLED entries become rows (ageBand enabled:false stays out)
    expect(c1.rows).toEqual([
      { personaId: 'default', personaName: null, personaNameKey: 'circle.persona_default_name', key: 'place', rung: 'municipality', released: 'Amsterdam', l10n: null },
    ]);
    expect(c1.charter).toEqual({ requests: [{ key: 'place', maxRung: 'municipality', purpose: 'spreiding' }] });
    // addable = the general persona's valued keys not yet shared here
    expect(c1.addable.sort()).toEqual(['ageBand', 'zeilen']);
    const c2 = m.circles.find((c) => c.circleId === 'circle-2');
    expect(c2.rows).toEqual([
      { personaId: 'werk', personaName: 'Werk', personaNameKey: null, key: 'place', rung: null, released: 'Utrecht', l10n: null },
    ]);
    expect(c2.charter).toBe(null);   // no charter → clean empty state
  });

  it('reports not-ok without a default persona', () => {
    const m = buildMijViewModel({ personas: [], circles: mijCircles });
    expect(m.ok).toBe(false);
  });

  it('renders availability as a unified coarse-enum property row (Q5)', () => {
    // an availability value on the default profile surfaces as a general property row
    const personas = [{
      id: 'default', name: 'default',
      properties: { availability: { mode: 'own', value: 'away' } },
      disclosure: { perContext: {} },
    }];
    const m = buildMijViewModel({ personas, circles: mijCircles, releases: {} });
    const avail = m.general.properties.find((p) => p.key === 'availability');
    expect(avail).toMatchObject({
      key: 'availability', value: 'away', free: false, set: true, l10n: 'circle.mij.availability',
    });
    expect(avail.buckets).toEqual(['open', 'limited', 'away']);
    // it is shareable per circle like any valued property (disclosure-controlled)
    const c1 = m.circles.find((c) => c.circleId === 'circle-1');
    expect(c1.addable).toContain('availability');
  });

  it('availability is absent (unset) when the profile has no value', () => {
    const m = buildMijViewModel({ personas: mijPersonas, circles: mijCircles, releases: mijReleases });
    const avail = m.general.properties.find((p) => p.key === 'availability');
    expect(avail).toMatchObject({ key: 'availability', value: null, set: false });
    // an unset property is not offered for sharing
    const c1 = m.circles.find((c) => c.circleId === 'circle-1');
    expect(c1.addable).not.toContain('availability');
  });

  it('availability polish 1 — exposes the detail rung + an optional free-text "when"', () => {
    const bare = buildMijViewModel({
      personas: [{ id: 'default', name: 'default', properties: { availability: { mode: 'own', value: 'limited' } }, disclosure: { perContext: {} } }],
      circles: [], releases: {},
    });
    const a = bare.general.properties.find((p) => p.key === 'availability');
    // display ladder now ends state → detail → ∅ (the descriptor's finest rung is surfaced)
    expect(a.ladder).toEqual(['state', 'detail', 'none']);
    expect(a).toMatchObject({ whenField: true, when: null });   // no when yet

    // a structured { state, when } value: state still drives the row value; the when is exposed
    const rich = buildMijViewModel({
      personas: [{ id: 'default', name: 'default', properties: { availability: { mode: 'own', value: { state: 'limited', when: 'weekends' } } }, disclosure: { perContext: {} } }],
      circles: [], releases: {},
    });
    const r = rich.general.properties.find((p) => p.key === 'availability');
    expect(r).toMatchObject({ key: 'availability', value: 'limited', set: true, whenField: true, when: 'weekends' });
  });

  it('availability polish 2 — carries the value-l10n hint onto persona cards + released rows', () => {
    const personas = [{
      id: 'default', name: 'default',
      properties: { availability: { mode: 'own', value: 'away' } },
      disclosure: { perContext: { 'circle-1': { availability: { enabled: true, rung: 'state' } } } },
    }];
    const releases = { default: { 'circle-1': { availability: 'away' } } };
    const m = buildMijViewModel({ personas, circles: mijCircles, releases });
    // section 2: the persona card entry for availability carries the l10n prefix so the shell
    // localises the raw token; the value stays the token (localisation happens in the shell).
    const card = m.personas.find((p) => p.id === 'default');
    const entry = card.entries.find((e) => e.key === 'availability');
    expect(entry).toMatchObject({ key: 'availability', value: 'away', l10n: 'circle.mij.availability' });
    // a non-l10n key (place) carries a null hint → rendered raw
    expect(card.entries.find((e) => e.key === 'place').l10n).toBe(null);
    // section 3: the per-circle released row also carries the hint
    const row = m.circles.find((c) => c.circleId === 'circle-1').rows.find((rr) => rr.key === 'availability');
    expect(row).toMatchObject({ key: 'availability', released: 'away', l10n: 'circle.mij.availability' });
  });

  it('interests fold-in — an interest-kind driver shows as a general chip (audit §4/Q6)', () => {
    const personas = [{
      id: 'default', name: 'default',
      properties: { interests: { mode: 'own', value: { kind: 'interest', text: '', tags: ['zeilen', 'houtbewerking'] } } },
      disclosure: { perContext: {} },
    }];
    const m = buildMijViewModel({ personas, circles: mijCircles, releases: {} });
    // interests are FREE drivers → a chip, not a coarse property row
    expect(m.general.properties.find((p) => p.key === 'interests')).toBeUndefined();
    const chip = m.general.drivers.find((d) => d.key === 'interests');
    expect(chip).toMatchObject({ key: 'interests', kind: 'interest', text: '', tags: ['zeilen', 'houtbewerking'] });
    expect(chip.categoryId).toBeUndefined();   // no taxonomy / coarse rung for interests
    // shareable per circle like any driver (disclosure-controlled)
    expect(m.circles.find((c) => c.circleId === 'circle-1').addable).toContain('interests');
  });

  it('renders location as a folded-in coarse place property row (audit §4)', () => {
    // a location value on the default profile surfaces as the general place (beside the rows, painted on top): an
    // OPEN coarse label (free-text like place) with the design's canonical ladder.
    const personas = [{
      id: 'default', name: 'default',
      properties: { location: { mode: 'own', value: 'Amsterdam' } },
      disclosure: { perContext: {} },
    }];
    const m = buildMijViewModel({ personas, circles: mijCircles, releases: {} });
    const loc = m.general.place;
    expect(loc).toMatchObject({ key: 'location', value: 'Amsterdam', free: true, set: true, buckets: null });
    // finest→coarsest display ladder ending in ∅ (coords → district → … → in-area → none)
    expect(loc.ladder).toEqual(['coords', 'district', 'municipality', 'region', 'in-area', 'none']);
    // it is shareable per circle like any valued property (disclosure-controlled)
    const c1 = m.circles.find((c) => c.circleId === 'circle-1');
    expect(c1.addable).toContain('location');
  });

  it('accepts a structured location value and shows its coarse label', () => {
    const personas = [{
      id: 'default', name: 'default',
      properties: { location: { mode: 'own', value: { label: 'Amsterdam', coords: { lat: 52.3, long: 4.9 } } } },
      disclosure: { perContext: {} },
    }];
    const m = buildMijViewModel({ personas, circles: [], releases: {} });
    const loc = m.general.place;
    expect(loc).toMatchObject({ key: 'location', value: 'Amsterdam', set: true });   // label, not raw coords
  });

  it('location is absent (unset) when the profile has no value', () => {
    const m = buildMijViewModel({ personas: mijPersonas, circles: mijCircles, releases: mijReleases });
    const loc = m.general.place;
    expect(loc).toMatchObject({ key: 'location', value: null, set: false });
    const c1 = m.circles.find((c) => c.circleId === 'circle-1');
    expect(c1.addable).not.toContain('location');
  });
});

describe('renderMij', () => {
  const build = () => buildMijViewModel({ personas: mijPersonas, circles: mijCircles, releases: mijReleases });
  // Param-echoing t(): "<key> <param values>" — lets assertions see interpolated
  // content (ladder rungs, charter rungs) without pinning real copy.
  const t = (k, v) => {
    if (!v || typeof v !== 'object') return k;
    const vals = Object.entries(v).filter(([kk]) => kk !== 'defaultValue').map(([, vv]) => String(vv)).join(' ');
    return vals ? `${k} ${vals}` : k;
  };

  it('renders the five parts as labelled cards', () => {
    const el = renderMij(document.createElement('div'), { model: build(), t, onSetProperty: () => {} });
    const eyebrows = [...el.querySelectorAll('.cc-mij__section > .cc-label')].map((e) => e.textContent);
    expect(eyebrows).toEqual(['circle.mij.general_eyebrow', 'circle.mij.interests_label', 'circle.mij.offers_eyebrow', 'circle.mij.personas_eyebrow', 'circle.mij.circles_eyebrow']);
    expect(el.querySelectorAll('.cc-mij__section')).toHaveLength(5);
    // section 1: under its section label (no tagline), a fact's row (no ladder); its own page says how coarse in words
    expect(el.querySelector('.cc-mij__tagline, .cc-mij__eyebrow')).toBeNull();
    const placeRow = el.querySelector('.cc-mij__row[data-key="place"]');
    expect(placeRow.querySelector('.cc-mij__value-btn').textContent).toBe('Amsterdam');
    expect(placeRow.querySelector('.cc-mij__ladder')).toBeNull();
    placeRow.querySelector('.cc-mij__value-btn').click();
    const coarse = placeRow.querySelector('.cc-mij__coarseness');
    expect(coarse.textContent).toContain('circle.mij.coarseness');
    expect(coarse.textContent).toContain('circle.mij.rung.municipality');
    expect(coarse.textContent).not.toMatch(/→|∅|ladder/);
    // the drivers in their two cards; the fixture's hobby shows under Goals (never hidden while it still matches)
    expect([...el.querySelectorAll('.cc-mij__row--drivers')].map((r) => r.dataset.section)).toEqual(['interests', 'offerings', 'goals']);
    const chip = el.querySelector('.cc-mij__row--goals .cc-mij__chip');
    expect(chip.querySelector('.cc-mij__chip-text').textContent).toBe('leren zeilen');
    expect([...chip.querySelectorAll('.cc-mij__chip-tag')].map((x) => x.textContent)).toEqual(['zeilen', 'water']);
    // section 2: the general persona's card carries no "truth layer" tag; the werk card shows its own + follows-general
    const root = el.querySelector('.cc-mij__card--root');
    expect(root.dataset.personaId).toBe('default');
    expect(root.querySelector('.cc-mij__card-tag')).toBeNull();
    const werk = el.querySelector('.cc-mij__card[data-persona-id="werk"]');
    expect(werk.querySelector('.cc-mij__entry[data-key="place"] .cc-mij__own-mark').textContent).toBe('circle.mij.own_mark');
    expect(werk.querySelector('.cc-mij__entry[data-key="place"] .cc-mij__own-value').textContent).toBe('Utrecht');
    expect(werk.querySelector('.cc-mij__entry[data-key="ageBand"] .cc-mij__inherit')).toBeTruthy();
    expect(werk.querySelector('.cc-mij__entry[data-key="role"] .cc-mij__absent')).toBeTruthy();
    // section 3: the released value + the charter cell
    const row = el.querySelector('.cc-mij__table tr[data-circle-id="circle-1"][data-key="place"]');
    expect(row.querySelector('.cc-mij__cell-released').textContent).toBe('Amsterdam');
    expect(row.querySelector('.cc-mij__cell-charter').textContent).toContain('circle.mij.rung.municipality');
  });

  it('adds an offering and a goal through their forms, an interest as a tag; a chip\'s × removes it', () => {
    const onSaveDriver = vi.fn(); const onRemoveDriver = vi.fn();
    const el = renderMij(document.createElement('div'), { model: build(), t, onSaveDriver, onRemoveDriver });
    for (const [section, phrase] of [['offerings', 'banden plakken'], ['goals', 'leren zeilen']]) {
      el.querySelector(`.cc-mij__add--${section}`).click();
      const form = el.querySelector(`.cc-mij__form--${section}`);
      const [text, tags] = form.querySelectorAll('.cc-mij__input');
      text.value = phrase;
      tags.value = 'fiets, repareren';
      form.querySelector('.cc-btn--primary').click();
      // what was typed goes as typed; the labels left on ride along (profileLabels.dom.test.js covers those)
      expect(onSaveDriver).toHaveBeenLastCalledWith(section, expect.objectContaining({ text: phrase, tags: 'fiets, repareren' }));
    }
    const interest = el.querySelector('.cc-mij__form--interests');
    interest.querySelector('.cc-mij__input').value = 'Tuinieren';
    interest.querySelector('.cc-btn--primary').click();
    expect(onSaveDriver).toHaveBeenLastCalledWith('interests', { tags: ['tuinieren'] });
    el.querySelector('.cc-mij__row--goals .cc-mij__chip-remove').click();
    expect(onRemoveDriver).toHaveBeenCalledWith('zeilen');
  });

  it('edits a general property and toggles disclosure from the circle table', () => {
    const onSetProperty = vi.fn();
    const onToggleDisclosure = vi.fn();
    const el = renderMij(document.createElement('div'), { model: build(), t, onSetProperty, onToggleDisclosure });
    // bucket edit: open the ageBand editor, pick another bucket
    const ageRow = el.querySelector('.cc-mij__row[data-key="ageBand"]');
    ageRow.querySelector('.cc-mij__value-btn').click();
    const other = [...ageRow.querySelectorAll('.cc-mij__editor .cc-btn')].find((b) => b.textContent === '18-34');
    other.click();
    expect(onSetProperty).toHaveBeenCalledWith('ageBand', '18-34');
    // withdraw a share (×) → disable for THAT persona
    el.querySelector('.cc-mij__table tr[data-circle-id="circle-2"] .cc-mij__row-remove').click();
    expect(onToggleDisclosure).toHaveBeenCalledWith('circle-2', 'place', false, 'werk');
    // dashed opt-up affordance → enable for the default persona
    const c1Add = [...el.querySelectorAll('tr[data-circle-id="circle-1"] .cc-mij__add-share')][0];
    c1Add.click();
    const keyBtn = [...el.querySelectorAll('tr[data-circle-id="circle-1"] .cc-mij__form .cc-btn')]
      .find((b) => b.textContent === 'circle.aboutme.key.ageBand');
    keyBtn.click();
    expect(onToggleDisclosure).toHaveBeenCalledWith('circle-1', 'ageBand', true, 'default');
  });

  it('creates a persona through the dashed card, and disables it without the callback', () => {
    const onCreatePersona = vi.fn();
    const el = renderMij(document.createElement('div'), { model: build(), t, onCreatePersona });
    el.querySelector('.cc-mij__add-card').click();
    const form = el.querySelector('.cc-mij__grid .cc-mij__form');
    form.querySelector('.cc-mij__input').value = 'spel';
    form.querySelector('.cc-btn--primary').click();
    expect(onCreatePersona).toHaveBeenCalledWith('spel', { takeOfferings: false });   // the offerings question, unticked by default
    const el2 = renderMij(document.createElement('div'), { model: build(), t });
    expect(el2.querySelector('.cc-mij__add-card').disabled).toBe(true);
  });

  it('renders clean empty states (not-ok model, no circles)', () => {
    const bad = renderMij(document.createElement('div'), { model: buildMijViewModel({ personas: [] }), t });
    expect(bad.querySelector('.cc-mij__empty-note').textContent).toBe('circle.mij.unavailable');
    // no model yet (the first load still runs) is not a failure: the loading word
    const loading = renderMij(document.createElement('div'), { model: null, t });
    expect(loading.querySelector('.cc-mij__empty-note').textContent).toBe('circle.loading');
    const noCircles = renderMij(document.createElement('div'), {
      model: buildMijViewModel({ personas: mijPersonas, circles: [] }), t,
    });
    expect(noCircles.querySelectorAll('.cc-mij__section')).toHaveLength(5);
    expect(noCircles.querySelector('.cc-mij__empty-note').textContent).toBe('circle.mij.no_circles');
  });
});

describe('buildMijViewModel — taking a disclosure back (2026-09-23)', () => {
  // Found on the live walk: untick the last disclosed property and the circle's row collapsed to "nothing
  // shared" with no button, so the withdrawal could never be pushed and every co-member kept the old value.
  // The rule is the model's, not the shell's: a circle offers "stop sharing" when the release is EMPTY and the
  // LANE still holds something for me there (`said.personaProperties` on my own roster row — the truth, not a
  // device-local memo: a second device that never shared must still be able to stop it).
  const persona = (enabled) => ({
    id: 'default', name: 'me',
    properties: { place: { mode: 'own', value: 'Groningen' } },
    disclosure: { perContext: { k1: { place: { enabled } } } },
  });
  const model = ({ released, onLane }) => buildMijViewModel({
    personas: [persona(Object.keys(released ?? {}).length > 0)], defaultId: 'default',
    circles: [{ id: 'k1', name: 'Kring', ...(onLane !== undefined ? { sharedOnLane: onLane } : {}) }],
    releases: released === undefined ? {} : { default: { k1: released } },
  }).circles.find((c) => c.circleId === 'k1');

  it('offers it when nothing is released here but the lane still holds something', () => {
    const c = model({ released: {}, onLane: { place: 'Groningen' } });
    expect(c.rows).toEqual([]);                       // nothing disclosed — the row is empty, as before
    expect(c.canWithdraw, 'the circle offers "stop sharing"').toBe(true);
  });
  it('does not offer it when the lane holds nothing either — there is nothing to take back', () => {
    expect(model({ released: {}, onLane: {} }).canWithdraw).toBe(false);
    expect(model({ released: {}, onLane: undefined }).canWithdraw, 'a composition that does not read the lane offers nothing').toBe(false);
  });
  it('does not offer it while something IS still disclosed — that row has its own share action', () => {
    const c = model({ released: { place: 'Groningen' }, onLane: { place: 'Groningen' } });
    expect(c.rows.length).toBeGreaterThan(0);
    expect(c.canWithdraw).toBe(false);
  });
});

describe('a persona that did not take the general offerings', () => {
  it('the general offering shows as not its own (absent), its own offering as own, other kinds still inherit; the marker is no row', async () => {
    const own = (value) => ({ mode: 'own', value });
    const personas = [
      { id: 'default', name: 'Frits', properties: {
        tuin: own({ kind: 'offering', text: 'Tuinieren', tags: ['tuin'] }),
        muziek: own({ kind: 'interest', text: 'Muziek', tags: ['muziek'] }),
      } },
      { id: 'p-werk', name: 'Werk', properties: {
        '_inherit.offering': own(false),
        fiets: own({ kind: 'offering', text: 'Fietsen', tags: ['fiets'] }),
      } },
    ];
    const m = buildMijViewModel({ personas, circles: [] });
    const werk = m.personas.find((c) => c.id === 'p-werk');
    const state = (k) => werk.entries.find((e) => e.key === k)?.state;
    expect(state('tuin')).toBe('absent');
    expect(state('fiets')).toBe('own');
    expect(state('muziek')).toBe('inherit');
    expect(werk.entries.some((e) => e.key.startsWith('_'))).toBe(false);
  });
});

describe('the new-persona form asks about offerings', () => {
  it('unticked by default; ticked, the answer travels with the name; the args say yes only when yes', async () => {
    const { newPersonaArgs } = await import('../src/v2/newPersona.js');
    const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);
    const onCreatePersona = vi.fn();
    const root = renderMij(document.createElement('div'), { model: buildMijViewModel({ personas: [{ id: 'default', properties: {} }], circles: [] }), t, onCreatePersona });
    root.querySelector('.cc-mij__add-card').click();
    const tick = root.querySelector('.cc-mij__new-offerings-tick');
    expect(tick.checked).toBe(false);
    root.querySelector('.cc-mij__form input.cc-mij__input').value = 'Werk';
    tick.checked = true;
    root.querySelector('.cc-mij__form .cc-btn--primary').click();
    expect(onCreatePersona).toHaveBeenCalledWith('Werk', { takeOfferings: true });
    expect(newPersonaArgs('Werk')).toEqual({ name: 'Werk' });
    expect(JSON.parse(newPersonaArgs('Werk', { takeOfferings: true }).properties)['_inherit.offering']).toEqual({ mode: 'own', value: true });
  });
});

describe('the persona cards show only what a person said, under a name a person gave', () => {
  const own = (value) => ({ mode: 'own', value });
  // a general persona as a fresh install holds it: the registry's own bookkeeping sits in the same properties map
  const freshDefault = () => ({
    id: 'default', name: 'default',
    properties: {
      deviceDelegations: own({ 'dev-1': { pubKey: 'k', revoked: false } }),
      circleMemberships: own({ 'c-1': { joinedAt: 1 } }),
      circleMembershipsLeft: own({}),
      ownedNodes: own([]),
      profilePicture: own({ ref: 'x' }),
      circleMembersMayWrite: own(true),
    },
    disclosure: { perContext: {} },
  });

  it('a card lists the person-facing facts only: the charter facts, never the registry\'s own fields', () => {
    const m = buildMijViewModel({ personas: [freshDefault()], circles: [] });
    expect(m.personas[0].entries.map((e) => e.key)).toEqual(attributeKeys());
  });

  it('a fact the person set (availability, place, an offering) is a row; a field nobody can say is not', () => {
    const p = freshDefault();
    p.properties.availability = own('open');
    p.properties.location = own('Utrecht');
    p.properties.tuin = own({ kind: 'offering', text: 'Tuinieren', tags: ['tuin'] });
    p.properties.someInternalMap = own({ a: 1 });
    const m = buildMijViewModel({ personas: [p], circles: [] });
    expect(m.personas[0].entries.map((e) => e.key)).toEqual([...attributeKeys(), 'availability', 'location', 'tuin']);
  });

  it('the general persona without a name of its own is titled by the shared word, never by its id', () => {
    const m = buildMijViewModel({ personas: [freshDefault()], circles: [] });
    expect(m.personas[0]).toMatchObject({ name: null, nameKey: 'circle.persona_default_name' });
  });

  it('the general persona is titled by the person\'s name once they gave one; a named persona by its name', () => {
    const p = freshDefault();
    p.properties.name = own('Frits');
    const m = buildMijViewModel({ personas: [p, { id: 'p-werk', name: 'Werk', properties: {} }], circles: [] });
    expect(m.personas.map((c) => [c.name, c.nameKey])).toEqual([['Frits', null], ['Werk', null]]);
    expect(m.personas[0].entries.some((e) => e.key === 'name')).toBe(false);
  });

  it('a circle\'s row names the general persona the same way', () => {
    const p = freshDefault();
    p.properties.place = own('Amsterdam');
    p.disclosure = { perContext: { k1: { place: { enabled: true, rung: null } } } };
    const m = buildMijViewModel({ personas: [p], circles: [{ id: 'k1', name: 'Kring' }] });
    expect(m.circles[0].rows[0]).toMatchObject({ personaName: null, personaNameKey: 'circle.persona_default_name' });
  });

  it('the web shell paints it: the shared word as the title, no registry field and no second place on the page', () => {
    const p = freshDefault();
    p.properties.location = own('Utrecht');
    const root = renderMij(document.createElement('div'), { model: buildMijViewModel({ personas: [p], circles: [] }), t });
    expect(root.querySelector('[data-persona-id="default"] .cc-mij__card-name').textContent).toBe('circle.persona_default_name');
    expect(root.textContent).not.toMatch(/deviceDelegations|circleMemberships/);
    expect(root.querySelector('.cc-mij__row[data-key="location"]'), 'the place is set on top, not a second row').toBeNull();
  });

  it('the place set on top ("Your place") is not a second row under "About you"; it can still be shared per circle', () => {
    const p = freshDefault();
    p.properties.location = own('Utrecht');
    const m = buildMijViewModel({ personas: [p], circles: [{ id: 'k1', name: 'Kring' }] });
    expect(m.general.properties.map((g) => g.key)).not.toContain('location');
    expect(m.circles[0].addable).toContain('location');
  });
});
