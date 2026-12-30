/**
 * basis-mobile v2 — reactive theme context.
 *
 * The mobile display theme used to be picked ONCE at module load from the OS
 * scheme, which is why the in-app light/dark toggle was web-only. This provider
 * makes it reactive:
 *
 *  - it reads the stored preference (systeem / licht / donker) from AsyncStorage
 *    through the SHARED themePref store (same 'basis.theme' key + vocabulary as
 *    web — web≡mobile by construction);
 *  - it resolves 'system' against the LIVE OS scheme via useColorScheme (so an
 *    OS light↔dark flip applies immediately while on 'system');
 *  - it exposes the resolved theme via useTheme() and the [pref, setPref] pair
 *    via useThemePref();
 *  - changing the preference re-renders the subtree and keeps the module `theme`
 *    singleton in sync (applyTheme) for module/render-time readers.
 *
 * Screens that read useTheme() at render time recolour live on toggle; the
 * remaining module-level-StyleSheet screens pick up the resolved palette on
 * their next mount. See ./theme.js for that seam.
 */
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useColorScheme, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_THEME_PREF, normalizeThemePref,
  createThemePrefStore, asyncStorageThemePrefIo,
  lookSettingsFrom, lookChoiceModel, APPEARANCE_OP, THEME_PARAM_KEY,
} from '@onderling-app/basis';
import { resolveTheme, applyTheme, theme as singletonTheme } from './theme.js';

// One store per launch (cached synchronous get + async hydrate), mirroring
// surfacePrefStore. Persists to the shared 'basis.theme' key.
const themeIo = asyncStorageThemePrefIo(AsyncStorage);
const store = createThemePrefStore(themeIo);

const ThemeContext = createContext(null);

// The register is the AUTHORITY for the theme since the device-params consolidation; the shared
// 'basis.theme' AsyncStorage key stays the PRE-BOOT CACHE (the provider paints before the agent
// exists). App.js attaches the booted agent here: sets flow through the one kind-gated write, and
// the attach reconciles cache←register (register wins) through the provider's own state.
let _agent = null;
let _onAgentAttached = null;
export function attachThemeAgent(agent) {
  _agent = agent ?? null;
  if (_agent && typeof _onAgentAttached === 'function') _onAgentAttached(_agent);
}

// THE LOOK (apps/basis/src/v2/looks.js): its settings live in the register (they follow the person), the accent's seed
// is the self the header shows (the launcher says it, as web's persona button does). Both are read again when the app
// comes to the front, so the evening step happens on opening, never under someone's eyes.
const readLook = () => lookSettingsFrom((k) => _agent?.getParamValue?.(k));

export function ThemeProvider({ children }) {
  const osScheme = useColorScheme();                     // live OS scheme: 'light' | 'dark' | null
  const [pref, setPrefState] = useState(store.get());    // cached default ('system') until hydrate resolves
  const [lookSettings, setLookSettings] = useState(() => readLook());
  const [seed, setSeed] = useState(null);
  // the look and colour painted last (the pre-boot cache), until the register and the header's self are known
  const [cached, setCached] = useState(null);
  const [agentUp, setAgentUp] = useState(!!_agent);
  useEffect(() => { themeIo.getLook().then((c) => setCached(c)).catch(() => {}); }, []);
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const sub = AppState.addEventListener?.('change', (st) => {
      if (st === 'active') { setHour(new Date().getHours()); setLookSettings(readLook()); }
    });
    return () => sub?.remove?.();
  }, []);

  // Hydrate the persisted preference once.
  useEffect(() => {
    let alive = true;
    store.hydrate().then((p) => { if (alive) setPrefState(p); }).catch(() => {});
    // Reconcile from the REGISTER once the agent attaches (register wins over the cache);
    // the cache follows via store.set so the next pre-boot paint agrees.
    // The same reading again whenever how the app looks was set, by any door (a control, the "+", a command).
    const follow = (agent) => {
      if (!alive) return;
      setLookSettings(readLook());
      const v = agent.getParamValue?.(THEME_PARAM_KEY);
      const next = normalizeThemePref(v);
      if ((v === 'system' || v === 'light' || v === 'dark') && next !== store.get()) {
        setPrefState(next);
        store.set(next).catch(() => {});
      }
    };
    let stop = null;
    _onAgentAttached = (agent) => {
      if (!alive) return;
      setAgentUp(true);
      follow(agent);
      stop?.();
      stop = agent.onAppearanceChanged?.(() => follow(agent)) ?? null;
    };
    if (_agent) _onAgentAttached(_agent);
    return () => { alive = false; _onAgentAttached = null; stop?.(); };
  }, []);

  const look = useMemo(() => (agentUp
    ? { settings: lookSettings, seed, colourId: cached?.colour ?? null, hour }
    // before the agent: the look painted last, as it was (the evening step was already in it)
    : { settings: { look: cached?.look ?? undefined, evening: false }, colourId: cached?.colour ?? null, hour }),
  [agentUp, lookSettings, seed, cached, hour]);
  const resolved = useMemo(() => resolveTheme(pref, osScheme, look), [pref, osScheme, look]);
  // the next launch's first paint is this look and colour
  useEffect(() => {
    if (agentUp) themeIo.setLook({ look: resolved.look, colour: resolved.personColour?.id ?? null }).catch(() => {});
  }, [agentUp, resolved.look, resolved.personColour]);

  // Keep the module singleton in step so screens that read `theme` (module-level
  // or at render) track the active choice on their next render/mount.
  useEffect(() => { applyTheme(pref, osScheme, look); }, [pref, osScheme, look]);

  // one look setting (the look, the evening switch) through the one op, then the theme follows
  const setLook = useCallback(async (args) => {
    try { await _agent?.callSkill?.('params', APPEARANCE_OP, args); } catch { /* the old value stands */ }
    setLookSettings(readLook());
  }, []);

  const setPref = useCallback((v) => {
    const next = normalizeThemePref(v);
    setPrefState(next);
    store.set(next).catch(() => {});   // the pre-boot cache (clears the key on 'system')
    // …and the authority (same-value echoes from the reconcile are idempotent).
    _agent?.callSkill?.('params', APPEARANCE_OP, { mode: next })
      .catch(() => { /* the cache stands */ });
  }, []);

  const value = useMemo(() => ({ theme: resolved, pref, setPref, lookSettings, setLook, setSeed }),
    [resolved, pref, setPref, lookSettings, setLook]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** The resolved theme object. Falls back to the module singleton outside a provider. */
export function useTheme() {
  const ctx = useContext(ThemeContext);
  return ctx ? ctx.theme : singletonTheme;
}

/** `[pref, setPref]` for the display-theme toggle. No-op setter outside a provider. */
export function useThemePref() {
  const ctx = useContext(ThemeContext);
  if (!ctx) return [DEFAULT_THEME_PREF, () => {}];
  return [ctx.pref, ctx.setPref];
}

/**
 * The look choice for the introduction's look card: the shared model (`lookChoiceModel`) and where each pick goes.
 * Outside a provider: the standard, picks do nothing.
 */
export function useLookChoice() {
  const ctx = useContext(ThemeContext);
  return useMemo(() => ({
    model: lookChoiceModel({ ...(ctx?.lookSettings ?? {}), themePref: ctx?.pref }),
    onLook: (id) => ctx?.setLook?.({ look: id }),
    onEvening: (on) => ctx?.setLook?.({ evening: on === true ? 'on' : 'off' }),
    onMode: (id) => ctx?.setPref?.(id),
  }), [ctx]);
}

const NO_SEED = () => {};
/** Tell the theme which self the header shows (its address seeds the accent's colour). */
export function useSetLookSeed() {
  const ctx = useContext(ThemeContext);
  return ctx?.setSeed ?? NO_SEED;
}

export default ThemeProvider;
