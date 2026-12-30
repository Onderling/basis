/**
 * A sender that signs with its own key while naming ANY address as its own: what an attacker's changed code does, or a
 * transport whose address is not a key. The honest path refuses an address it has no identity for (UNKNOWN_SPEAKER), so
 * a test that needs such an envelope says here that the address is the carrier's, opened for the layer's own key.
 */
export const claiming = (layer) => ({ encrypt: (env) => layer.encrypt(env, { address: env._from, pubKey: layer.selfPubKey }) });
