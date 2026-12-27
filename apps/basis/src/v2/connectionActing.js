/**
 * Who a connection's call acts as, at the person's own A2A door: the door's `ctxFor`, the twin of the household bot's
 * `screenActsAs` (screenActing.js). A connection is a program of the person's that runs elsewhere, granted by one of
 * this device's selves; its call runs AS that self (`actAs`, checked again at the waist), and the op is told it came
 * through a connection (`via`). With a `ctxFor`, `renderA2A` passes only the op's declared arguments (plus the circle
 * the act names, which the circle hold judges): the manifest is the contract.
 */
import { callTokenOf } from './connectionCircleHold.js';

/**
 * @param {object} hctx  the handler context (the verified token rides on its envelope)
 * @param {object} a
 * @param {(pubKey: string) => boolean} a.isOwnSelf  is this key the chat key of a self this device runs?
 * @returns {{via: 'connection', actAs: string, viewPubKey: string|null}|null}  null: no self here issued the token
 */
export function connectionActsAs(hctx, { isOwnSelf }) {
  const token = callTokenOf(hctx);
  const issuer = typeof token?.issuer === 'string' && token.issuer ? token.issuer : null;
  if (!issuer || !isOwnSelf(issuer)) return null;
  return { via: 'connection', actAs: issuer, viewPubKey: typeof token.subject === 'string' ? token.subject : null };
}

/** The one argument a connection sends beyond the op's declared ones: where the act lands, judged by the circle hold. */
export const CONNECTION_PASSES = Object.freeze(['circleId']);
