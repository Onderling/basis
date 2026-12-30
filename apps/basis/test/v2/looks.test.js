import { describe, it, expect } from 'vitest';
import { THEME, THEME_DARK } from '../../src/v2/theme.js';
import {
  LOOK_IDS, DEFAULT_LOOK, LOOKS, PERSON_COLOURS, personColour, lookAt, isEvening, palette, normalizeLook, lookChoiceModel,
  lookSettingsFrom, headerColourSeed, lookNow,
} from '../../src/v2/looks.js';

// WCAG 2 relative luminance and contrast ratio
const lum = (hex) => {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('the three looks', () => {
  it('Cool, Neutral and Warm, Neutral the standard', () => {
    expect(LOOK_IDS).toEqual(['cool', 'neutral', 'warm']);
    expect(DEFAULT_LOOK).toBe('neutral');
    expect(normalizeLook('nonsense')).toBe('neutral');
    expect(normalizeLook('warm')).toBe('warm');
  });

  it('every look has the same names as today\'s theme, in light and in dark', () => {
    const names = Object.keys(THEME.color).sort();
    for (const id of LOOK_IDS) {
      expect(Object.keys(LOOKS[id].light).sort(), `${id} light`).toEqual(names);
      expect(Object.keys(LOOKS[id].dark).sort(), `${id} dark`).toEqual(names);
    }
  });

  it('Warm keeps today\'s grounds and greys; Neutral and Cool take the agreed values', () => {
    expect(LOOKS.warm.light.paper).toBe(THEME.color.paper);
    expect(LOOKS.warm.dark.paper).toBe(THEME_DARK.color.paper);
    expect(LOOKS.warm.light.green).toBe(THEME.color.green);    // Warm keeps green, blue and amber
    expect(LOOKS.neutral.light.paper).toBe('#f5f5f5');
    expect(LOOKS.neutral.dark.card).toBe('#1a1a1a');
    expect(LOOKS.cool.light.paper).toBe('#eff3f8');
    expect(LOOKS.cool.dark.inkSoft).toBe('#959eac');
    // in Cool and Neutral the app brings no colour of its own: green, blue and amber are the text colour on paper2
    for (const id of ['cool', 'neutral']) {
      for (const mode of ['light', 'dark']) {
        const c = LOOKS[id][mode];
        for (const k of ['green', 'blue', 'amber']) {
          expect(c[k], `${id} ${mode} ${k}`).toBe(c.ink);
          expect(c[`${k}Bg`], `${id} ${mode} ${k}Bg`).toBe(c.paper2);
        }
      }
    }
  });

  it('the terracotta has left the app: no look names it, not even as the fallback accent', () => {
    for (const id of LOOK_IDS) {
      for (const mode of ['light', 'dark']) {
        expect(LOOKS[id][mode].accentInk, `${id} ${mode}`).toBe(LOOKS[id][mode].ink);
      }
    }
  });
});

describe('the person\'s own colour', () => {
  it('seven colours, two forms each; no grey (Frits 2026-12-27: a grey face read as no colour at all)', () => {
    expect(PERSON_COLOURS.map((c) => c.id)).toEqual(['teal', 'amber', 'coral', 'blue', 'violet', 'green', 'pink']);
    for (const c of PERSON_COLOURS) expect(c.avatar).not.toBe(c.onLight);
  });

  it('one seed always gets the same colour; seeds spread over all seven', () => {
    expect(personColour('abc')).toBe(personColour('abc'));
    const seen = new Set();
    for (let i = 0; i < 200; i += 1) seen.add(personColour(`persona-${i}`).id);
    expect(seen.size).toBe(PERSON_COLOURS.length);
    expect(seen.has('grey')).toBe(false);
    expect(personColour(null)).toBeNull();
    expect(personColour('')).toBeNull();
  });

  it('accentInk takes the light form on a dark ground and the dark form on a light one', () => {
    const c = PERSON_COLOURS[0];
    expect(palette({ look: 'neutral', dark: false, colour: c }).accentInk).toBe(c.onLight);
    expect(palette({ look: 'neutral', dark: true, colour: c }).accentInk).toBe(c.avatar);
    // without a colour (nobody known yet) the accent is the text colour
    expect(palette({ look: 'cool', dark: false }).accentInk).toBe(LOOKS.cool.light.ink);
  });

  it('every colour reads on every ground of every look, and the "+" letters read on it (4.5 or more)', () => {
    const weak = [];
    for (const look of LOOK_IDS) {
      for (const dark of [false, true]) {
        for (const colour of PERSON_COLOURS) {
          const p = palette({ look, dark, colour });
          for (const ground of ['paper', 'card', 'meBg', 'paper2', 'consentBg']) {
            const r = contrast(p.accentInk, p[ground]);
            if (r < 4.5) weak.push(`${look} ${dark ? 'dark' : 'light'} ${colour.id} on ${ground}: ${r.toFixed(2)}`);
          }
          const plus = contrast(p.accentContrast, p.accentInk);
          if (plus < 4.5) weak.push(`${look} ${dark ? 'dark' : 'light'} ${colour.id} "+" letters: ${plus.toFixed(2)}`);
        }
      }
    }
    expect(weak).toEqual([]);
  });

  it('ink and soft ink read on every ground of every look', () => {
    const weak = [];
    for (const look of LOOK_IDS) {
      for (const mode of ['light', 'dark']) {
        const c = LOOKS[look][mode];
        for (const ground of ['paper', 'card', 'meBg', 'paper2']) {
          if (contrast(c.ink, c[ground]) < 4.5) weak.push(`${look} ${mode} ink on ${ground}`);
          if (contrast(c.inkSoft, c[ground]) < 4.5) weak.push(`${look} ${mode} inkSoft on ${ground}`);
        }
        if (contrast(c.danger, c.paper) < 4.5) weak.push(`${look} ${mode} danger on paper`);
      }
    }
    expect(weak).toEqual([]);
  });
});

describe('warmer in the evening', () => {
  it('one step up the scale in the evening, Warm stays; nothing changes by day or with the switch off', () => {
    expect(lookAt('cool', { evening: true, hour: 21 })).toBe('neutral');
    expect(lookAt('neutral', { evening: true, hour: 21 })).toBe('warm');
    expect(lookAt('warm', { evening: true, hour: 21 })).toBe('warm');
    expect(lookAt('neutral', { evening: true, hour: 11 })).toBe('neutral');
    expect(lookAt('neutral', { evening: false, hour: 21 })).toBe('neutral');
  });

  it('the evening runs from the evening hour past midnight to the morning hour', () => {
    expect(isEvening(18, { from: 19, until: 6 })).toBe(false);
    expect(isEvening(19, { from: 19, until: 6 })).toBe(true);
    expect(isEvening(2, { from: 19, until: 6 })).toBe(true);
    expect(isEvening(6, { from: 19, until: 6 })).toBe(false);
  });
});

describe('the choice, as the introduction shows it', () => {
  it('three looks with the chosen one lit, the evening switch, and light or dark', () => {
    const m = lookChoiceModel({ look: 'warm', evening: true, themePref: 'dark' });
    expect(m.looks.map((l) => [l.id, l.lit])).toEqual([['cool', false], ['neutral', false], ['warm', true]]);
    expect(m.looks[0].labelKey).toBe('circle.looks.cool');
    expect(m.evening).toMatchObject({ on: true, labelKey: 'circle.looks.evening', subKey: 'circle.looks.evening_sub' });
    expect(m.modes.map((x) => [x.id, x.lit])).toEqual([['system', false], ['light', false], ['dark', true]]);
    expect(m.modes[0].labelKey).toBe('circle.looks.mode_system');
  });

  it('with nothing chosen: Neutral, the switch on, as the phone is set', () => {
    const m = lookChoiceModel({});
    expect(m.looks.find((l) => l.lit).id).toBe('neutral');
    expect(m.evening.on).toBe(true);
    expect(m.modes.find((x) => x.lit).id).toBe('system');
  });
});

describe('what both shells call', () => {
  it('the settings from the register, the standard for anything missing or odd', () => {
    expect(lookSettingsFrom(() => undefined)).toEqual({ look: 'neutral', evening: true, from: 19, until: 6 });
    const reg = { 'display.look': 'cool', 'display.lookEvening': false, 'display.eveningFrom': 20, 'display.eveningUntil': 99 };
    expect(lookSettingsFrom((k) => reg[k])).toEqual({ look: 'cool', evening: false, from: 20, until: 6 });
  });

  it('the header avatar\'s colour comes from the address of the self it shows; each persona its own', () => {
    const held = [{ id: 'default', webid: 'pk-me' }, { id: 'work', webid: 'pk-work' }];
    expect(headerColourSeed(held, 'work')).toBe('pk-work');
    expect(headerColourSeed(held, 'default')).toBe('pk-me');
    expect(headerColourSeed(held, 'gone')).toBe('pk-me');
    expect(headerColourSeed([], 'default')).toBeNull();
  });

  it('lookNow: the evening step, light or dark, and the accent in the person\'s colour', () => {
    const now = lookNow({ settings: { look: 'cool', evening: true }, dark: true, seed: 'pk-me', hour: 22 });
    expect(now.look).toBe('neutral');
    expect(now.colour).toBe(personColour('pk-me'));
    expect(now.color.paper).toBe(LOOKS.neutral.dark.paper);
    expect(now.color.accentInk).toBe(personColour('pk-me').avatar);
  });

  it('before the header\'s self is known, the colour painted last stands; the self wins once known', () => {
    expect(lookNow({ colourId: 'pink' }).colour.id).toBe('pink');
    expect(lookNow({ colourId: 'nonsense' }).colour).toBeNull();
    expect(lookNow({ seed: 'pk-me', colourId: 'pink' }).colour).toBe(personColour('pk-me'));
  });
});
