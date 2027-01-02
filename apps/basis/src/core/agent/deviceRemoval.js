/**
 * THE REMOVAL OF ONE DEVICE ("evict my device", `revokeDevice`): the eviction machinery pointed inward, run on a SURVIVING
 * device with the phrase as the extra proof (the loss-takeover rule). The device's records are tombstoned (every persona
 * it held, under that persona's own id for it), its per-circle addresses retired by the root's reveal, the person keys it
 * held rotated, the personas it held live re-keyed, and the person's nodes and linked bots told. A device restored from
 * the phrase signs none of it until its history answered (restoreAnswers.js). Its sibling ceremony, the retire of every
 * other device, is retireFindEpoch.js + retireHandOver.js.
 *
 * It answers what the screen gets: `{ ok: true, deviceId, known, revokedIn, … }`, a refusal, or `{ ok: false, outcome: 'error' }`.
 */
import { deriveDeviceSeed, wireDeviceId, deriveCircleAddress } from '@onderling/core';
import { deviceDelegationOf, deviceDelegationsOf, circleMembershipsOf } from '@onderling/agent-registry';
import { tombstonesOn, writeTombstones } from './deviceTombstones.js';
import { personaWireAt, DEFAULT_PROFILE } from './ownerRootRestore.js';

/**
 * @param {object} a
 * @param {(mnemonic: string) => {ok: boolean, outcome?: string, root?: object}} a.verifyOwnerPhrase  the phrase, proven
 * @param {Map<string, object>} a.personas            the personas this device runs
 * @param {string} a.primaryId                        the persona this device speaks as first
 * @param {() => object} a.registry                   the person's registry (its records), once open
 * @param {() => Promise<object>} a.selfCircleMemberships  the general persona's circles on the registry, by id
 * @param {() => Promise<object>} a.getOwnStore       the own-devices store (the private device map)
 * @param {object} a.restoreAnswers                   has the history answered (restoreAnswers.js)
 * @param {Function} a.retireAddresses                the root-revealed address-revoke, per circle
 * @param {Function} a.rotatePersonKey                the person key, rotated (personKeyCeremony.js)
 * @param {Function} a.rekeyPersona                   the persona's re-key (personaRekey.js)
 * @param {(pid: string, lostDeviceId: string) => Promise<void>} a.takePointFrom  the point moves here from the lost device
 * @param {() => Promise<Set<string>>} a.personKeysOwed       the person-key rotations a removal owes
 * @param {(which: string, owed: boolean) => Promise<void>} a.setPersonKeyOwed  one noted or struck off
 * @param {{run: Function}} a.selfEnrol               the self-enrol cutover (selfEnrolCutover.js)
 * @param {(root: object, deviceId: string) => Promise<*>} a.tellOwnedNodesRevoked  the person's nodes hear of it
 * @param {(root: object, deviceId: string) => Promise<*>} a.tellLinkedBotsRevoked  the linked household bots hear of it
 */
export function createDeviceRemoval({ verifyOwnerPhrase, personas, primaryId, registry, selfCircleMemberships, getOwnStore, restoreAnswers, retireAddresses,
  rotatePersonKey, rekeyPersona, takePointFrom, personKeysOwed, setPersonKeyOwed, selfEnrol, tellOwnedNodesRevoked, tellLinkedBotsRevoked }) {
  return async (data) => {
    // The DEVICE-REVOCATION CEREMONY ("evict my device" — the eviction machinery pointed inward):
    // runs on a SURVIVING device with the phrase as the extra proof (the loss-takeover rule). Three
    // acts: (1) verify the phrase IS this owner's (a valid phrase for someone else refuses);
    // (2) tombstone the device's delegation on the registry ({revoked:true} — the durable subject);
    // (3) per circle, emit + fan the self-subject `address-revoke` statement for the device's
    // deterministically re-derived per-circle address — the fold then retires it on every member's
    // device: sender authorization refuses it, delivery stops trying it, statement bindings stop
    // accepting it. The revoked device becomes an island; enforcement lives at the OTHER ends.
    // Group-key rotation & per-device sealing ride the custody refinement (a recorded open call).
    const namedId = String(data?.deviceId ?? '').trim();
    if (!namedId) return { ok: false, outcome: 'error', error: 'deviceId-required' };
    const check = verifyOwnerPhrase(data?.mnemonic);
    if (!check.ok) return { ok: false, outcome: check.outcome, error: check.outcome };
    const { root } = check;
    // THE RESTORE'S HOLD, as for the replace ceremony: its revokes chain from heads this device holds only once its
    // history answered; while held it signs none of them and says why, never a revoke half done (restoreHold.js)
    {
      const named = Array.isArray(data?.circleIds) ? data.circleIds : [];
      const mine = Object.keys(await selfCircleMemberships().catch(() => ({})));
      const refused = await restoreAnswers.historyRefusal([...new Set([...mine, ...named])], { root });
      if (refused) return refused;
    }
    try {
      // The ceremony is DERIVATION-BASED — the registry record is bookkeeping, never a
      // prerequisite (this device may simply not have seen the enrollment's record: registries
      // are local until a pod syncs them, and the loss-takeover case is exactly a device that
      // wasn't there). Present → flip the tombstone; absent → mint the full root-signed record
      // already revoked, so the registry ends self-contained either way. `known` tells the shell
      // which case it was (the typo-feedback the UI wants), without blocking the act.
      // THE DEVICE AS THIS DEVICE KNOWS IT: the id may be its wire id under any self (a device that shares only Werk with
      // it knows it by its Werk wire id). The private device map names its internal id; the default's wire id of it
      // derives from that, and is what the default's part of the ceremony acts on.
      let deviceId = namedId;
      let linkedInternalId = null;
      try {
        const rows = (await (await getOwnStore()).list?.()) ?? [];
        linkedInternalId = rows.find((it) => it?.type === 'device-link' && it.wireId === namedId)?.internalId ?? null;
        if (linkedInternalId) deviceId = wireDeviceId(root.deriveAgentSeed(DEFAULT_PROFILE), linkedInternalId);
      } catch { /* no map: the id is taken as the default's, as before */ }
      const revokedSeed = deriveDeviceSeed(root.deriveAgentSeed(DEFAULT_PROFILE), deviceId);
      let known = false;
      // Best-effort bookkeeping behind a hard timeout: the STATEMENTS below are the enforcement,
      // and a registry whose sync stalls must never stall the ceremony with it.
      const bounded = (p, ms = 3000) => Promise.race([p, new Promise((res) => { setTimeout(res, ms); })]);
      // THE GENERAL PERSONA'S PART. Its TOMBSTONE needs only the phrase and its row: minted or flipped from any device that
      // reads the row (a synced registry brings it). Its person key and its circles need a device that HOLDS it — a device
      // without it leaves those undone and says so (its personas' parts, below, still run as each persona).
      const holdsGeneral = personas.has(DEFAULT_PROFILE);
      let generalRowTombstoned = false;   // the general persona's row was read here and tombstoned (any device can)
      let alreadyRevoked = false;         // a ceremony for this device ran before: its re-key is done, not redone
      try {
        const cur = await bounded(registry()?.lookup?.(DEFAULT_PROFILE));
        if (cur) {
          generalRowTombstoned = true;
          const row = tombstonesOn(cur, { root, pid: DEFAULT_PROFILE, deviceIds: [deviceId], absent: 'mint' });
          known = row.was[deviceId] !== 'absent';
          alreadyRevoked = row.was[deviceId] === 'revoked';
          // THE FLOOR CLOSES with the first revoke ceremony (Frits' v1 ruling — L30's closer):
          // the ceremony proved the phrase and (below) self-enrolls this device into delegation
          // custody, so every legitimate device now signs with a revocable delegation key — the
          // shared profile-key signature, the one thing the stolen device still holds, stops
          // counting on the grants lane from here on. Closed is forever.
          await writeTombstones(registry(), row, bounded);
        }
      } catch (err) { console.warn(`[ceremony] the device was not tombstoned on the record (the circles' statements are the enforcement): ${err?.message ?? err}`); }
      const circleIds = new Set(!holdsGeneral ? [] : [
        ...Object.keys(await selfCircleMemberships().catch(() => ({}))),
        ...(Array.isArray(data?.circleIds) ? data.circleIds : []),
      ]);
      // THE PERSON KEY ROTATES (binding-levels §10.5): the revoked device holds the CURRENT person key, so the
      // ceremony — the one moment the root is in hand — derives the next version, keeps it, announces it to every
      // circle ROOT-REVEALED (the only way a person-key statement binds; a device cannot mint one), and hands the
      // seed to the surviving devices over the sibling carry. BEFORE any address is retired: a survivor's gate
      // admits the hand-over only from a sibling address it still holds, and this device's own address may be
      // retired by the self-enrol migration below in the same breath (found 2026-09-16: the hand-over arrived
      // after the retire and was refused as "not a sibling"). The revoked device is kept out EXPLICITLY instead —
      // its addresses derive deterministically from the seed the ceremony is revoking.
      let personKeyVersion = null;
      const keysUndone = [];   // the selves whose person key was not renewed
      if (holdsGeneral) {
        const pid = DEFAULT_PROFILE;
        await takePointFrom(pid, deviceId);
        try {
          personKeyVersion = await rotatePersonKey({ root, pid, circleIds: [...circleIds], handOver: { exclude: [...circleIds].map((cid) => deriveCircleAddress(revokedSeed, cid)) } });
        } catch (err) { keysUndone.push(pid); console.warn(`[ceremony] the person key did not rotate: ${err?.message ?? err}`); }
      }
      const revokedIn = await retireAddresses({ root, circleIds: [...circleIds], addressFor: (cid) => deriveCircleAddress(revokedSeed, cid) });
      // …and the persona's own address, which a FULL device held through the circle root: the re-key
      const rekey = holdsGeneral && !alreadyRevoked ? await rekeyPersona({ root, pid: primaryId, circleIds: [...circleIds], revokedDeviceId: deviceId }).catch((err) => ({ ok: false, reason: err?.message ?? 'rekey-failed' })) : null;
      // EVERY PERSONA THE DEVICE HELD loses it too. Each persona knows the device by its own wire id (its seed over the
      // device's internal id — unlinkable by design); the internal id is on the person's private device map (a
      // `device-link` row in the own-devices scope, each device writes its own), so the ceremony — root in hand — derives
      // each persona's wire id for it, tombstones it on that persona's record (minted already revoked when absent, as the
      // default's is), and retires its addresses in that persona's circles as that persona.
      const revokedUnder = holdsGeneral || generalRowTombstoned ? { [DEFAULT_PROFILE]: deviceId } : {};
      const personaKeyVersions = {};   // personaId → the person-key version it rotated to here
      const personaRekeys = {};        // personaId → its re-key here (the lost device held it live)
      const personaKeysAlone = [];     // personas only the lost device held: its key lived there alone, nothing to rotate
      try {
        const internalId = linkedInternalId;
        const entries = internalId ? ((await bounded(registry()?.list?.())) ?? []) : [];
        for (const entry of entries) {
          const pid = entry?.agentId;
          if (typeof pid !== 'string' || !pid.startsWith('p-')) continue;
          const pSeed = root.deriveAgentSeed(pid);
          // THE PERSONA'S ROW IS THE TRUTH of which of its ids for this device are live: walk the generations on it — 0, 1,
          // 2 … up to the first ABSENT record — and tombstone every one not yet a tombstone (a device-map row that never
          // reached this device must not leave a live id behind). Generation 0 is minted already revoked when absent, as
          // before; the device-map row is a hint for nothing here.
          let pWire = personaWireAt(pSeed, internalId, 0);
          // did the lost device HOLD this persona — a live record for it on the persona's row? (a record minted here,
          // already revoked, is not holding it: its key never lived there, so nothing of it needs to rotate)
          let heldLive = false;
          const owing = `${pid}@${personaWireAt(pSeed, internalId, 0)}`;
          let owed = (await personKeysOwed()).has(owing);
          try {
            const wires = [pWire];
            for (let gen = 1; gen < 64; gen++) {
              const wireAt = personaWireAt(pSeed, internalId, gen);
              if (!deviceDelegationOf(entry, wireAt)) break;   // the first absent generation ends the walk
              wires.push(wireAt);
            }
            const row = tombstonesOn(entry, { root, pid, deviceIds: wires, absent: 'mint' });
            heldLive = Object.values(row.was).includes('live');
            pWire = wires.at(-1);   // the last one the device had under this persona — the one its circles know
            if (heldLive) { owed = true; await setPersonKeyOwed(owing, true).catch(() => {}); }
            await writeTombstones(registry(), row, bounded);
          } catch (err) { console.warn(`[ceremony] the device's record under a persona was not tombstoned: ${err?.message ?? err}`); }
          const pDeviceSeed = deriveDeviceSeed(pSeed, pWire);
          revokedUnder[pid] = pWire;
          const pCircles = Object.keys(circleMembershipsOf(entry));
          // before anything is signed for this persona: the lost device may be the one that signs for it
          await takePointFrom(pid, pWire);
          // THE PERSONA'S PERSON KEY ROTATES TOO, when the lost device held it live — and only here when THIS device runs
          // the persona (it adopts the new key and hands it on). Otherwise it is said: no surviving device holds it (its
          // key lived on the lost device alone — nothing to rotate), or another device does (this one can neither adopt
          // nor hand over: partial, the persona named).
          if (owed) {
            const rt = personas.get(pid);
            const liveElsewhere = Object.values(deviceDelegationsOf((await bounded(registry()?.lookup?.(pid))) ?? entry)).some((d) => d && d.revoked !== true);
            if (!rt?.chatId?.pubKey || !rt.vault) {
              if (liveElsewhere) keysUndone.push(pid); else personaKeysAlone.push(pid);
            } else {
              try {
                personaKeyVersions[pid] = await rotatePersonKey({ root, pid, circleIds: pCircles, handOver: { exclude: pCircles.map((cid) => deriveCircleAddress(pDeviceSeed, cid)) } });
                await setPersonKeyOwed(owing, false).catch(() => {});
              } catch (err) {
                keysUndone.push(pid);
                console.warn(`[ceremony] a persona's person key did not rotate: ${err?.message ?? err}`);
              }
            }
          }
          // …and its addresses retired AFTER the rotation, as the general persona's: each retirement names the version the
          // ceremony ended at (addressRetirement.js `keyVersion`), so no word of the key the lost device held counts from its fold
          if (pCircles.length) {
            revokedIn.push(...await retireAddresses({ root, circleIds: pCircles, addressFor: (cid) => deriveCircleAddress(pDeviceSeed, cid) }));
          }
          // …and THE PERSONA RE-KEYS when the lost device held it live and this device holds its circle root: the same
          // window as the general persona's (a full device of this persona), closed the same way — its next root goes only
          // to this persona's own live devices (its tombstone above is already written)
          if (heldLive && personas.get(pid)?.circleRoot) {
            personaRekeys[pid] = await rekeyPersona({ root, pid, circleIds: pCircles, revokedDeviceId: pWire })
              .catch((err) => ({ ok: false, reason: err?.message ?? 'rekey-failed' }));
          }
        }
        if (!internalId) {
          console.info('[ceremony] no device-link row for this device — its personas (if any) are not known to this device yet');
          keysUndone.push(...[...personas.keys()].filter((pid) => pid.startsWith('p-')));
        }
      } catch (err) { console.warn(`[ceremony] the device's personas were not all retired: ${err?.message ?? err}`); }
      // THE SELF-ENROL CUTOVER (selfEnrolCutover.js): a root-custody device that just proved the phrase stops keeping it
      const { migrated, introduced, retired: leftBehind } = await selfEnrol.run({ root, circleIds });
      revokedIn.push(...leftBehind);
      // Every node the person owns (a companion) hears of it too — the root's own tombstone, so the revoked device
      // stops managing it; the person revokes once. Best-effort per node: one that is away hears it next time.
      const nodesTold = await tellOwnedNodesRevoked(root, deviceId);
      // …and every household bot the person's identity is linked to (the same tombstone): from then on that device's
      // turns there are a stranger's. Sent held-forward: a bot that is away hears it when it is back.
      const botsTold = await tellLinkedBotsRevoked(root, deviceId);
      return {
        ok: true, deviceId, known, revokedIn, revokedUnder, circles: revokedIn.length, nodesTold, botsTold,
        ...(rekey ? { rekey } : {}),
        ...(Object.keys(personaRekeys).length ? { personaRekeys } : {}),
        // a device without the general persona did only its personas' parts — the lost device most likely held the
        // general persona too, and that part has to be done on a device that holds it (it is a member of those circles)
        // partial: the general persona's circles (not held here), and any persona another device holds that this one
        // could not rotate — each named, so the person knows which to finish from the device that holds it
        ...((!holdsGeneral || keysUndone.length) ? { outcome: 'partial', undone: [...(holdsGeneral ? [] : ['general-circles']), ...keysUndone.map((pid) => `person-key:${pid}`)] } : {}),
        ...(personKeyVersion ? { personKeyVersion } : {}),
        ...(Object.keys(personaKeyVersions).length ? { personaKeyVersions } : {}),
        ...(personaKeysAlone.length ? { personaKeysAlone } : {}),
        ...(keysUndone.some((pid) => pid.startsWith('p-')) ? { personaKeysUndone: keysUndone.filter((pid) => pid.startsWith('p-')) } : {}),
        // a restart only when the cutover INTRODUCED addresses (an old device): that process is a former self from here
        // (restartRequired.js). A device enrolled from its first boot moves nothing, so the person goes on in this start;
        // only the root stays in this process's memory until its next start.
        ...(migrated ? { migrated: true, introduced, ...(introduced.length ? { reloadRequired: true } : {}) } : {}),
      };
    } catch (e) { return { ok: false, outcome: 'error', error: e?.message ?? 'revoke-failed' }; }
  };
}
