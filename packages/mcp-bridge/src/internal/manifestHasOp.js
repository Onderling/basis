/**
 * manifestHasOp.js — does a manifest declare an op with this id?
 * Used by the inbound bridge's unknown-tool guard.
 */

/**
 * @param {import('@onderling/app-manifest').Manifest} manifest
 * @param {string} opId
 * @returns {boolean}
 */
export function manifestHasOp(manifest, opId) {
  const ops = Array.isArray(manifest?.operations) ? manifest.operations : [];
  return ops.some((op) => op?.id === opId);
}

/**
 * Is this a manifest the bridge can check calls against (an `operations` list)? The bridge denies by default: no
 * manifest, no known tool, so a server or session refuses to start without one and a tool call is refused.
 * @param {unknown} manifest
 * @returns {boolean}
 */
export function isManifest(manifest) {
  return Boolean(manifest && typeof manifest === 'object' && Array.isArray(manifest.operations));
}

/** Throw when `manifest` is no manifest: `who` names the builder that refuses to start. */
export function requireManifest(manifest, who) {
  if (!isManifest(manifest)) {
    throw new Error(`${who}: a manifest ({ operations: [...] }) is required; it is the list of tools a client may call, and without one every call would go unchecked`);
  }
}
