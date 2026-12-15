/** Seeing the moment a node builds an address announcement, for a walk that must act exactly there. */
import nacl from 'tweetnacl';
import { memberProofMessage, useSigningEquation } from '@onderling/core';

/**
 * Calls `fn` when the node builds an announcement of an address in the circle: the person key vouches for it then
 * (`memberProof`). Seen at the signing port, which a test may swap for one that signs the same (it is checked against
 * fixed vectors before it is taken); the port is the process's, so only a proof for this circle and this member counts.
 */
export function onAnnouncementBuilt(node, circleId, fn) {
  const said = (m) => new TextDecoder().decode(m);
  const [start, end] = said(memberProofMessage(circleId, '<address>', node.pubKey, 1)).split('<address>');
  const member = end.slice(0, end.lastIndexOf(','));
  const took = useSigningEquation({
    name: 'tweetnacl, watched',
    keyPairFromSeed: (seed) => nacl.sign.keyPair.fromSeed(seed),
    sign: (msg, secretKey) => { const m = said(msg); if (m.startsWith(start) && m.includes(member)) fn(); return nacl.sign.detached(msg, secretKey); },
  });
  if (!took.ok) throw new Error(`the watched signing port was not taken: ${took.reason}`);
  return () => { useSigningEquation(null); };
}
