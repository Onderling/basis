/**
 * The phone's per-circle sealed-media composition — moved out of CircleLauncherScreen's module level, so every caller
 * (the launcher, the noticeboard wrapper, the picture resolvers, the Node phone in tests) reaches ONE.
 *
 * Mirror of web circleApp.js: a circle file's sealed bytes are kept in this device's attachment store (sealed at rest)
 * and fanned once to every member (the fan bucket, basis circleMediaFan.js); a member's device keeps them through the
 * `circle-media-bytes` door, which the phone's inbound wiring builds over the SAME store (`circleMediaBlobs`). The
 * per-circle composition is cached so the session ACL's grants persist across re-opens. A plain, pod-less circle seals
 * each file with a key of its own, carried in the post's line; only a seal that could not be resolved composes to
 * `null` → the wrapper refuses attachments and the "+" offers no file entry (NO unsealed fallback).
 */
import { onPolicyPostureChange } from '../../../basis/src/v2/circlePolicyStore.js';
import { createCircleMediaComposition, makeDevMediaBucket } from '../../../basis/src/v2/circleMediaGateway.js';
import { createFanMediaBucket, circleBoxesOf } from '../../../basis/src/v2/circleMediaFan.js';
import { sealedBlobStore } from '../../../basis/src/v2/attachmentBlobStore.js';
import { createAttachmentBlobStoreRN } from './attachmentBlobStoreRN.js';
import { getCircleSealStrategy, getCircleActorWebId, onCircleKeyVersionRaised } from './circlePods.js';
import { resolveSealedThumbUri } from './mijHost.js';

/** The owner-sealed SOURCE of the person's own picture (the launcher's self media): in memory, on this device, as
 *  before. What a circle sees is its re-sealed copy, which goes through that circle's composition (and so is fanned). */
export const circleMediaBucket = makeDevMediaBucket();
/** This device's store of circle files' sealed bytes: its own posts' and what members fanned (sealed at rest). */
export const circleMediaBlobs = sealedBlobStore(createAttachmentBlobStoreRN());
// the skill dispatch the fan calls, handed in by the bundle at boot (App.js, with the key-event wiring); before that a
// post keeps its bytes here and sends them to nobody
let fanCallSkill = null;
/** @param {Function|null} callSkill */
export function setCircleMediaCallSkill(callSkill) { fanCallSkill = typeof callSkill === 'function' ? callSkill : null; }
const fanFor = (circleId) => ({ key, sealed, to }) => (fanCallSkill
  ? fanCallSkill('pinboard', 'broadcastCircleMedia', { groupId: circleId, key, sealed, ...(to ? { to } : {}) })
  : Promise.resolve({ sent: 0, reason: 'not-wired' }));
const circleMediaCompositions = new Map();   // circleId → Promise<composition|null>
// a policy write that changes the circle's pod or posture: the composition built from the old one goes (web parity)
onPolicyPostureChange((circleId) => { circleMediaCompositions.delete(circleId); });
// a newer key version stored: the composition keeps the old strategy's seal, so it goes too (web parity)
onCircleKeyVersionRaised((circleId) => { circleMediaCompositions.delete(circleId); });
// One circle's picture opener, bound lazily (web parity: circleApp's `circlePictureResolver`). A roster row's picture
// is sealed to ITS circle, a contact's to the pair circle — so a paint site names the circle and gets the opener here.
// Cached per circle so a FaceView's `resolvePicture` keeps its identity across renders.
const circlePictureResolvers = new Map();

/** The circle's picture resolver (a sealed thumbnail ref → a data: URI), or null without a circle id. */
export function circlePictureResolver(circleId, policy) {
  if (typeof circleId !== 'string' || !circleId) return null;
  if (!circlePictureResolvers.has(circleId)) {
    circlePictureResolvers.set(circleId, async (ref) => {
      const comp = await getCircleMediaComposition(circleId, policy).catch(() => null);
      return resolveSealedThumbUri(ref, comp?.mediaGateway?.opener);
    });
  }
  return circlePictureResolvers.get(circleId);
}

/** What the bundle's one agent call seals a board write with (`sealBoardWrites`): this phone's policies, keys and media. */
export function boardSealFor(policyStore, t) {
  return {
    policyOf: (circleId) => policyStore.get(circleId), strategyFor: getCircleSealStrategy, t,
    mediaFor: async (circleId, policy) => {
      const comp = await getCircleMediaComposition(circleId, policy);
      return comp?.mediaGateway ? { mediaGateway: comp.mediaGateway, localActor: getCircleActorWebId() || 'me', t } : null;
    },
  };
}

/** The circle's sealed-media composition (`{ mediaGateway, … }`), or null when the circle cannot seal. */
export function getCircleMediaComposition(circleId, policy) {
  if (!circleId) return Promise.resolve(null);
  if (!circleMediaCompositions.has(circleId)) {
    circleMediaCompositions.set(circleId, createCircleMediaComposition({
      circleId,
      getSealStrategy: () => getCircleSealStrategy(circleId, policy),
      localActor: getCircleActorWebId() || 'me',
      bucket: createFanMediaBucket({ blobs: circleMediaBlobs, circleId, fan: fanFor(circleId),
        // a file over the fan's cap goes to the circle's box alone, which gives it while this phone is away (web parity)
        // (before the bundle hands the dispatch in, the roster cannot be read: no box, kept here)
        boxes: () => circleBoxesOf({ callSkill: (app, op, args) => fanCallSkill(app, op, args), circleId, except: [getCircleActorWebId() || 'me'] }) }),
    }).catch(() => null).then((c) => {
      // "none" is not kept: a policy that arrives later (the circle's posture on the governance lane) may make this
      // circle able to seal, and the next ask should find out rather than reuse the old answer.
      if (!c) circleMediaCompositions.delete(circleId);
      return c;
    }));
  }
  return circleMediaCompositions.get(circleId);
}
