/**
 * Who a connection's call acts as, at the person's own A2A door: the door's `ctxFor`, the twin of the household bot's
 * `screenActsAs` (screenActing.js). A connection is a program of the person's that runs elsewhere, granted by one of
 * this device's selves; its call runs AS that self (`actAs`, checked again at the waist), and the op is told it came
 * through a connection (`via`). With a `ctxFor`, `renderA2A` passes only the op's declared arguments (plus the circle
 * the act names, which the circle hold judges): the manifest is the contract.
 */
import { callTokenOf, connectionCircleRefusal } from './connectionCircleHold.js';
import { heavyConnectionOps, connectionCeilingRefusal } from './connectionCeiling.js';
import { createConnectionYes, CONNECTION_YES_APP, CONNECTION_YES_OP } from './connectionYes.js';
import { opWhat } from './opDescriptions.js';

/** Ops a connection may never call, whatever its token: the answer to its own held act is the person's alone. */
export const CONNECTION_NEVER = Object.freeze([`${CONNECTION_YES_APP}.${CONNECTION_YES_OP}`]);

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

/**
 * THE PERSON'S A2A DOOR: the declared ops of the shell's manifests, registered as kernel skills a connection can call
 * with its token (2026-08-19). Registration is per op (`app.opId`), so a token for one op cannot name another; ops that
 * must never be delegated, and those above a connection's weight, are `policy: 'never'` and refuse before a token is
 * read. Each call is held to the circles ticked for it and to the ceiling the person gave it (the grant its token belongs
 * to, on the issuing self's lane); an act above the ceiling waits for the person's yes (`yes`, connectionYes.js) and the
 * program hears `{pending, id}` now. It runs as the self that granted it, and passes only the op's declared arguments and
 * the circle it names.
 * @param {object} a
 * @param {object[]} a.manifests  the shell's manifests (`a2aManifests`)
 * @param {Function} a.callSkill  the waist
 * @param {(def: object) => void} a.register  registers one skill definition on the chat agent
 * @param {(pubKey: string) => boolean} a.isOwnSelf  is this key the chat key of a self this device runs?
 * @param {(issuer: string|undefined) => Promise<{activeEntryOf: Function}>} a.grantsOfIssuer  the issuing self's grants
 * @param {object|null} [a.heldIn]  where an act above the ceiling waits for the yes: `{deviceLog, threads, circleNameOf, selfKeys, tell, t,
 *   selfOfIssuer}` (connectionYes.js; `selfOfIssuer` says which self a chat key is). Absent: such an act is refused
 *   `needs-yes`.
 * @returns {Promise<{count: number, yes: object|null}>} how many ops were exposed, and the holder their yes answers
 */
export async function exposeConnectionDoor({ manifests, callSkill, register, isOwnSelf, grantsOfIssuer, heldIn = null }) {
  const { renderA2A } = await import('@onderling/app-manifest');
  const stillGranted = async ({ issuer, tokenId }) => Boolean((await grantsOfIssuer(issuer))?.activeEntryOf?.(tokenId));
  // the yes runs the held call as the self that granted it, as the door would have
  const run = (req, h) => callSkill(req.app, req.op, req.args, { via: 'connection', actAs: h.actAs, viewPubKey: h.viewPubKey, steppedUp: true });
  const yes = heldIn ? createConnectionYes({ deviceLog: heldIn.deviceLog, threads: heldIn.threads, circleNameOf: heldIn.circleNameOf, selfKeys: heldIn.selfKeys, tell: heldIn.tell, t: heldIn.t, run, stillGranted }) : null;
  const refuseCall = async (hctx, op, args, manifest, ctx) => {
    const token = callTokenOf(hctx);
    const grants = await grantsOfIssuer(token?.issuer);
    const entry = grants.activeEntryOf(token?.id);
    // the circles ticked for it first, then its ceiling: an act above it waits for the person's yes
    const refused = connectionCircleRefusal({ entry, manifest, op, args }) ?? connectionCeilingRefusal({ entry, manifest, op });
    if (refused?.code !== 'needs-yes' || !yes) return refused;
    const person = heldIn.selfOfIssuer?.(ctx.actAs) ?? null;
    if (!person || !ctx.viewPubKey) return refused;
    const app = manifest.appId ?? manifest.app;
    const held = await yes.hold({ person, asker: ctx.viewPubKey, issuer: ctx.actAs, tokenId: token.id, program: entry?.label ?? null, app, op: op.id, args, what: opWhat(app, op.id) ?? op.title ?? op.label ?? op.id });
    return held.ok ? { held } : held.refusal;
  };
  const ctxFor = (hctx) => connectionActsAs(hctx, { isOwnSelf });
  const skills = renderA2A(manifests, { callSkill }, { refuseCall, ctxFor, alsoPass: CONNECTION_PASSES, never: [...heavyConnectionOps(manifests), ...CONNECTION_NEVER] });
  for (const def of skills) register(def);
  return { count: skills.length, yes };
}
