/**
 * The phone's relay setting and its set-relay, in one place for every phone door that sets it: the launcher's set-relay
 * control (Settings, a slash, the points screen's Add) and the restore's consume (ChatScreen), which takes the point a
 * recovery file names up the same way (`takeUpPoint`, connectionPoints.js). Web twin: circleApp.js `saveRelaySetting`,
 * `applyRelayUrl` and `pointTakeUp`.
 */
import { resolveRelayUrl, asyncStorageRelayIo } from '../../../basis/src/v2/relayPref.js';
import { createConnectionPoints } from '../../../basis/src/v2/connectionPoints.js';
import { phoneConnectionPointsIo } from './connectionPointsRN.js';

/**
 * Save the relay setting (empty = none) without dialling: the half of set-relay a removed point needs too.
 * @returns {Promise<string|null>} the save's error message, or null
 */
export async function saveRelaySetting(bundle, url, AsyncStorage) {
  let saveError = null;
  try { await asyncStorageRelayIo(AsyncStorage).save(url); }
  catch (err) { saveError = err?.message ?? String(err); }
  // The register is the authority (device-params consolidation); the bare key stays the
  // pre-boot connect cache. Fire-and-forget — the read-back reports the cache truth.
  bundle?.callSkill?.('params', 'set-param', { key: 'relay.url', value: url || '' })
    .catch(() => { /* the cache stands */ });
  return saveError;
}

/**
 * SET-RELAY: persist → read the STORED value BACK (so the confirmation reflects what was saved, never the raw input) →
 * live-reconnect → `{ok, effective, error, reached?}`, so the caller reports the truth. Failures are SURFACED, not
 * swallowed (a swallowed `.set` TypeError once hid a never-persisted setting).
 */
export async function applyRelaySetting(bundle, url, AsyncStorage) {
  const io = asyncStorageRelayIo(AsyncStorage);
  const saveError = await saveRelaySetting(bundle, url, AsyncStorage);
  let effective = '';
  try { effective = resolveRelayUrl(await io.load(), process.env.EXPO_PUBLIC_CIRCLE_RELAY_URL) || ''; }
  catch { /* read-back best-effort */ }
  let reconnect = { ok: true };
  if (!saveError) {
    try { reconnect = (await bundle?.reconnectPeer?.({ awaitReady: true })) ?? { ok: true }; }
    catch (err) { reconnect = { ok: false, error: err?.message ?? String(err) }; }
  }
  return { ok: !saveError && reconnect?.ok !== false, effective, error: saveError ?? reconnect?.error ?? null, ...(typeof reconnect?.reached === 'boolean' ? { reached: reconnect.reached } : {}), ...(reconnect?.refused ? { refused: reconnect.refused } : {}) };
}

/**
 * What `takeUpPoint` needs from the phone: its relay setting, its set-relay (`setRelay`, the launcher's own when it
 * passes one, so its screen follows), its points list, the agent's `addRelay` and the bundle's presence registration.
 */
export async function phonePointTakeUp(bundle, AsyncStorage, { circleId = null, setRelay = null } = {}) {
  const io = phoneConnectionPointsIo(AsyncStorage);
  let points = null;
  try { points = createConnectionPoints({ initial: await io.load(), save: (v) => { io.save(v); } }); } catch { points = null; }
  let saved = null;
  try { saved = await asyncStorageRelayIo(AsyncStorage).load(); } catch { saved = null; }
  return {
    circleId, points, saved, primaryUrl: bundle?.agent?.relay?.url ?? null,
    setRelay: setRelay ?? ((u) => applyRelaySetting(bundle, u, AsyncStorage)),
    addRelay: (u) => bundle?.agent?.addRelay?.(u, { awaitReady: true }),
    registerPresence: () => bundle?.registerCirclePresence?.(),
  };
}
