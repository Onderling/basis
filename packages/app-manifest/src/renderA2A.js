/**
 * renderA2A — project a manifest into KERNEL SKILL definitions, so an agent elsewhere can invoke an op.
 *
 * The family's sixth face. `renderChat` gives the LLM its tools, `renderSlash` the /commands, `renderGate`
 * the deterministic verbs, `renderWeb`/`renderMobile` the screens — and this one gives **another agent**
 * the same ops, over the kernel's existing A2A path (`agent.invoke` → `handleTaskRequest` →
 * `PolicyEngine.checkInbound` → the handler). One declaration, one more projection.
 *
 * WHY THIS EXISTS. There was already a way for an agent to invoke another agent's skill, with capability
 * tokens and revocation, and basis already uses it in-process (`chatAgent.invoke(pinboardAgent.address, …)`).
 * What was missing is narrow: no manifest op was ever REGISTERED as a kernel skill, so that path could not
 * reach the waist. A second envelope + a second gate got built beside it instead. This closes the gap the
 * way the architecture asks — a projection of the one declaration — so there is one gate for host, peer,
 * contact and external callers alike (PLAN-homes, Surfaces).
 *
 * THE SCOPING FALLS OUT. `checkInbound` gates by skillId and a `CapabilityToken` carries the skill it is
 * for, matched through `offeringMatches` (exact · `prefix.*` · `*`). Registering ONE skill per op — id
 * `group.op` — therefore makes a grant for `params.set-param` a grant for exactly that, with no new
 * scoping mechanism. A token minted for one op cannot name another.
 *
 * THE WITHHOLD LIST BECOMES A GATE. Ops that must never be delegated (revealing a recovery phrase,
 * enrolling or revoking a device, granting a connection) were withheld by a UI menu that simply did not
 * offer them. That is a convention: a different client would ask anyway. Declared here as
 * `policy: 'never'`, `checkInbound` refuses them unconditionally, whatever the caller runs and whatever
 * token it holds — the enforceability test, satisfied at the place it binds.
 */

/** Ops that may never be reached by an external caller, whatever token it presents. */
export const NEVER_DELEGABLE = Object.freeze(new Set([
  // Secret material: the phrase IS the account. Handing it to a paired screen would hand over the account.
  'household.revealOwnerPhrase',
  'household.confirmOwnerPhrase',
  'household.restoreOwnerPhrase',
  'household.restoreFromMnemonicWizard',
  // Device ceremonies: adding or cutting off a device is the custody boundary itself.
  'household.enrollDevice',
  'household.revokeDevice',
  // Ownership of a node: claiming a companion makes the person's root its owner — a peer must not be able to make
  // someone the owner of a node of the peer's choosing (2026-10-09).
  'household.claimCompanion',
  // Which persona a circle is joined as: a peer must not re-file one of the person's circles under another identity.
  'household.bindCirclePersona',
  'household.stashEnrollOffer',
  'household.pairCirclePeer',
  // The recovery file, restore, and which personas this device runs: the rest of the household's `device` group
  // (connectionSurfaceAgreement pins that every op of that group is here).
  'household.buildEnrollOffer', 'household.replaceDevice',
  // the person's word that they were alone in a circle after a restore: lifts this device's own hold, nobody else's to say
  'household.confirmAloneInCircles',
  'household.exportRecoveryFile', 'household.importRecoveryFile', 'household.listRecoveryCircles',
  'household.restoreStatus', 'household.restoreSource', 'household.restoreIntent', 'household.podSessionReady',
  'household.flushHistoryMirror',
  'household.listReceivablePersonas', 'household.receivePersonas',
  'household.listPersonasHere', 'household.pausePersona', 'household.resumePersona', 'household.removePersonaHere', 'household.setNearbyLevel',
  // which of this person's selves and contacts ride NKN on this device: the person's own routing, never a connection's
  'household.getNknChoices', 'household.setNknChoice',
  // what the person read, on their own devices: theirs alone, never a connection's to read or to mark
  'household.markRead', 'household.listReadMarks',
  // what this device handed the person's main device and has not seen signed — the device's own pending changes
  'household.ownSpineOutbox',
  // …and what that node lets another agent do there: granting it, or reading its choices, has THIS device sign a
  // statement for the person's node — a peer must not get the person's device to sign for it.
  'household.grantCompanion',
  'household.companionGrantChoices',
  'household.companionGrantList',
  'household.revokeCompanionGrant',
  // Authority over authority: a connection that could grant connections is a connection that owns you.
  'household.grantSurface',
  'household.revokeSurface',
  'household.listSurfaceGrants',
  // The person's registry (2026-10-10). Every WRITE changes who they are (a persona — an identity of theirs, with its
  // own keys under their root), what they disclose, or who acts for them; every raw READ returns their own record, not
  // a release — getPersonaRelease too, since the caller picks the context. A connection may see what acts for them and
  // what exists (listAgents · viewAgent · listCatalogue · listDataVersions), nothing more.
  'agents.createProfile', 'agents.purgeAgent',
  'agents.setProfileProperty', 'agents.setProfileDriver', 'agents.removeProfileDriver', 'agents.setProfileCircleMembership',
  'agents.removeProfileCircleMembership', 'agents.setProfileDisclosure', 'agents.setAgentSkillExposure',
  'agents.grantAgent', 'agents.grantRole', 'agents.revokeGrant', 'agents.revokeAgent', 'agents.installAgent',
  'agents.restoreDataVersion',
  'agents.getProfileProperties', 'agents.getProfileDisclosure', 'agents.getProfileDrivers', 'agents.getPersonaView',
  'agents.getAgentSkillExposure', 'agents.getPersonaRelease',
  // how far the person's own "+" goes per persona: the person's reach over their own things, set on their own page;
  // a connection that could read or raise it could steer the person's own assistant
  'agents.getPlusCeiling', 'agents.setPlusCeiling',
  // what goes to a company's model without asking: a connection that could set it could stop the question
  'agents.getSentUnasked', 'agents.setSentUnasked',
  // a line said as the person, to a circle or a person: it goes out only from a card they pressed
  'messages.passLine',
  // The pod session (2026-09-01). Signing in navigates a browser to an identity provider and signing out
  // ends the session every other grant is read under — neither is a thing to do TO someone from
  // somewhere else. Withheld here rather than merely omitted from the connection manifest list, because
  // omission is a convention and this is a refusal: `checkInbound` turns them down before a token is
  // read, whatever the caller presents.
  'basis.signin',
  'basis.signout',
]));

/**
 * An op of a manifest's `device` group is THIS device's own business (its custody, its recovery, the person's pages
 * on it): never delegable, in whatever manifest it is declared — the group is the rule, so a new device op cannot be
 * forgotten off a list. `NEVER_DELEGABLE` below names the rest by id.
 * @param {{group?: string}} op
 * @returns {boolean}
 */
export function isDeviceOp(op) {
  return op?.group === 'device';
}


/**
 * Project manifests into A2A skill definitions for peers — the never-delegable ops withheld, each call run as the
 * verified caller when `ctxFor` says so.
 * @param {import('./schema.js').Manifest|import('./schema.js').Manifest[]} manifestOrList
 * @param {object} args
 * @param {(appOrigin:string, opId:string, args:object)=>Promise<any>} args.callSkill — the waist
 * @param {object} [opts]
 * @param {(opId:string)=>boolean} [opts.isNeverDelegable] — override the withhold predicate (tests)
 * @param {(parts:any)=>object} [opts.readArgs] — how to read args off the inbound Parts
 * @param {(handlerCtx:object, op:{appOrigin:string, opId:string})=>Promise<object|null>|object|null} [opts.ctxFor] — who
 *   a peer's call runs AS: the waist's ctx, from the verified call (its token's `actingAs`). Returning nothing refuses
 *   the call before the op (`not-bound`), and only the op's declared params pass. Absent → no ctx and the args as sent.
 * @param {Iterable<string>} [opts.alsoPass] — with `ctxFor`: argument names that pass beside the declared params
 *   (a person's connection names the circle its act lands in, which `refuseCall` judges)
 * @param {Iterable<string>} [opts.never] — the shell's own withheld ops (`app.opId`), besides the kernel's
 * @param {(handlerCtx:object, op:object, args:object, manifest:object, ctx?:object)=>Promise<object|null>|object|null} [opts.refuseCall] — the shell's
 *   own check of a verified call before the op runs (a connection held to its circles): a refusal `{layer, code}`
 *   refuses it, `{held}` holds it for the person's yes (the caller hears `held` now, the op has not run), nothing lets
 *   it go on
 * @returns {Array<{id:string, handler:Function, visibility:string, policy:string, description:string}>}
 *   Skill definitions, ready for `SkillRegistry.register`. NOT registered here — this is a projector, and
 *   deciding WHICH agent exposes them is the composing app's call, not the manifest's.
 */
export function renderA2A(manifestOrList, args, opts = {}) {
  const list = Array.isArray(manifestOrList) ? manifestOrList : [manifestOrList];
  const { callSkill } = args || {};
  if (typeof callSkill !== 'function') throw new Error('renderA2A: callSkill required');
  const extraNever = new Set(opts.never ?? []);
  const isNever = opts.isNeverDelegable ?? ((opId) => NEVER_DELEGABLE.has(opId) || extraNever.has(opId));
  const ctxFor = typeof opts.ctxFor === 'function' ? opts.ctxFor : null;
  const alsoPass = [...(opts.alsoPass ?? [])];
  const readArgs = opts.readArgs ?? defaultReadArgs;
  const refuseCall = typeof opts.refuseCall === 'function' ? opts.refuseCall : async () => null;
  const refused = (r) => ({ ok: false, error: r.code, refusal: r });

  const out = [];
  const seen = new Set();
  for (const manifest of list) {
    if (!manifest || !Array.isArray(manifest.operations)) continue;
    const appOrigin = manifest.appId ?? manifest.app;
    if (!appOrigin) continue;
    for (const op of manifest.operations) {
      if (!op?.id) continue;
      const id = `${appOrigin}.${op.id}`;
      if (seen.has(id)) continue;          // first declaration wins, as everywhere else
      seen.add(id);
      out.push({
        id,
        // `requires-token` for everything reachable: an external caller must PRESENT authority, it is
        // never inferred from being able to reach us. `never` short-circuits before any token is even read.
        policy:      (isNever(id) || isDeviceOp(op)) ? 'never' : 'requires-token',
        visibility:  'authenticated',
        description: op.surfaces?.chat?.hint ?? `${op.verb ?? 'call'} ${op.id}`,
        handler:     async (hctx) => {
          if (!ctxFor) {
            const args = readArgs(hctx?.parts);
            const r = await refuseCall(hctx ?? {}, op, args, manifest);
            return r ? refused(r) : callSkill(appOrigin, op.id, args);
          }
          // the shell answers as a person: no person for this call → refused before the op, never run as the host
          const ctx = await ctxFor(hctx ?? {}, { appOrigin, opId: op.id });
          if (!ctx) return refused({ layer: 'admission', code: 'not-bound' });
          const args = declaredOnly(readArgs(hctx?.parts), op, alsoPass);
          const r = await refuseCall(hctx ?? {}, op, args, manifest, ctx);
          if (r?.held) return r.held;
          return r ? refused(r) : callSkill(appOrigin, op.id, args, ctx);
        },
      });
    }
  }
  return out;
}

/**
 * A peer acting as a person sends the op's DECLARED params, nothing else — the manifest is the contract. A screen is
 * someone else's code: a `circleId` would aim the op at another circle on this node, an `actor` or `threadId` at
 * another person, and the token says neither. `preview` passes where the op declares a confirm preview (a read).
 */
function declaredOnly(args, op, alsoPass = []) {
  const names = new Set([...(op.params ?? []).map((p) => p?.name).filter(Boolean), ...alsoPass]);
  if (op.surfaces?.ui?.confirm?.preview === true) names.add('preview');
  return Object.fromEntries(Object.entries(args ?? {}).filter(([k]) => names.has(k)));
}

/** Read `{...args}` off the inbound Parts — a DataPart's data, or the first object-shaped part. */
function defaultReadArgs(parts) {
  const arr = Array.isArray(parts) ? parts : (parts ? [parts] : []);
  for (const p of arr) {
    const d = p?.data ?? p?.content ?? null;
    if (d && typeof d === 'object' && !Array.isArray(d)) return d;
  }
  return {};
}
