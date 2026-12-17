/**
 * THE SELF-ENROL CUTOVER: a ROOT-custody device (the one the account was created on) that has just proved the phrase
 * stops keeping the root. It reseals EVERY sealed vault from the root-derived key to its own delegation-derived one,
 * writes the delegation blob (pre-signed record included), and flips the key door and the marker
 * (`ownerRootCustody.js` `cutoverToDelegation`). Every sealed vault reads the one key holder the reseal switches, so the
 * running agent goes on under the new key; it asks for a restart only when the cutover introduced addresses. The next
 * boot is a delegation boot.
 *
 * Reached from the device ceremony (realAgent `revokeDevice`): a person who proves the phrase there leaves this device
 * without the root.
 */
import {
  deriveCircleAddress, signCircleLinkFromSeed, signDeviceDelegation, deviceDelegationPubKey, deriveDeviceSeed, wireDeviceId,
  deriveVaultAtRestKeyFrom, ownCircleAddressAnnouncement, signMemberProof,
  storePersonKey, derivePersonKeySeed, derivePersonLinkKeySeed, personKeyPubKeyB64,
} from '@onderling/core';
import { VaultEncrypted, resealVault, seedToString } from '@onderling/vault';
import { cutoverToDelegation } from './ownerRootCustody.js';
// the cutover moves the GENERAL persona's delegation (its profile), whichever self the device speaks as first
import { newDeviceId, DEVICE_DELEGATION_VAULT_KEY, DEFAULT_PROFILE, handPersonasInto } from './ownerRootRestore.js';
import { personaVault } from './personaVault.js';

/**
 * @param {object} d  what the agent holds
 * @param {() => object|null} d.ownerRoot          the root this device keeps (null: it keeps none)
 * @param {object|null} d.enrolledDevice           this device's enrolment, when it was added (its id and seed stay)
 * @param {Uint8Array|null} d.deviceDerivationSeed
 * @param {object} d.atRestHolder                  the one key holder every sealed vault reads
 * @param {object[]} d.sealedBackings              every sealed vault's backing
 * @param {object} d.chatVaultBacking
 * @param {object} d.rootKeyStore
 * @param {object} d.ownerRootVault                the custody marker's vault
 * @param {object} d.chatId                        the default self (the member in its circles)
 * @param {() => Promise<void>} d.freezePeerBindings
 * @param {() => void} d.thawPeerBindings
 * @param {(app: string, op: string, args: object) => Promise<object>} d.callSkill
 * @param {(circleId: string) => string|null} d.circleAddressFor
 * @param {(a: object) => Promise<object[]>} d.retireAddresses
 */
export function createSelfEnrolCutover(d) {
  // Once per session: the cutover leaves this running agent waiting for its reload (the vaults are resealed, the
  // addresses introduced and retired); a second one before that reload must not move it again onto yet another device id.
  let doneThisSession = false;
  return {
    get doneThisSession() { return doneThisSession; },
    /**
     * @param {object} a
     * @param {object} a.root            the root the person just proved
     * @param {string[]} a.circleIds     the circles this device presents an address in
     * @returns {Promise<{migrated: boolean, introduced: {circleId: string, address: string}[], retired: object[]}>}
     */
    async run({ root, circleIds }) {
      let migrated = false;
      const introduced = [];
      const retired = [];
      const ownerRoot = d.ownerRoot();
      if (!ownerRoot || doneThisSession) return { migrated, introduced, retired };
      try {
        // a fresh device id is a CSPRNG internal id shown as its persona-keyed wire id (never Math.random: two
        // devices with one id would derive one key set)
        const internalId = d.internalDeviceId?.() ?? newDeviceId();
        const selfDeviceId = d.enrolledDevice?.deviceId ?? wireDeviceId(root.deriveAgentSeed(DEFAULT_PROFILE), internalId);
        const selfSeed = d.enrolledDevice
          ? d.deviceDerivationSeed
          : deriveDeviceSeed(root.deriveAgentSeed(DEFAULT_PROFILE), selfDeviceId);
        const newKey = deriveVaultAtRestKeyFrom(selfSeed);
        // The last snapshot of who this device knows, written under the key the reseal below will
        // carry over — and no write after it (see `freezePeerBindings`).
        await d.freezePeerBindings();
        await d.atRestHolder.rotate(async (oldKey) => {
          for (const backing of d.sealedBackings) {
            await resealVault({ backing, oldKey, newKey });
          }
          return newKey;
        });
        const selfRecord = signDeviceDelegation(root.deriveProfileAuthority(DEFAULT_PROFILE), {
          profileId: DEFAULT_PROFILE, deviceId: selfDeviceId, pubKey: deviceDelegationPubKey(selfSeed),
        });
        await personaVault(new VaultEncrypted({ backing: d.chatVaultBacking, key: newKey }), DEFAULT_PROFILE).set(
          DEVICE_DELEGATION_VAULT_KEY,
          JSON.stringify({ seed: seedToString(selfSeed), deviceId: selfDeviceId, internalId, record: selfRecord }),
        );
        // …and what a phrase ceremony hands, which a device with the root derived and never wrote down: the general
        // persona's person key, then every other persona it ran (each its own delegation), the held list and the recovery
        // seal, by the ceremony's own hand (`handPersonasInto`). Without the seal it adds no device and exports no file.
        const run = d.personasRun?.() ?? [];
        const general = run.find((p) => p.id === DEFAULT_PROFILE);
        const profileSeed = root.deriveAgentSeed(DEFAULT_PROFILE);
        const generalKey = general?.personKey?.seed instanceof Uint8Array ? general.personKey
          : { version: 1, seed: derivePersonKeySeed(profileSeed, 1), linkKeyPub: personKeyPubKeyB64(derivePersonLinkKeySeed(profileSeed)) };
        await storePersonKey(personaVault(new VaultEncrypted({ backing: d.chatVaultBacking, key: newKey }), DEFAULT_PROFILE), generalKey);
        const others = run.filter((p) => p.id !== DEFAULT_PROFILE);
        await handPersonasInto({
          root, chatVault: d.chatVaultBacking, atRestKey: newKey, internalId, personas: others.map((p) => p.id),
          epochs: Object.fromEntries(others.map((p) => [p.id, p.epoch])), personKeys: Object.fromEntries(others.map((p) => [p.id, p.personKey])),
        });
        migrated = await cutoverToDelegation({
          rootKeyStore: d.rootKeyStore, markerVault: d.ownerRootVault,
          delegationSeed: selfSeed, deviceId: selfDeviceId, fingerprint: ownerRoot.fingerprint(),
        });
        // INTRODUCE THE ADDRESSES THIS DEVICE WILL HAVE — now, while it still speaks as the ones it
        // has. A migrated device presents a fresh address per circle, and the next boot's re-announce
        // arrives signed by a key no member's roster holds: authorized nowhere, refused everywhere,
        // and the first device is a stranger in its own circles from the reload on (walked
        // 2026-09-14). So the cutover fans each new address, with its own proof, from the address
        // every roster still authorizes — the same introduction a sibling makes for a device that
        // enrols — and records it here so the next boot finds its row current. Then the address
        // this device is leaving behind is retired, with the root it holds this once: nothing will
        // hold that key after the cutover, and a row that keeps naming it is a fan held for nobody.
        if (migrated && !d.enrolledDevice) {
          const rowsBefore = {};
          for (const cid of circleIds) {
            try {
              const ann = ownCircleAddressAnnouncement({
                circleId: cid, memberWebid: d.chatId.pubKey,
                circleAddressFor: (c) => deriveCircleAddress(selfSeed, c),
                signCircleAddress: (c, address, member) => signCircleLinkFromSeed(selfSeed, c, c, address, member ?? d.chatId.pubKey),
                memberProofFor: (c2, address) => signMemberProof(generalKey, c2, address, d.chatId.pubKey),   // the default self's person key vouches
              });
              if (!ann) continue;
              await d.callSkill('pinboard', 'broadcastCircleAddresses', { groupId: cid, announcements: [ann] });
              await d.callSkill('pinboard', 'recordCircleAddressAnnouncement', {
                groupId: cid, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof,
                ...(typeof ann.memberProof === 'string' ? { memberProof: ann.memberProof } : {}),
              });
              rowsBefore[cid] = d.circleAddressFor(cid);
              introduced.push({ circleId: cid, address: ann.circleAddress });
            } catch (err) { console.warn(`[custody] could not introduce this device's new address for ${cid}:`, err?.message ?? err); }
          }
          const leaving = Object.entries(rowsBefore);
          if (leaving.length) {
            const gone = await d.retireAddresses({
              root, circleIds: leaving.map(([cid]) => cid),
              addressFor: (cid) => rowsBefore[cid] ?? null,
              // The address this device presents is exactly the one being retired here.
              includeOwn: true,
            });
            retired.push(...gone.map((r) => ({ ...r, migrating: true })));
          }
        }
        if (migrated) doneThisSession = true;
        // The snapshot was frozen before the reseal so no debounced save could land mid-rotation. When the process goes
        // on (no address introduced, no restart asked) it thaws: every sealed vault now writes under the key the reseal
        // switched to (the one key holder), so a peer met later in this start is kept. The freeze was first made when
        // a write after the reseal still went under the old key (2026-09-14); the key holder ended that (2026-11-25).
        if (migrated && introduced.length === 0) d.thawPeerBindings();
      } catch (err) { console.warn('[custody] self-enroll migration deferred:', err?.message ?? err); }
      return { migrated, introduced, retired };
    },
  };
}
