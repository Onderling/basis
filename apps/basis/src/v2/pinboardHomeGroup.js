/**
 * PINBOARD'S HOME GROUP IS THE PERSON'S OWN STORE. The pinboard substrate is built around one home group (its
 * constructor requires one: the routed store's `homeCircle`, the offering match's topic, the sealed-forward group, the
 * group a skill falls back to). basis used to hand it a group nobody joined, 'cc-default-circle': a store that acted like
 * a circle and belonged to none. Now:
 *
 *  - the substrate's home group is the person's own store (`PINBOARD_HOME_GROUP`, the own-devices scope), so whatever
 *    still falls back to it lands in the own store, where a person's own things live (decision 2026-11-16);
 *  - a pinboard op that MAKES something in a circle (a post, an announcement), or a group op (its rules, leaving it,
 *    removing a member, "which group am I in"), named with no circle is refused with the one code every call that names
 *    no circle gets (`circle-required`, householdBucketGone.js). An act on an existing post is not unscoped: the post
 *    names its circle;
 *  - what an older version put in the old group moves ONCE into the own store at the next start, the same move the old
 *    'household' bucket got (`moveBucketOnce`): a post keeps its id and its shape, the old group's own bookkeeping (its
 *    roster trail and rules head, `LOCAL_TYPES`) is dropped with it, rows stay until the move is verified.
 * Shared by every shell: realAgent composes it for web, phone and the box.
 */
import { OWN_DEVICES_SCOPE } from './grantsManifest.js';
import { moveBucketOnce, circleRequired } from './householdBucketGone.js';

/** The substrate's home group: the person's own store. */
export const PINBOARD_HOME_GROUP = OWN_DEVICES_SCOPE;

/** The old home group's id, as older versions wrote it. Read only by the move below; nothing writes under it any more. */
export const RETIRED_HOME_GROUP_ID = 'cc-default-circle';

/** The mark on the device's plain marker vault that the old home group was moved (or found empty). */
export const HOME_GROUP_MOVED_KEY = 'pinboard-home-group-moved';

/** The old group's own bookkeeping (its roster trail, its rules head): it describes a group nobody joined, so it goes. */
const LOCAL_TYPES = Object.freeze(['membership-redemption', 'group-rules']);

/** The pinboard ops that need a circle named: what makes something new in one, and the group ops. */
export const PINBOARD_CIRCLE_OPS = Object.freeze(['postRequest', 'postAnnouncement', 'getGroupRules', 'leaveGroup', 'editGroupRules', 'removeMember', 'getCurrentGroup']);

/**
 * The refusal a pinboard op gets when it needs a circle and names none (after the active circle was bound), else null.
 * @param {string} opId
 * @param {object} args
 * @param {(key: string) => string} tr
 */
export function pinboardWithoutCircle(opId, args, tr) {
  if (!PINBOARD_CIRCLE_OPS.includes(opId)) return null;
  const named = (typeof args?.groupId === 'string' && args.groupId)
    || (Array.isArray(args?.targets) && args.targets.some((t) => t?.kind === 'group' && typeof t.groupId === 'string' && t.groupId));
  return named ? null : circleRequired(tr);
}

/** Is this the home group (the own store), which the host's circle stores do not hold? */
export const isHomeGroup = (circleId) => circleId === PINBOARD_HOME_GROUP;

/**
 * Move what an older version left in the old home group into the person's own store, once. As `moveHouseholdBucketOnce`
 * (the same arguments), for the old group's id and mark; its bookkeeping rows are dropped. Never throws.
 * @param {object} a
 */
export function movePinboardHomeGroupOnce(a) {
  return moveBucketOnce({ ...a, bucketId: RETIRED_HOME_GROUP_ID, markKey: HOME_GROUP_MOVED_KEY, tag: 'pinboard-home-group', dropRow: (row) => LOCAL_TYPES.includes(row?.type) });
}
