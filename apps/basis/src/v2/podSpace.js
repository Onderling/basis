/**
 * podSpace — the person's own OPAQUE space on a pod, so several people or personas fit on one pod (Frits 2026-11-27:
 * no rule of one pod per person, Basis judges nothing outside its own names).
 *
 * Everything Basis keeps on a pod for a person (the settings mirror, the history mirror and its head) sits under one
 * name derived from the person's recovery seal identity, the same identity those copies are sealed to: a hash over a
 * deterministic Ed25519 signature, so every device of the person derives the same name, only a holder of the key can
 * compute it, and the host learns from the path only that some space exists. Without it the paths were fixed: a second
 * person's settings were HELD (the pod copy would not open under their key), the history head was last-writer-wins, and
 * a restore read the other person's batches, could not open them and failed.
 *
 * The registry's own copy already sits under an opaque name of its own (`registryPodName`, another domain), a single
 * resource beside this space. The pod login and the host still see that the spaces share one pod: separation is by key
 * and name, not by access control.
 */
import { hashHex } from '@onderling/core';

const SPACE_DOMAIN = 'onderling-pod-space-v1';
const SCHEME = /^mem:\/\//;

/**
 * The person's pod space for an identity: `s/<40 hex>/`, a pod-relative container path.
 * @param {{sign: (d: string) => Uint8Array}} identity  the recovery seal identity
 * @returns {string}
 */
export function podSpaceName(identity) {
  if (!identity || typeof identity.sign !== 'function') throw new Error('podSpaceName: an identity with sign() is required');
  return `s/${hashHex(identity.sign(SPACE_DOMAIN)).slice(0, 40)}/`;
}

/**
 * A DataSource (read/write/delete/list) whose keys all sit inside `space`. Callers keep their own paths (`basis/history/…`,
 * the settings store's `mem://basis/settings/…`); the space goes in front of the path, after a `mem://` scheme when the
 * key has one, and comes off again on what `list` returns.
 * @param {object|null} source
 * @param {string|null} space  from `podSpaceName`; null → the source unchanged
 * @returns {object|null}
 */
export function withinPodSpace(source, space) {
  if (!source || !space) return source;
  const into = (k) => (typeof k !== 'string' ? k : SCHEME.test(k) ? k.replace(SCHEME, `mem://${space}`) : `${space}${k}`);
  const outOf = (k) => (typeof k === 'string' ? k.replace(space, '') : k);
  return {
    ...source,
    read:   (k)      => source.read(into(k)),
    write:  (k, v)   => source.write(into(k), v),
    delete: (k)      => source.delete(into(k)),
    async list(prefix, opts) {
      const got = await source.list(into(prefix ?? ''), opts);
      return Array.isArray(got) ? got.map(outOf) : got;
    },
  };
}
