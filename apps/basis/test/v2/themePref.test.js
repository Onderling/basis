import { describe, it, expect } from 'vitest';
import {
  THEME_PREFS, DEFAULT_THEME_PREF, THEME_PREF_KEY,
  normalizeThemePref, resolveThemeName, createThemePrefStore,
} from '../../src/v2/themePref.js';

describe('themePref — the shared display-theme contract (web ≡ mobile)', () => {
  it('exposes the vocabulary + default + storage key', () => {
    expect(THEME_PREFS).toEqual(['system', 'light', 'dark']);
    expect(DEFAULT_THEME_PREF).toBe('system');
    expect(THEME_PREF_KEY).toBe('basis.theme');   // same key web persists on localStorage
  });
});

describe('normalizeThemePref', () => {
  it('passes known values, defaults unknown to system', () => {
    expect(normalizeThemePref('light')).toBe('light');
    expect(normalizeThemePref('dark')).toBe('dark');
    expect(normalizeThemePref('system')).toBe('system');
    for (const bad of ['donker', '', null, undefined, 7]) expect(normalizeThemePref(bad)).toBe('system');
  });
});

describe('resolveThemeName (pref + OS scheme → light|dark)', () => {
  it('explicit override wins; systeem follows the OS; unknown OS ⇒ light', () => {
    expect(resolveThemeName('light', 'dark')).toBe('light');
    expect(resolveThemeName('dark', 'light')).toBe('dark');
    expect(resolveThemeName('system', 'dark')).toBe('dark');
    expect(resolveThemeName('system', 'light')).toBe('light');
    expect(resolveThemeName('system', null)).toBe('light');
    expect(resolveThemeName('bogus', 'dark')).toBe('dark');   // unknown ⇒ treated as system
  });
});

describe('createThemePrefStore', () => {
  it('caches the default, then hydrates + persists via the injected io', async () => {
    let backing = null;
    const io = { get: async () => backing, set: async (v) => { backing = v; } };
    const store = createThemePrefStore(io);
    expect(store.get()).toBe('system');
    expect(await store.set('dark')).toBe('dark');
    expect(backing).toBe('dark');
    expect(store.get()).toBe('dark');
    expect(await createThemePrefStore(io).hydrate()).toBe('dark');
  });
});

describe('the pre-boot cache carries the look and the colour', async () => {
  const { parseThemeCache, themeCacheValue, asyncStorageThemePrefIo } = await import('../../src/v2/themePref.js');
  it('the older bare form still reads; the widened form reads all three parts', () => {
    expect(parseThemeCache('dark')).toEqual({ pref: 'dark', look: null, colour: null });
    expect(parseThemeCache(null)).toEqual({ pref: 'system', look: null, colour: null });
    expect(parseThemeCache('|warm|teal')).toEqual({ pref: 'system', look: 'warm', colour: 'teal' });
    expect(parseThemeCache('light|cool|')).toEqual({ pref: 'light', look: 'cool', colour: null });
    expect(parseThemeCache('light|<x>|"y"')).toEqual({ pref: 'light', look: null, colour: null });
  });
  it('the standard everywhere removes the key; Neutral is the standard look', () => {
    expect(themeCacheValue({ pref: 'system' })).toBeNull();
    expect(themeCacheValue({ pref: 'system', look: 'neutral' })).toBeNull();
    expect(themeCacheValue({ pref: 'dark' })).toBe('dark');
    expect(themeCacheValue({ pref: 'system', look: 'warm', colour: 'teal' })).toBe('|warm|teal');
    expect(parseThemeCache(themeCacheValue({ pref: 'light', look: 'cool', colour: 'pink' }))).toEqual({ pref: 'light', look: 'cool', colour: 'pink' });
  });
  it('the phone io: setting the preference keeps the painted look, and the other way round', async () => {
    const mem = new Map();
    const AS = { getItem: async (k) => mem.get(k) ?? null, setItem: async (k, v) => { mem.set(k, v); }, removeItem: async (k) => { mem.delete(k); } };
    const io = asyncStorageThemePrefIo(AS, 'k');
    await io.setLook({ look: 'warm', colour: 'teal' });
    await io.set('dark');
    expect(mem.get('k')).toBe('dark|warm|teal');
    expect(await io.get()).toBe('dark');
    await io.setLook({ look: 'neutral', colour: null });
    expect(mem.get('k')).toBe('dark');
    await io.set('system');
    expect(mem.has('k')).toBe(false);
  });
});
