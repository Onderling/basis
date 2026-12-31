/**
 * A RETIRE AFTER A RESTORE, WITH A MEMBER WHO MISSED THE LAST RE-KEY: who does not answer, and who answers everywhere
 * (the whole story is in test/support/memberBehind.js).
 *
 * A member whose app answers at every address pulls the phone up, and Bea is told from there; a member who does not
 * answer is named, gets the card back when her history shows the address was the lost phone's, and no card when she was
 * only away.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Bootstrap, deriveCircleRoot, ownCircleAddressAnnouncementFromSeed } from '@onderling/core';
import { bindCircleAddresses, until } from './support/pairRealAgents.js';
import { pullCircleLanes } from '../src/v2/circleLanes.js';
import { memberBehind } from './support/memberBehind.js';

describe('a retire after a restore, with a member who missed the last re-key', () => {
  const { world, cleanup } = memberBehind();
  afterEach(cleanup);

  it('a member whose app answers at every address it is asked from pulls the phone up; Bea, alone in hers and answering only at her own epoch, is told from there', async () => {
    const w = await world({ fileEpoch: 0, together: false });
    const self = w.node.agent.circleSelfRef?.(w.withCas) ?? w.node.pubKey;
    const profileSeed = Bootstrap.fromMnemonic(w.phrase).deriveAgentSeed('default');
    for (let epoch = 1; epoch <= 6; epoch += 1) {   // Cas's own device takes every one of them for this person
      const ann = ownCircleAddressAnnouncementFromSeed({ derivationSeed: deriveCircleRoot(profileSeed, epoch), circleId: w.withCas, memberWebid: self });
      await w.cas.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: w.withCas, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof });
    }
    await bindCircleAddresses([w.cas], w.withCas);
    w.cas._routerRef.fn = w.casHears;
    const r = await w.press();
    const now = w.stands();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(now.epoch, 'Cas did not pull it up, so this says nothing').toBeGreaterThan(w.lost.epoch + 1);
    expect(await w.admits(w.bea, w.withBea, now.addresses[0]), 'Bea never admitted the new phone').toBe(true);
    expect(await until(async () => ((await w.liveAt(w.bea, w.withBea)).includes(w.lost.addresses[0]) ? null : true), { timeout: 30_000, step: 250 }), 'Bea still admits the lost phone').toBe(true);
  }, 400_000);

  const lanesOf = (n) => ({ membership: n.membershipCatchUp, gov: n.govCatchUp, key: n.keyCatchUp, task: n.itemsCatchUp, chat: n.chatCatchUp });
  const pending = (w) => w.node.agent.restoreHoldStatus().retirePending;
  const pull = (w) => pullCircleLanes(lanesOf(w.node), w.withBea, { callSkill: (app, op, args) => w.node.agent.callSkill(app, op, args) });

  it('only Cas is there: the retire names Bea; her history shows the address was the lost phone\'s, the card is back, and one more press puts it out', async () => {
    const w = await world({ fileEpoch: 0, together: true });
    w.cas._routerRef.fn = w.casHears;
    w.bea._routerRef.fn = () => {};
    const first = await w.press();
    expect(first?.ok, JSON.stringify(first)).toBe(true);
    expect(first.silentMembers, 'who did not answer, by name').toEqual(['bea']);
    expect(w.stands().epoch, 'nobody there knew better').toBe(w.lost.epoch);
    expect(pending(w), 'no card for a member who is only away').toBe(false);
    w.bea._routerRef.fn = w.beaHears;
    expect(await until(async () => { await pull(w); return pending(w) ? true : null; }, { timeout: 90_000, step: 2000 }), 'the card never came back').toBe(true);
    const second = await w.press();
    const now = w.stands();
    expect(second?.ok, JSON.stringify(second)).toBe(true);
    expect(second.silentMembers ?? []).toEqual([]);
    expect(now.epoch).toBe(w.lost.epoch + 1);
    expect(await w.admits(w.bea, w.withBea, now.addresses[0]), 'Bea never admitted the new phone').toBe(true);
    expect(await until(async () => ((await w.liveAt(w.bea, w.withBea)).includes(w.lost.addresses[0]) ? null : true), { timeout: 30_000, step: 250 }), 'Bea still admits the lost phone').toBe(true);
    await pull(w);
    expect(pending(w), 'the card stays away after the second press').toBe(false);
  }, 400_000);

  it('Bea was only away and knows nothing newer: named once, and no card when she is back', async () => {
    const w = await world({ fileEpoch: 0, together: true, rekeyed: false });
    w.cas._routerRef.fn = w.casHears;
    w.bea._routerRef.fn = () => {};
    const r = await w.press();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(r.silentMembers).toEqual(['bea']);
    w.bea._routerRef.fn = w.beaHears;
    const callSkill = (app, op, args) => w.bea.agent.callSkill(app, op, args);
    expect(await until(async () => {   // she catches up, from the new phone or from Cas
      await pullCircleLanes(lanesOf(w.bea), w.withBea, { callSkill });
      return (await w.liveAt(w.bea, w.withBea)).includes(w.stands().addresses[0]) ? true : null;
    }, { timeout: 60_000, step: 2000 }), 'Bea never caught up').toBe(true);
    let answered = 0;
    const tell = w.node.agent.restoreCatchUpAnswered;
    w.node.agent.restoreCatchUpAnswered = (...a) => { if (a[1] === w.node.agent.membershipRail.entryKind) answered += 1; return tell(...a); };
    await until(async () => { await pull(w); return answered > 1 ? true : null; }, { timeout: 30_000, step: 1000 });
    expect(answered, 'no history came in, so this says nothing').toBeGreaterThan(1);
    expect(pending(w), 'a card for nothing').toBe(false);
  }, 400_000);
});
