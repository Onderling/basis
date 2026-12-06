/**
 * registryCarrier — the owner's agent registry SURVIVES THE DEVICE.
 *
 * The registry is the one durable list of what a person belongs to: their profiles, their enrolled
 * devices, and per circle the handle and address they use plus the pointer to their wrapped circle key.
 * The recovery phrase rebuilds every KEY; it cannot rebuild this LIST. Until now the registry lived on
 * an in-memory pseudo-pod, so it did not even survive a reload. This module gives it two things:
 *
 *   1. a LOCAL backend of the shell's choosing (IndexedDB / AsyncStorage / memory in tests), so the
 *      list survives a restart on the same device;
 *   2. when the person is signed in, a POD MIRROR in the pseudo-pod's cache mode: every write lands
 *      locally at once and write-throughs to the pod SEALED TO THE OWNER, and a local miss falls
 *      through to the pod — which is how a wiped device gets its list back.
 *
 * SEALING is the settings mirror's seal-to-self: the strategy the caller hands in is derived from
 * the owner's identity, identical on every one of that person's devices and re-derived by the phrase
 * ceremony. The pod holds ciphertext under an OPAQUE name (`registryPodName`): a name derived from the
 * identity's private key, so the host cannot tell what the resource is, only that one exists.
 *
 * THE GATE (the settings restore gate, applied to this resource): before the first write-through the
 * carrier PROBES the pod copy read-only and classifies the outcome —
 *   openable      this device holds the key → pull if the pod copy is newer, then mirror;
 *   missing       nothing on the pod yet    → mirror, pushing the local copy up if there is one;
 *   undecryptable the pod copy is sealed under a DIFFERENT key (a fresh install signed into someone's
 *                 pod without the phrase) → HOLD: stay local, overwrite nothing, tell the shell;
 *   transport     the pod could not be reached → HOLD this session, accuse nothing, retry next boot.
 * A boot registers THIS device into the registry before anything else runs, so without the probe that
 * first write would overwrite the owner's pod copy with a one-device list. Gate the write on being able
 * to open — never a silent write.
 */
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { parseUntrustedJson } from '@onderling/core';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { registryResourceUri, withRegistryWriteLock, circleLeavesOf, CIRCLE_LEFT_KEY, HANDLE_KEY } from '@onderling/agent-registry';
import { probeSettingsMediumDetailed } from './settingsRestoreGate.js';
import { opaquePodName } from './podSpace.js';

const NAME_DOMAIN = 'onderling-registry-name-v1';

/**
 * The registry's OPAQUE pod name for an identity: a hash over a deterministic signature by the identity's
 * private key, so only a holder of that key can compute it and the host learns nothing from the path.
 * Ed25519 signatures are deterministic, so every device of the person derives the same name.
 * @param {{sign: (d: string) => Uint8Array}} identity  the owner's profile-derived AgentIdentity
 * @returns {string} a pod-relative path, e.g. `o/3fa9…c2`
 */
export function registryPodName(identity) {
  return `o/${opaquePodName(identity, NAME_DOMAIN)}`;
}

/**
 * The pod medium for the registry — the settings mirror's sibling: a sealed DataSource over the owner's
 * pod under the caller-supplied seal-to-self strategy. Not signed in / no strategy → null.
 */
export async function createRegistryPodMedium({ fetch, podRoot, strategy, podSource } = {}) {
  if ((typeof fetch !== 'function' && !podSource) || (!podRoot && !podSource)) return null;
  if (!strategy || typeof strategy.seal !== 'function' || typeof strategy.open !== 'function') return null;
  return createSealedPodDataSource({ podSource, fetch, podUrl: podRoot ?? 'mem://', strategy });
}

const updatedAtOf = (body) => {
  const t = Date.parse(body?.updatedAt ?? '');
  return Number.isFinite(t) ? t : 0;
};

const CIRCLES = 'circleMemberships';

/** The person's names on a record: the handle (an attribute) and the persona's name property (`name`). */
const NAME_KEYS = Object.freeze([HANDLE_KEY, 'name']);
/** A record's own name under `key`, or '' when it has none (absent, not own, or empty). */
const ownNameOf = (agent, key) => {
  const p = agent?.properties?.[key];
  return p?.mode === 'own' && typeof p.value === 'string' ? p.value.trim() : '';
};

/**
 * Merge two sets of per-circle snapshots (`{ [circleId]: {rows, members, rules?, own?} }`), mine first: a circle only on
 * one side is kept; on both, the rows, rules and members are unioned (by id, and by webid for members, mine winning) and
 * `own` is mine where I have one. Never replaces by absence. Pure.
 */
export function mergeSnapshots(mine, theirs) {
  const out = { ...(theirs && typeof theirs === 'object' ? theirs : {}) };
  const byKey = (a = [], b = [], key) => {
    const seen = new Map();
    for (const x of [...(Array.isArray(b) ? b : []), ...(Array.isArray(a) ? a : [])]) if (x && x[key]) seen.set(x[key], x);
    return [...seen.values()];
  };
  for (const [cid, m] of Object.entries(mine && typeof mine === 'object' ? mine : {})) {
    const t = out[cid];
    if (!t || !m) { if (m) out[cid] = m; continue; }
    const rules = byKey(m.rules, t.rules, 'id');
    out[cid] = {
      rows: byKey(m.rows, t.rows, 'id'),
      members: byKey(m.members, t.members, 'webid'),
      ...(rules.length ? { rules } : {}),
      ...((m.own ?? t.own) ? { own: m.own ?? t.own } : {}),
    };
  }
  return out;
}

/**
 * MERGE a pod copy this device has NOT read into its own copy — never a clock deciding whose list survives (a restored
 * phone's first start writes a newer one-device list; last-write-wins then kept that over the pod's circles and pushed it
 * up). Every agent on either side is kept; for an agent on both, its circles are the union, and a circle on both sides
 * takes the record of the newer body; a revoked agent stays revoked; device tombstones union as everywhere
 * (`unionTombstones`). Pure.
 * @param {object} local   this device's registry body
 * @param {object} pod     the pod's
 * @returns {object} the merged body (`updatedAt` the later of the two)
 */
export function mergeUnreadPodCopy(local, pod) {
  if (!pod || !Array.isArray(pod.agents)) return local;
  if (!local || !Array.isArray(local.agents)) return pod;
  const podNewer = updatedAtOf(pod) > updatedAtOf(local);
  const byId = new Map(local.agents.map((a) => [a?.agentId, a]));
  const agents = local.agents.map((a) => {
    const other = pod.agents.find((p) => p?.agentId === a?.agentId);
    if (!other) return a;
    const mine = a?.properties?.[CIRCLES]?.mode === 'own' ? (a.properties[CIRCLES].value ?? {}) : null;
    const theirs = other?.properties?.[CIRCLES]?.mode === 'own' ? (other.properties[CIRCLES].value ?? {}) : null;
    let next = a;
    if (theirs && typeof theirs === 'object') {
      const circles = podNewer ? { ...(mine ?? {}), ...theirs } : { ...theirs, ...(mine ?? {}) };
      next = { ...next, properties: { ...(next.properties ?? {}), [CIRCLES]: { mode: 'own', value: circles } } };
    }
    // A LEAVE IS HONOURED: the dated tombstones of both sides union (the later leave per circle), and a circle whose
    // leave is newer than its record goes; a circle joined again after its leave stays
    const leaves = { ...circleLeavesOf(other) };
    for (const [cid, at] of Object.entries(circleLeavesOf(a))) if (!leaves[cid] || String(at) > String(leaves[cid])) leaves[cid] = at;
    if (Object.keys(leaves).length) {
      const circles = { ...(next.properties?.[CIRCLES]?.value ?? {}) };
      for (const [cid, at] of Object.entries(leaves)) if (circles[cid] && String(circles[cid].at ?? '') < String(at)) delete circles[cid];
      next = { ...next, properties: { ...(next.properties ?? {}), [CIRCLES]: { mode: 'own', value: circles }, [CIRCLE_LEFT_KEY]: { mode: 'own', value: leaves } } };
    }
    // THE NAME COMES BACK: a restored device has its own record from its first start, without a name. A name the
    // DEVICE LACKS (absent or empty) is taken from the pod's copy; one it holds is never replaced. Only the handle and
    // the persona's name come in by this rule: no key, no address, no other property.
    for (const key of NAME_KEYS) {
      const theirName = ownNameOf(other, key);
      if (theirName && !ownNameOf(next, key)) {
        next = { ...next, properties: { ...(next.properties ?? {}), [key]: { mode: 'own', value: theirName } } };
      }
    }
    if (other?.revokedAt && !next.revokedAt) next = { ...next, revokedAt: other.revokedAt };
    return next;
  });
  for (const p of pod.agents) if (p?.agentId && !byId.has(p.agentId)) agents.push(p);
  const merged = { ...local, agents, updatedAt: podNewer ? pod.updatedAt : local.updatedAt };
  return unionTombstones(unionTombstones(merged, pod), local);
}

/**
 * Build the registry's carrier: a pseudo-pod the agent registry is composed over, plus `attach()`.
 *
 * @param {object} a
 * @param {object}   [a.backend]      the LOCAL StorageBackend (persistent in a shell; memory by default)
 * @param {string}    a.deviceId      the pseudo-pod URI authority (the chat identity's pubKey)
 * @param {object|null} [a.medium]    the sealed pod medium from `createRegistryPodMedium`, or null
 * @param {string}   [a.name]         the opaque pod name (`registryPodName`); required when medium is set
 * @param {() => void} [a.onKeyMismatch]  called once when the pod copy is sealed under a different key
 * @param {(msg: string) => void} [a.warn]
 * @returns {{ pseudoPod: object, resourceUri: string, attach: () => Promise<object>, status: () => object }}
 */
/**
 * TOMBSTONES ARE MONOTONE across the person's devices: the carrier is otherwise resource-level last-write-wins, and a
 * device that never saw a revoke (its own copy has the record live) would put the revoked device back by writing for
 * any reason. So every device-delegation record that is `revoked: true` on EITHER side stays revoked in the result;
 * nothing else merges (the rest of `into` is kept as it is). An agent `into` does not carry is not added back.
 * @param {object|null} into  the registry body about to be kept or uploaded
 * @param {object|null} from  the other side's body
 * @returns {object|null}
 */
export function unionTombstones(into, from) {
  if (!into || !Array.isArray(into.agents) || !from || !Array.isArray(from.agents)) return into;
  const dead = new Map();   // agentId → { wire: record }
  for (const a of from.agents) {
    const map = a?.properties?.deviceDelegations?.mode === 'own' ? a.properties.deviceDelegations.value : null;
    if (!map || typeof map !== 'object') continue;
    for (const [wire, rec] of Object.entries(map)) if (rec?.revoked === true) dead.set(a.agentId, { ...(dead.get(a.agentId) ?? {}), [wire]: rec });
  }
  if (!dead.size) return into;
  let changed = false;
  const agents = into.agents.map((a) => {
    const gone = dead.get(a?.agentId);
    if (!gone) return a;
    const cur = a?.properties?.deviceDelegations;
    const map = cur?.mode === 'own' && cur.value && typeof cur.value === 'object' ? cur.value : {};
    const next = { ...map };
    for (const [wire, rec] of Object.entries(gone)) {
      if (next[wire]?.revoked === true && (next[wire].revocation || !rec.revocation)) continue;
      // the signed revocation goes with the flag: without it the tombstone never travels on the device-map carry
      next[wire] = next[wire] ? { ...next[wire], revoked: true, ...(rec.revocation ? { revocation: rec.revocation } : {}) } : rec;
      changed = true;
    }
    return { ...a, properties: { ...(a.properties ?? {}), deviceDelegations: { mode: 'own', value: next } } };
  });
  return changed ? { ...into, agents } : into;
}

/**
 * How long the pod copy waits after a circle's rules or roster changed before it goes up again (`touch`): the change's
 * own rows land just after the statement that announces it, and several changes close together make one upload.
 */
export const REGISTRY_TOUCH_DELAY_MS = param({ key: 'pod.registryTouchDelayMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2_000 });

export function createRegistryCarrier({ backend, deviceId, medium: initialMedium = null, name: initialName = null, onKeyMismatch = null, warn = null, decorateUpload = null } = {}) {
  if (typeof deviceId !== 'string' || !deviceId) throw new Error('createRegistryCarrier: deviceId is required');
  if (initialMedium && !initialName) throw new Error('createRegistryCarrier: a pod name is required with a medium');
  // the medium may come LATER than the boot (`attachMedium`): a sign-in in place, or a session ready after a cold boot
  let medium = initialMedium;
  let name = initialName;
  const local = backend ?? createMemoryBackend();
  const resourceUri = registryResourceUri({ deviceId });
  // WHICH POD COPY THIS DEVICE HAS READ: a local marker naming the pod resource it last pulled from or pushed to. A pod
  // copy it has never read is merged in at the first attach (`mergeUnreadPodCopy`), never written over by a clock.
  const seenUri = `${resourceUri}#pod-seen`;
  const state = { mode: 'local', probe: null, pulled: false, pushed: false, merged: false };
  // the pod body's circle snapshots, kept from the last pull or merge for the device to land (`podSnapshots`)
  let lastPodSnapshots = null;

  const pseudoPod = createPseudoPod({
    backend: local,
    mode: 'standalone',
    deviceId,
    // Cache-mode deps, used only once attach() flips this URI to cache mode. The uploader and fetcher
    // ignore the pseudo-pod URI: the pod path is the opaque name, one resource, sealed by the medium.
    // every upload keeps the pod's tombstones (a write from a device that never saw a revoke must not undo it)
    podUploader: async (_uri, bytes) => {
      let onPod = null;
      try { const cur = await medium.read(name); onPod = cur == null ? null : parseUntrustedJson(cur); } catch { onPod = null; }
      // THE CIRCLES' OWN ROWS ride in the same sealed body (`decorateUpload`: the recovery file's snapshot, ROSTERS_KEY),
      // one resource, so the host cannot count circles; a decorator that fails sends the registry as it is
      let up = bytes;
      if (typeof decorateUpload === 'function') { try { up = (await decorateUpload(bytes)) ?? bytes; } catch { up = bytes; } }
      // NEVER REPLACED BY ABSENCE: the pod's snapshot stays for every circle this device has nothing (or less) for — a
      // restored device's first upload comes before its landing, and its own snapshot is empty then
      if (onPod?.rosters && typeof onPod.rosters === 'object') up = { ...up, rosters: mergeSnapshots(up?.rosters, onPod.rosters) };
      // …but a circle the person LEFT (its dated tombstone, no record since) takes its snapshot with it
      if (up?.rosters && Array.isArray(up.agents)) {
        const held = new Set(); const left = new Set();
        for (const a of up.agents) {
          for (const cid of Object.keys(a?.properties?.[CIRCLES]?.value ?? {})) held.add(cid);
          for (const cid of Object.keys(circleLeavesOf(a))) left.add(cid);
        }
        const kept = { ...up.rosters };
        for (const cid of left) if (!held.has(cid)) delete kept[cid];
        up = { ...up, rosters: kept };
      }
      await medium.write(name, JSON.stringify(unionTombstones(up, onPod)));
      return {};
    },
    podFetcher: async () => {
      const s = await medium.read(name);
      return s == null ? null : { bytes: parseUntrustedJson(s) };
    },
    isPodReachable: () => state.mode === 'cache',
  });

  async function attach() {
    if (!medium) return { ...state };
    const { status, value } = await probeSettingsMediumDetailed(medium, name);
    state.probe = status;
    if (status === 'undecryptable') {
      warn?.('[registry-carrier] the pod registry is sealed under a different key — staying local; nothing overwritten. Recover with your phrase to sync.');
      try { onKeyMismatch?.(); } catch { /* a shell hook must not break boot */ }
      return { ...state };
    }
    if (status === 'transport') {
      warn?.('[registry-carrier] could not reach the pod to verify the registry — staying local this session.');
      return { ...state };
    }
    // the read-then-write runs in the registry's own mutation queue, so a register in flight cannot interleave with it
    let seen = false;
    try { seen = (await pseudoPod.read(seenUri))?.bytes?.pod === name; } catch { seen = false; }
    const localRec = await withRegistryWriteLock(pseudoPod, resourceUri, async () => {
      const localRec = await pseudoPod.read(resourceUri);
      if (status === 'openable') {
        let podBody = null;
        try { podBody = typeof value === 'string' ? parseUntrustedJson(value) : value; } catch { podBody = null; }
        lastPodSnapshots = podBody && podBody.rosters && typeof podBody.rosters === 'object' ? podBody.rosters : null;
        if (podBody && localRec && !seen) {
          // A POD COPY THIS DEVICE HAS NOT READ (a restored or new device, signed in after its first start): its circles
          // are taken in, then the merged list goes up. Never pushed over by a newer local clock.
          await pseudoPod.write(resourceUri, mergeUnreadPodCopy(localRec.bytes, podBody));
          state.merged = true;
          return { ...localRec, merged: true };
        }
        // Resource-level last-write-wins, for a pod copy whose predecessor this device has read: the pod copy is newer
        // (another device wrote it, or this device was wiped) → it becomes the local copy. Otherwise pushed up below.
        if (podBody && (!localRec || updatedAtOf(podBody) >= updatedAtOf(localRec.bytes))) {
          // the pulled copy keeps this device's tombstones too
          await pseudoPod.write(resourceUri, unionTombstones(podBody, localRec?.bytes ?? null));
          state.pulled = true;
        } else if (podBody && localRec) {
          // …and the copy pushed up below keeps the pod's
          const merged = unionTombstones(localRec.bytes, podBody);
          if (merged !== localRec.bytes) await pseudoPod.write(resourceUri, merged);
        }
      }
      return localRec;
    });
    pseudoPod.setMode(resourceUri, 'cache');
    state.mode = 'cache';
    if (!state.pulled && localRec) {
      await pseudoPod.flush(resourceUri);
      state.pushed = true;
    }
    try { await pseudoPod.drainWriteThroughQueue(); } catch { /* parked writes drain on a later boot */ }
    // this device has now read (and written) this pod copy: from here on, last-write-wins between the two is right
    try { await pseudoPod.write(seenUri, { pod: name }); } catch { /* the next attach merges again: harmless */ }
    return { ...state };
  }

  /**
   * Attach a medium that came after the boot (a sign-in in place, a pod session ready after a cold start): once.
   * A carrier already mirroring, or one without a medium yet, answers its state unchanged.
   */
  async function attachMedium(nextMedium, nextName) {
    if (state.mode === 'cache' || !nextMedium || !nextName) return { ...state };
    medium = nextMedium;
    name = nextName;
    return attach();
  }

  /**
   * UPLOAD THE POD COPY AGAIN, with the circles' snapshot built now (`decorateUpload`), without a registry write: a
   * circle's rules or roster changed, and the snapshot is otherwise built only when the registry itself is written.
   * Touches within `delayMs` of the first make one upload. Nothing happens while the carrier mirrors no pod.
   * @returns {Promise<boolean>} whether the upload it joined went through
   */
  let touchTimer = null;
  let touchWaiters = [];
  function touch({ delayMs = REGISTRY_TOUCH_DELAY_MS } = {}) {
    if (state.mode !== 'cache') return Promise.resolve(false);
    return new Promise((resolve) => {
      touchWaiters.push(resolve);
      if (touchTimer) return;
      touchTimer = setTimeout(async () => {
        touchTimer = null;
        const waiting = touchWaiters; touchWaiters = [];
        let ok = false;
        // in the registry's own mutation queue, so a register in flight cannot interleave with it
        try { await withRegistryWriteLock(pseudoPod, resourceUri, () => pseudoPod.flush(resourceUri)); ok = true; } catch { ok = false; }
        for (const w of waiting) w(ok);
      }, Math.max(0, Number(delayMs) || 0));
    });
  }

  /** The circle snapshots the pod's copy carried at the last pull or merge, taken once (the device lands them). */
  const podSnapshots = () => { const s = (state.pulled || state.merged) ? lastPodSnapshots : null; lastPodSnapshots = null; return s; };

  return { pseudoPod, resourceUri, attach, attachMedium, podSnapshots, touch, status: () => ({ ...state }) };
}

// ── THE RECOVERY FILE — the pod-less carrier of the same fact ───────────────────────────────────────
// The registry sealed exactly as it is sealed on the pod (seal-to-self, the owner's profile-derived key),
// written to a file the person keeps. One secret: the recovery phrase re-derives the key that opens it,
// so the file is useless to whoever finds it and nobody has a second password to remember. Import is the
// pod pull by hand: open, then upsert every entry into this device's registry.

export const RECOVERY_FILE_KIND = 'onderling-recovery-v1';

/** Seal a registry body into the recovery-file text. */
export function sealRecoveryFile({ strategy, body, now = () => new Date().toISOString() } = {}) {
  if (!strategy || typeof strategy.seal !== 'function') throw new Error('sealRecoveryFile: a seal strategy is required');
  if (!body || typeof body !== 'object') throw new Error('sealRecoveryFile: a registry body is required');
  return JSON.stringify({ v: 1, kind: RECOVERY_FILE_KIND, writtenAt: now(), sealed: strategy.seal(JSON.stringify(body)) });
}

/**
 * Open a recovery file with this identity's strategy → the registry body.
 * Throws `Error{code:'unreadable-file'}` for anything that is not a recovery file, and
 * `Error{code:'not-your-file'}` when the seal does not open under this key (the message keeps the
 * sealing layer's own `sealing:` prefix underneath, so a transport/sealing classifier still works).
 */
export function openRecoveryFile({ strategy, file } = {}) {
  if (!strategy || typeof strategy.open !== 'function') throw new Error('openRecoveryFile: an open strategy is required');
  let env = null;
  try { env = parseUntrustedJson(String(file ?? '')); } catch { env = null; }
  if (!env || env.kind !== RECOVERY_FILE_KIND || typeof env.sealed !== 'string') {
    throw Object.assign(new Error('unreadable-file: not an onderling recovery file'), { code: 'unreadable-file' });
  }
  let plain;
  try { plain = strategy.open(env.sealed); }
  catch (err) { throw Object.assign(new Error(`not-your-file: ${err?.message ?? err}`), { code: 'not-your-file', cause: err }); }
  try { return parseUntrustedJson(plain); }
  catch { throw Object.assign(new Error('unreadable-file: sealed body is not a registry'), { code: 'unreadable-file' }); }
}
