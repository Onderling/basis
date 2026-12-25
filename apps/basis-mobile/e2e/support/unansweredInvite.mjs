#!/usr/bin/env node
// AN INVITE NOBODY ANSWERS, for the joinNoAnswer walk: reads a circle invite URI (argv[2]), names an admin address in
// it that nobody holds, and prints the new URI. Read and written by the app's own codec (packages/core inviteWire.js).
// A separate node process on purpose: Detox's Jest runs the walk as CommonJS and refuses a dynamic import of an ES
// module ("A dynamic import callback was invoked without --experimental-vm-modules"), so the walk spawns this instead.
import { decodeInviteUri, encodeInviteUri } from '../../../../packages/core/src/wire/inviteWire.js';

/** The invite with its admin address replaced by one nobody holds. */
export function unansweredInvite(uri, now = Date.now()) {
  const inv = decodeInviteUri(uri);
  inv.adminPeerAddr = `nobody-${now.toString(36)}`;
  return encodeInviteUri(inv);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const uri = process.argv[2];
  if (!uri) { console.error('usage: unansweredInvite.mjs <invite-uri>'); process.exit(2); }
  process.stdout.write(`${unansweredInvite(uri)}\n`);
}
