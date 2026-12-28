/**
 * tasks-v0 — browser entry for basis composition.
 *
 * Lets basis boot a real tasks-v0 Circle agent inside its own
 * browser bundle, sharing an `InternalBus` so basis's
 * chatAgent can `.invoke(circleAgent.address, skillId, parts)` to
 * reach every real task skill (addTask / claimTask / submitTask /
 * approveTask / listMyInbox / ...).
 *
 * Why this file
 *   The bin/<app>-ui.js launchers boot tasks-v0 as a node process
 *   for the multi-member testbed UX.  basis doesn't need
 *   that scaffolding — it already owns the bus, the identity vault,
 *   and the chat-shell surface.  It just needs the real tasks
 *   substrate composed in-process.  This factory does that.
 *
 * Boundary: this file imports ONLY the platform-neutral parts of
 * tasks-v0 — no node:fs / node:crypto / no bin scripts / no agent-ui
 * mount.  Per the architectural-layering convention.
 *
 * See `Project Files/basis/integration-plan-2026-05-23.md`
 * for the full per-app integration plan; this is.
 */

import {
  AgentIdentity, InternalTransport,
} from '@onderling/core';

import { buildBundle }     from './storage/buildBundle.js';
import { createCircleAgent } from './Circle.js';
import { buildMeshAgent }  from './MeshAgent.js';
import { wireSkills }      from './wireSkills.js';
import { multiCircleResolver, argsFromParts } from './bundleResolver.js';
import { buildMultiCircleOnboardingSkills }   from './skills/multiCircleOnboarding.js';

/**
 * Build a tasks-v0 Circle agent on the shared bus.
 *
 * @param {object} args
 * @param {InternalBus}    args.bus           shared bus (basis owns it)
 * @param {object}         args.identityVault Vault for the circle agent's identity;
 *                                            separate from the chat vault so
 *                                            circles don't pollute chat identity
 * @param {object}         args.circleConfig    {circleId, name, kind, members}
 * @param {object}         [args.persistDb]   Pass-through to `buildBundle`'s
 *                                            `persistDb` opt; mirrors pinboard's
 *                                            `createBrowserPinboardAgent`.  Pass
 *                                            `{dbName, storeName?}` (IDB
 *                                            browser path) or `{dbName,
 *                                            asyncStorage}` (RN).  Omit for
 *                                            in-memory only.
 * @param {string}         [args.label='TasksCircle']
 * @returns {Promise<{
 *   circle:    ReturnType<typeof createCircleAgent>,
 *   address: string,
 *   close:   () => Promise<void>,
 * }>}
 */
export async function createBrowserTasksAgent({
  bus,
  identityVault,
  circleConfig,
  persistDb,
  contentSeal = null,   // this device's content-seal strategy — the persisted copy is unreadable without it
  label = 'TasksCircle',
}) {
  if (!bus) throw new TypeError('createBrowserTasksAgent: bus required');
  if (!identityVault) throw new TypeError('createBrowserTasksAgent: identityVault required');
  if (!circleConfig?.circleId) throw new TypeError('createBrowserTasksAgent: circleConfig.circleId required');

  // Per-circle identity, persisted in the supplied vault.  Survives
  // page reloads when the vault is VaultLocalStorage / VaultIndexedDB.
  const identity = await (async () => {
    if (await identityVault.has('agent-privkey')) {
      return AgentIdentity.restore(identityVault);
    }
    return AgentIdentity.generate(identityVault);
  })();

  // Local-first item store.  When `persistDb` is provided, the cache
  // hydrates from prior state + auto-saves debounced (IDB on web,
  // AsyncStorage on RN, file on Node).  Without it, the cache stays
  // Map-only (legacy behaviour).
  const localStoreBundle = persistDb
    ? await buildBundle({ persistDb, contentSeal })
    : buildBundle();

  const circle = await createCircleAgent({
    circleConfig,
    localStoreBundle,
    vault: identityVault,   // persistent on both shells — the grant managers' durable store
    // 2026-05-24 — flipped to true so basis's /invite + /redeem-invite
    // slashes (A9) and /join-group wizard (C2) actually reach
    // registered issueInvite / redeemInvite skills.  Earlier comment
    // "no invite issuance from chat-shell V0" predates A9 / C2.
    wireOnboardingSkills: true,
    identity,
    transport: new InternalTransport(bus, identity.pubKey),
    label,
  });

  return {
    circle,
    address: identity.pubKey,
    close:   () => circle.close?.(),
  };
}

/** What a call that reaches no circle answers, for the host to tell it apart (its own module: the actor gate gives it too). */
export { CIRCLE_ID_REQUIRED, isCircleIdRequired } from './circleIdRequired.js';

/**
 * Build a MULTI-circle tasks-v0 runtime on basis's shared bus.
 *
 * Mirrors `buildMultiCircleRuntime` (the CLI / test fixture) but composes
 * onto a caller-owned `bus` + identity vault instead of generating its
 * own.  One `meshAgent` owns the skill registry; a `circlesMap` of
 * CircleStates is dispatched by `multiCircleResolver` from `args.circleId` /
 * `args._scope`.  Each circle gets its own item-store root
 * (`mem://tasks/circles/<circleId>/`), so storage is split per circle — and
 * since `circleId ≡ circleId` (CIRCLE_ID_IS_CREW_ID_ALIAS), per circle.
 *
 * basis addition over the CLI runtime:
 *   - `ensureCircle(circleId)` lazily spawns a circle the first time a circle
 *     is touched (no pre-saved config needed — it inherits `circleMembers`
 *     so the local actor stays recognised).
 *   - A PRIMARY circle only when the host names one (a household bot: its own circle). An unscoped call goes there;
 *     without one it reaches no circle and every circle skill answers `CIRCLE_ID_REQUIRED` (a person's node: there is
 *     no default place a task could go).
 *
 * @param {object} args
 * @param {InternalBus} args.bus               shared bus (basis owns it)
 * @param {object}      args.identityVault      Vault for the mesh agent identity
 * @param {object}      [args.primaryCircleConfig]  {circleId, name, kind, members}: the circle an unscoped call goes to
 * @param {Array<object>} [args.circleMembers]   the members a spawned circle starts with (the host as admin); default:
 *                                              the primary circle's
 * @param {object}      [args.persistDb]        Pass-through to `buildBundle`'s
 *                                              `persistDb` opt for restart-
 *                                              survival.  All circles — primary
 *                                              + spawned via `ensureCircle` —
 *                                              share the SAME
 *                                              `localStoreBundle` (the same
 *                                              `CachingDataSource`); a single
 *                                              persistDb covers them all.
 *                                              Each circle namespaces its items
 *                                              under
 *                                              `mem://tasks/circles/<circleId>/`
 *                                              so the shared cache stays
 *                                              collision-free.
 * @param {string}      [args.label='TasksMeshAgent(cc)']
 * @returns {Promise<{
 *   agent:   object,            // the shared meshAgent (invoke target)
 *   address: string,            // meshAgent pubKey
 *   circlesMap: Map<string, object>,
 *   ensureCircle: (circleId: string, cfg?: object) => Promise<object|null>,
 *   primaryCircleState: object,
 *   close: () => Promise<void>,
 * }>}
 */
export async function createBrowserMultiCircleTasksAgent({
  bus,
  identityVault,
  primaryCircleConfig = null,
  circleMembers = null,
  persistDb,
  contentSeal = null,   // this device's content-seal strategy — the persisted copy is unreadable without it
  label = 'TasksMeshAgent(cc)',
  // The caller's role in a circle, answered by the HOST's membership head. Threaded to the
  // authority gates; absent, they refuse rather than fall back to this bundle's own member list
  // (which is composed locally and carries this device as admin).
  circleRoleOf = null,
  // One-store-per-circle — the host's per-circle store factory, threaded to
  // every circle (primary + lazily-spawned). Absent ⇒ each circle self-wires
  // its own store, exactly as before.
  circleStoreFor,
  // Cross-device revocation, both halves, host-supplied (basis): the APPENDER (every task-grant
  // revoke's token ids go onto the host's grants lane, which fans between the owner's devices) and
  // the EXTRA SOURCE (this engine also asks the lane's fold, so a sibling device's revoke binds at
  // THIS door). Absent ⇒ circle-local truth only, exactly as before.
  onTaskGrantsRevoked = null,
  onBotTokenRevoked = null,
  isRevokedAlso = null,
  // The HOST of this engine — the one invoking key allowed to name an `actor` (the person a call is for;
  // see `skills/actor.js`). A shell that invokes these skills from its own agent passes that agent's key.
  // Absent ⇒ this tasks agent's own key, which no other peer can invoke as.
  hostKey = null,
  // The HOST AGENT to carry the tasks skills (basis: one agent per person). Given, the tasks engine IS that agent —
  // its key signs every task grant and bot token, its engine judges every call — and `identityVault` is only the
  // grant managers' durable store. The host composes this bundle's `isRevoked` and `isOnRecord` into its engine.
  // Absent ⇒ a tasks agent of its own, keyed from `identityVault`, as before.
  agent: hostAgent = null,
  // The key that signed this device's bot tokens before the host took them over — a binding's stored token is
  // re-signed only when it verifies under this key (BotAgentRegistry.restoreAll).
  retiredBotIssuer = null,
}) {
  if (!bus) throw new TypeError('createBrowserMultiCircleTasksAgent: bus required');
  if (!identityVault) throw new TypeError('createBrowserMultiCircleTasksAgent: identityVault required');
  if (primaryCircleConfig && !primaryCircleConfig.circleId) {
    throw new TypeError('createBrowserMultiCircleTasksAgent: primaryCircleConfig.circleId required when it is given');
  }

  const identity = hostAgent ? hostAgent.identity : await (async () => {
    if (await identityVault.has('agent-privkey')) {
      return AgentIdentity.restore(identityVault);
    }
    return AgentIdentity.generate(identityVault);
  })();

  // Shared cache across primary + all spawned circles (each namespaces
  // items under mem://tasks/circles/<circleId>/).  When `persistDb` is set,
  // one persistence adapter covers them all.
  const localStoreBundle = persistDb
    ? await buildBundle({ persistDb, contentSeal })
    : buildBundle();

  const { meshAgent } = await buildMeshAgent({
    agent: hostAgent ?? undefined,
    identity,
    transport: hostAgent ? undefined : new InternalTransport(bus, identity.pubKey),   // a host brings its own
    localStoreBundle,
    label,
    // The agent's revocation truth: every circle in the map, asked at verify time. The engine takes
    // ONE resolver at construction, so a circle spawned later must be REACHABLE from it rather than
    // pushing itself in — the map is that reach.
    circleStates: () => circlesMap.values(),
    isRevokedAlso,
  });

  const primaryBundle = primaryCircleConfig ? await createCircleAgent({
    circleConfig:           primaryCircleConfig,
    localStoreBundle,
    vault:                  identityVault,   // persistent on both shells — the grant managers' durable store
    identity,
    transport:            meshAgent.transport,
    agent:                meshAgent,
    registerSkills:       false,   // wireSkills owns registration below
    wireOnboardingSkills: false,
    circleStoreFor,
    onTaskGrantsRevoked,
    onBotTokenRevoked,
    retiredBotIssuer,
    hostKey,
  }) : null;
  const primaryCircleState = primaryBundle?._circleState ?? null;
  const circlesMap = new Map(primaryCircleState ? [[primaryCircleState.circleId, primaryCircleState]] : []);

  // Members inherited by lazily-spawned circles so the local actor (the host's key, as admin) is recognised — and not
  // denied by RolePolicy — in every circle.
  const inheritedMembers = circleMembers ?? primaryCircleConfig?.members ?? [];

  async function ensureCircle(circleId, cfg = {}) {
    if (typeof circleId !== 'string' || !circleId) return null;
    if (circlesMap.has(circleId)) return circlesMap.get(circleId);
    const spawned = await createCircleAgent({
      circleConfig: {
        circleId,
        name:    cfg.name    ?? circleId,
        kind:    cfg.kind    ?? primaryCircleConfig?.kind ?? 'circle',
        members: cfg.members ?? inheritedMembers,
      },
      localStoreBundle,
      identity,
      vault:                identityVault,   // every JOINED circle's grant managers get the durable store too
      transport:            meshAgent.transport,
      agent:                meshAgent,
      registerSkills:       false,
      wireOnboardingSkills: false,
      circleStoreFor,
      onTaskGrantsRevoked,
      onBotTokenRevoked,
      retiredBotIssuer,
      hostKey,
    });
    const cs = spawned._circleState;
    circlesMap.set(circleId, cs);
    return cs;
  }

  // cc dispatch resolver: a scoped call (circleId/_scope) routes to that
  // circle; an unscoped call goes to the primary circle when there is one, else to none (its skill answers
  // `CIRCLE_ID_REQUIRED`).  A scoped-but-unspawned circleId returns null —
  // the caller `ensureCircle()`s before dispatch, so this stays a guard
  // against silent cross-circle leaks rather than a hot path.
  const baseResolver = multiCircleResolver(circlesMap);
  function ccBundleResolver(parts, ctx) {
    const hit = baseResolver(parts, ctx);
    if (hit) return hit;
    const args = argsFromParts(parts);
    const scoped =
      (typeof args.circleId === 'string' && args.circleId) ||
      (typeof args._scope === 'string' && args._scope);
    return scoped ? null : primaryCircleState;
  }

  wireSkills({
    meshAgent,
    bundleResolver: ccBundleResolver,
    circlesProvider:  () => circlesMap.values(),
    circleRoleOf,
  });

  for (const def of buildMultiCircleOnboardingSkills({ bundleResolver: ccBundleResolver })) {
    meshAgent.skills.register(def);
  }

  if (!hostAgent) await meshAgent.start();   // a host agent is its owner's to start and stop

  // The tasks side's revocation truth and its record of what it issued, for a host to compose into its engine: every
  // LOADED circle's task grants and bot bindings. A circle that is not loaded answers nothing — so a token it issued
  // is not on record, and an allow-list refuses it until the circle loads.
  const isRevoked = async (tokenId) => {
    for (const cs of circlesMap.values()) {
      if (await cs?.taskGrantManager?.isRevoked(tokenId)) return true;
      if (await cs?.botAgentRegistry?.isRevoked(tokenId)) return true;
    }
    return false;
  };
  const isOnRecord = (token) => {
    const id = token?.id;
    if (typeof id !== 'string' || !id) return false;
    for (const cs of circlesMap.values()) {
      const task = token?.constraints?.task;
      if (typeof task === 'string' && (cs?.taskGrantManager?.tokensForTask(task) ?? []).some((t) => t?.id === id)) return true;
      if (token?.constraints?.scope === 'bot' && (cs?.botAgentRegistry?.list() ?? []).some((b) => b.tokenId === id)) return true;
    }
    return false;
  };

  return {
    agent:   meshAgent,
    address: identity.pubKey,
    circlesMap,
    ensureCircle,
    primaryCircleState,
    isRevoked,
    isOnRecord,
    close:   () => (hostAgent ? undefined : meshAgent.close?.()),
  };
}
