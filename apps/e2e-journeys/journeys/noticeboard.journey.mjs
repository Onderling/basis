// J-circle: the real pinboard neighbourhood flow over the relay — host creates a
// circle + invite code, a stranger joins (admin-verified), host posts to the
// noticeboard, the stranger sees it, replies, and that spins a private 1:1 chat.
import { AgentIdentity, DataPart } from '@onderling/core';
import { VaultMemory }             from '@onderling/vault';
import { Reveals }                 from '@onderling/identity-resolver';
import { RelayTransport }          from '@onderling/transports';
import { createNeighbourhoodAgent, attachSubstrateMirror } from '@onderling-app/pinboard';
// pinboard's manifest by relative path — the way this corpus already reaches APP internals (see the
// last-admin journey's key-rail import), and a journey is not a reason to widen an app's public API.
// `renderGate` is a different case: it is a PACKAGE, so it comes through the barrel like any other
// consumer. Reaching its raw src was a layering violation, and the dep-boundaries guard said so.
import { pinboardManifest }       from '../../pinboard/manifest.js';
import { renderGate }          from '@onderling/app-manifest';
import { wait, checker }           from './_util.mjs';
import { joiner } from '../../../packages/circles/test/support/joiner.js';   // a real joiner: the door refuses one who brings nothing

export const name = 'J-circle (join → noticeboard → private chat)';

export async function run({ relayUrl }) {
  const { results, check } = checker();
  const strangerJoins = await joiner();
  const GROUP = 'e2e-circle', HOST = 'https://id.example/anne', STRANGER = strangerJoins.webid;

  const hostId     = await AgentIdentity.generate(new VaultMemory());
  const strangerId = await AgentIdentity.generate(new VaultMemory());
  const mk = (id, me, peer, peerWebid) => createNeighbourhoodAgent({
    identity: id, transport: new RelayTransport({ relayUrl, identity: id }),
    offeringMatch: { group: GROUP, localActor: me, peers: [{ pubKey: peer.pubKey }] },
    members: [
      { webid: me,        stableId: id.stableId,   pubKey: id.pubKey },
      { webid: peerWebid, stableId: peer.stableId, pubKey: peer.pubKey },
    ],
    reveals: new Reveals(),
  });
  const host     = await mk(hostId, HOST, strangerId, STRANGER);
  const stranger = await mk(strangerId, STRANGER, hostId, HOST);
  host.agent.addPeer(strangerId.pubKey, strangerId.pubKey);
  stranger.agent.addPeer(hostId.pubKey, hostId.pubKey);
  await attachSubstrateMirror(host,     { group: GROUP, peers: [{ pubKey: strangerId.pubKey }] });
  await attachSubstrateMirror(stranger, { group: GROUP, peers: [{ pubKey: hostId.pubKey }] });
  await host.offeringMatch.start();
  await stranger.offeringMatch.start();
  const call = (b, op, args, from) =>
    b.agent.skills.get(op).handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent: b.agent, envelope: null });

  try {
    await wait(2500);
    check('host + stranger on the relay',
      host.agent.transport.connected && stranger.agent.transport.connected);

    const created = await call(host, 'createGroupV2', { groupId: GROUP, name: 'Circle Oosterpoort', rules: {} }, HOST);
    check('host created circle + invite code', typeof created?.code === 'string' && created.code.length > 0);
    await wait(1200);

    // The invite code travels out-of-band (QR); the admin verifies it against
    // the code it holds, then the joiner mirrors the confirmed redemption.
    const v = await call(host, 'verifyMembershipCodeForPeer', { groupId: GROUP, code: created.code, ...strangerJoins.brings(GROUP) }, HOST);
    let m;
    if (v?.redemptionId) {
      m = await call(stranger, 'recordRemoteRedemption',
        { groupId: GROUP, code: created.code, codeId: v.codeId, expiresAt: v.validUntil, confirmedBy: HOST }, STRANGER);
    }
    check('stranger joined via admin-verified invite code', !!v?.redemptionId && !!m?.redemptionId);
    await wait(700);

    // ── THE CORRIDOR A PERSON ACTUALLY WALKS ─────────────────────────────────────────────────────
    // Everything else in this file reaches the waist by NAME — it hands over an opId, which is the
    // one thing no person can do. A person types words, and a projector compiles them; naming the op
    // skips exactly the step that decides whether the feature is reachable at all. That is how a
    // fully-built role system came to have no way in, with a green journey over it.
    //
    // `renderGate` IS that compiler for the deterministic half of the chat surface — manifest →
    // rules, rules → `{opId, args}` — and it involves no model, so a journey can walk it. So: type
    // the sentence, let the manifest compile it, and dispatch WHAT CAME OUT rather than what we
    // meant. If the manifest ever stops projecting this op, this goes red where a hand-written opId
    // would sail on.
    //
    // This is the template for the rest of the corpus, not a one-off: a journey is only evidence
    // about a person to the extent that it enters the way a person enters.
    const typed = 'vraag Iemand een boormachine te leen?';
    const gate = renderGate(pinboardManifest);
    const compiled = gate.map((rule) => rule.command(typed)).find(Boolean);
    check('what a person TYPES compiles to an op — the manifest is the way in',
      compiled?.opId === 'postRequest' && compiled?.appOrigin === 'pinboard'
      && typeof compiled?.args?.text === 'string' && compiled.args.text.includes('boormachine'),
      `"${typed}" → ${JSON.stringify(compiled)?.slice(0, 120)}`);

    // …and the dispatch takes the COMPILED op, not the one we would have written by hand.
    const posted = await call(host, compiled?.opId ?? 'postRequest',
      { ...(compiled?.args ?? { text: 'Iemand een boormachine te leen?' }), intent: 'ask' }, HOST);
    check('host posted to the noticeboard', !!(posted?.item?.id ?? posted?.id ?? posted?.requestId));
    await wait(1800);

    const openItems = await stranger.itemStore.listOpen({});
    const seenPost = openItems.find((i) => i.source?.broadcast) ?? openItems.find((i) => i.text?.includes('boormachine'));
    check('stranger sees the noticeboard post (mirror over relay)', !!seenPost);

    // what reaches the host's agent — a 1:1 turn is not kept by pinboard (its record is a shell's contact thread), so
    // the journey reads the delivery itself
    const reachedHost = [];
    host.agent.on('message', (m) => {
      for (const p of m?.parts ?? []) {
        const d = p?.data;
        if (d?.subtype === 'chat-message') reachedHost.push(d);
      }
    });
    let reply;
    if (seenPost) {
      reply = await call(stranger, 'respondToItem',
        { itemId: seenPost.source?.requestId ?? seenPost.id, body: 'Ik heb er een, kom maar langs!' }, STRANGER);
    }
    check('reply spins a private 1:1 thread', !!reply?.threadId);
    await wait(1800);

    check('host receives the reply privately (1:1 over relay)',
      reachedHost.some((d) => d.threadId === reply?.threadId && String(d.body ?? '').includes('kom maar langs')));

    // ── removal (the coupling fix, live): the admin bans the stranger → nothing more reaches them ──
    const removal = await call(host, 'removeMember', { groupId: GROUP, memberWebid: STRANGER, policy: 'ban' }, HOST);
    check('admin removes the stranger (ban) → revoked',
      !removal?.error && removal?.revoked === true && removal?.policy === 'ban');

    // This asserts the OUTCOME — the removed person stops receiving — not the mechanism. It used to
    // assert that the ban pruned the MemberMap, and failed permanently, because the system
    // deliberately does not prune it: `members.removeMember(webId)` was there once and was itself
    // the bug (see the note at pinboard's removeMember). The MemberMap is a display cache; the fan
    // projects the circle's roster and exit-filters, so a stale row there targets nobody. A check
    // that pins the wrong layer stays red forever and stops anyone reading this journey's reds.
    await wait(1200);
    const after = await call(host, 'postRequest', { text: 'Nog iemand een zaag te leen?', intent: 'ask' }, HOST);
    check('the ban is recorded before the next post', !!(after?.item?.id ?? after?.id ?? after?.requestId));
    await wait(1800);
    // The stranger's own store is the honest place to look: it is where the FIRST post landed
    // (`listOpen` above found it), so if the ban holds, the second one is simply not there.
    const strangerSees = await stranger.itemStore.listOpen({});
    check('the removed member receives nothing the circle posts afterwards',
      !strangerSees.some((i) => (i.text ?? '').includes('zaag')));
  } finally {
    for (const b of [host, stranger]) await b.agent.transport.disconnect().catch(() => {});
  }
  return results;
}
