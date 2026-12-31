/* global device, element, by */
// THE CIRCLE'S "+" OFFERS WHAT THE CIRCLE HAS ON, on the phone, with a REAL second person (e2e/support/relayPeer.mjs).
//
// Bram has a circle with lists on and tasks off. The phone joins it and opens the "+" in the circle's conversation:
// the noticeboard's "Ask for something", "Offer something" and "Lend something out" are there, each its own entry with
// no "Pin to +" beside it (a bookmark is an address, never an entry's fixed args), and nothing of tasks (switched off).
// The "+" carries the words "Add something" for a screen reader. The announcement is an admin's act: not in Bram's
// circle, where the phone is a member, and there in a circle the phone makes itself. Release APK; emulator or an agreed test device.

const { launch, isVisible, soon, tapSoon, firstBoot, emulatorOnly } = require('./support/ui');
const { startPeer, joinByInvite, listsTabReached } = require('./support/peer');
const { makeCircle } = require('./support/makeCircle');

const CIRCLE = 'Plus Aan';
let peer = null;
let ready = null;

describe('the circle\'s "+" on the phone offers what the circle has on', () => {
  beforeAll(async () => {
    emulatorOnly('plusOffersWhatIsOn');
    peer = await startPeer(['--talk', '--features', 'lists,-tasks', '--circle', CIRCLE]);
    ready = peer.ready;
    await launch({ fresh: true });
    await firstBoot();
  });

  afterAll(async () => {
    peer?.stop();
  });

  it("the phone joins Bram's circle, and its policy (lists on, tasks off) reaches the phone", async () => {
    await joinByInvite({ invite: ready.invite, circleId: ready.circleId, shot: 'plus-on-01-join' });
    await listsTabReached(ready.circleId, 'plus-on-01b-tabs');
  });

  it('the circle shows no Tasks in Items (tasks is off)', async () => {
    await tapSoon(by.id('circle-tab-circles'), 30_000);
    await tapSoon(by.id(`circle-tile-${ready.circleId}`), 30_000);
    await tapSoon(by.id('circle-detail-tab-items'), 30_000);
    await soon(by.id('circle-detail-lists'), 30_000);   // lists the only kind: Items is the lists view, no row of kinds
    if (await isVisible(by.id('circle-detail-kind-tasks'))) throw new Error('Tasks shows in Items: the peer did not switch tasks off');
  });

  it('the "+" lists ask, offer and lend, none of them pinnable, and no task', async () => {
    await soon(by.label('Add something'), 30_000);
    await device.takeScreenshot('plus-on-02-plus');
    await element(by.id('circle-detail-composer-attach')).tap();
    await soon(by.id('circle-attach-menu'), 10_000);
    await device.takeScreenshot('plus-on-03-menu');
    for (const [intent, words] of [['ask', 'Ask for something'], ['offer', 'Offer something'], ['lend', 'Lend something out']]) {
      if (!(await isVisible(by.id(`circle-attach-postRequest-${intent}`)))) throw new Error(`no "${words}" entry in the "+"`);
      if (!(await isVisible(by.text(words)))) throw new Error(`the ${intent} entry does not read "${words}"`);
      if (await isVisible(by.id(`circle-attach-pin-postRequest-${intent}`))) throw new Error(`"${words}" is offered as a bookmark`);
    }
    if (await isVisible(by.id('circle-attach-pin-postRequest'))) throw new Error('a preset entry is offered as a bookmark');
    if (await isVisible(by.id('circle-attach-addTask'))) throw new Error('the "+" offers a task in a circle with tasks off');
    // Bram is this circle's admin, the phone a member: the announcement is an admin's act
    if (await isVisible(by.id('circle-attach-postAnnouncement'))) throw new Error('the "+" offers a member the announcement');
  });

  it('in a circle the phone made itself (its admin), the "+" offers the announcement', async () => {
    const own = `Eigen ${Date.now().toString(36)}`;
    await makeCircle(own, { relayUrl: ready.relayUrl });
    // the invite card closes onto the circle list: open the new circle by its name, as a person does
    await tapSoon(by.text(own), 30_000);
    await soon(by.label('Add something'), 30_000);
    // the "+" leaves an admin act out until the roster answers: open it until the announcement is there, or say why not
    let seen = false;
    for (let i = 0; i < 6 && !seen; i += 1) {
      await element(by.id('circle-detail-composer-attach')).tap();
      await soon(by.id('circle-attach-menu'), 10_000);
      seen = await isVisible(by.id('circle-attach-postAnnouncement'));
      await device.takeScreenshot(`plus-on-04-admin-${i}`);
      if (!seen) { await element(by.id('circle-detail-composer-attach')).tap(); await new Promise((r) => setTimeout(r, 3000)); }
    }
    if (!seen) throw new Error('the admin of a circle has no announcement in its "+"');
    if (!(await isVisible(by.text('Announcement')))) throw new Error('the announcement entry does not read "Announcement"');
  });
});
