/**
 * The phone's theme context (src/screens/v2/themeContext.js, theme.js) resolves the look through the SHARED looks
 * module, imported from '@onderling-app/basis'. src/screens has no tests of its own, so this pins that every name it
 * imports is exported and does what the context counts on.
 */
import { describe, it, expect } from 'vitest';
import {
  lookNow, lookSettingsFrom, lookChoiceModel, LOOK_PARAM_KEY, LOOK_EVENING_PARAM_KEY, personColour, LOOKS,
  resolveThemeName, APPEARANCE_OP, THEME_PARAM_KEY,
} from '@onderling-app/basis';

describe('the looks, as the phone imports them', () => {
  it('every name the theme context imports is there', () => {
    for (const f of [lookNow, lookSettingsFrom, lookChoiceModel, personColour]) expect(typeof f).toBe('function');
    expect(LOOK_PARAM_KEY).toBe('display.look');
    expect(LOOK_EVENING_PARAM_KEY).toBe('display.lookEvening');
    expect(APPEARANCE_OP).toBe('setAppearance');
    expect(THEME_PARAM_KEY).toBe('display.theme');
  });

  it('the theme the phone builds: light or dark from the preference, the look and the accent from lookNow', () => {
    const reg = { 'display.look': 'warm', 'display.lookEvening': false };
    const dark = resolveThemeName('dark', 'light') === 'dark';
    const now = lookNow({ settings: lookSettingsFrom((k) => reg[k]), dark, seed: 'pk-me', hour: 12 });
    expect(now.look).toBe('warm');
    expect(now.color.paper).toBe(LOOKS.warm.dark.paper);
    expect(now.color.accentInk).toBe(personColour('pk-me').avatar);
  });
});
