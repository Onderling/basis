/* global device, element, by, waitFor */
// GOVERNANCE ON THE PHONE, THE ADMIN'S HALF (the function matrix's governance × mobile cell, its second story): the
// phone founds a circle and is its admin; Bram (e2e/support/relayPeer.mjs --join --talk: a real agent node on a relay
// the emulator reaches) joins from the phone's invite. The phone REMOVES Bram from its admin panel (the confirm the
// op declares), and Bram's own
// device drops the circle: read from Bram's own store, never from what the phone sent.
// Then the phone lets the MEMBERS decide removals: its removal of Bram is a proposal, Bram's yes approves it, and the
// phone, as admin, ENACTS it on its Decisions screen (L893: the default is that an admin enacts explicitly).
// Before the removal, Bram files a REPORT (a signed statement on the governance rail) and the phone sees it on its
// Decisions screen, reached from the circle's menu (the alpha had trimmed that entry: L887 brought it back).
// Runs against the RELEASE APK; deletes the app, so emulator only. The member's half: governanceProposal.test.js.

const { tapAlertButton, launch, isVisible, soon, tapSoon, firstOf, firstBoot, backToLauncher, emulatorOnly } = require('./support/ui');
const { startPeer } = require('./support/peer');
const { answerRelayQuestion } = require('./support/makeCircle');

const NAME = `Beheer ${Date.now().toString(36)}`;
let peer = null;
let circleId = null;

/** The circle's ⋯ menu item, from the launcher. */
async function openFromMenu(token, screenId) {
  await backToLauncher();
  await tapSoon(by.id(`circle-tile-${circleId}`), 30_000);
  await tapSoon(by.id('circle-detail-more'), 30_000);
  await soon(by.id('circle-detail-more-menu'), 10_000);
  await element(by.id(`circle-detail-${token}`)).tap();
  await soon(by.id(screenId), 20_000);
}

describe('governance on the phone — the admin sees a signed report and removes a member', () => {
  beforeAll(async () => {
    emulatorOnly('governanceAdmin');
    peer = await startPeer(['--join', '--talk', '--handle', 'bram']);
    await launch({ fresh: true });
    await firstBoot();
  });

  afterAll(async () => {
    peer?.stop();
  });

  it('the phone founds a circle and Bram joins from its invite', async () => {
    // right after launch an early tap can be swallowed while the start screen settles: tap until the wizard opens
    let wizard = false;
    for (let i = 0; i < 5 && !wizard; i += 1) {
      await tapSoon(by.id('circle-tab-circles'), 30_000);
      await tapSoon(by.id('launcher-new'), 30_000);
      wizard = (await firstOf([by.id('create-group-wizard')], 8_000)) === 0;
    }
    if (!wizard) throw new Error('Make a circle never opened the wizard');
    if (await isVisible(by.id('wizard-radio-household'))) await element(by.id('wizard-radio-household')).tap();
    await element(by.id('create-group-name')).typeText(NAME);
    await device.pressBack();   // the keyboard covers the handle field below
    if (await isVisible(by.id('wizard-handle'))) await element(by.id('wizard-handle')).replaceText('anna');
    // the kind's radio itself, once the keyboard is down: a tap on its label while the layout still moved was lost (the
    // Samsung: no kind chosen, so Review stayed disabled and Create never came)
    await new Promise((r) => setTimeout(r, 800));
    await tapSoon(by.id('wizard-radio-household'), 20_000);
    for (let i = 0; i < 6; i += 1) {
      if (await isVisible(by.id('create-group-create'))) break;
      await element(by.id('create-group-next')).tap();
      await new Promise((r) => setTimeout(r, 600));
    }
    await element(by.id('create-group-create')).tap();
    await answerRelayQuestion(peer.ready.relayUrl, 60_000);
    await soon(by.id('invite-link'), 60_000);
    const link = String((await element(by.id('invite-link')).getAttributes())?.text ?? '').trim();
    if (!link.startsWith('onderling-')) throw new Error(`the invite card's link reads ${JSON.stringify(link)}`);
    peer.send({ do: 'join', invite: link });
    const joined = await peer.next('joined', () => true, 120_000);
    if (!joined.ok) throw new Error(`Bram could not join: ${joined.error}`);
    circleId = joined.circleId;
    await soon(by.id('invite-joined'), 60_000).catch(() => {});
    await device.takeScreenshot('gova-01-joined');
    await tapSoon(by.id('invite-close'));
  });

  it("Bram files a report; the phone, the circle's admin, sees it on the Decisions screen", async () => {
    // a signed statement on the governance rail, fanned to its readers (the circle's admins and the reporter); the
    // Decisions screen is the one place an admin sees it, reached from the circle's menu (back in the alpha: L887)
    peer.send({ do: 'report-file', reason: 'walk: een melding' });
    const filed = await peer.next('report-filed', () => true, 60_000);
    if (!filed.ok) throw new Error(`Bram could not file a report: ${JSON.stringify(filed)}`);
    let seen = false;
    for (let i = 0; i < 10 && !seen; i += 1) {
      await openFromMenu('governance', 'circle-governance');
      seen = (await firstOf([by.id(`gov-report-${filed.reportId}`)], 6_000)) === 0;
      if (!seen) await new Promise((r) => setTimeout(r, 3000));
    }
    await device.takeScreenshot('gova-02-report');
    if (!seen) throw new Error(`the phone never showed Bram's report ${filed.reportId} on its Decisions screen`);
  });

  it('the phone, the admin, lets the members decide removals (its Decisions screen)', async () => {
    await openFromMenu('governance', 'circle-governance');
    // the admin's settings paint once the screen has read the circle's roles (load); scrolling a page still too short to
    // scroll gives up at once, so wait for the setting to EXIST first
    await waitFor(element(by.id('gov-setting-removeMember'))).toExist().withTimeout(20_000);
    await waitFor(element(by.id('gov-setting-removeMember-member-vote'))).toBeVisible().whileElement(by.id('circle-governance')).scroll(300, 'down');
    await element(by.id('gov-setting-removeMember-member-vote')).tap();
    await new Promise((r) => setTimeout(r, 1500));
    await device.takeScreenshot('gova-03-member-vote');
  });

  it("the phone removes Bram on its admin panel: under the members' rule it is a proposal; Bram's yes approves it, the phone's Enact carries it out, and Bram's own device drops the circle", async () => {
    peer.send({ do: 'my-circles' });
    const before = await peer.next('my-circles', () => true, 30_000);
    if (!before.holds) throw new Error(`Bram's device does not hold the circle before the removal: ${JSON.stringify(before)}`);
    // Bram's row: the one remove control on the panel that is not the phone's own (its own row says leave). The roster
    // may not hold his row on the first open (his join is a statement that crosses first): reopen until it does.
    // by its words: the testID carries Bram's webid, which the walk does not know ("Remove admin role" is another text)
    const removeBtn = by.text('Remove').withAncestor(by.id('circle-admin'));
    let found = false;
    for (let i = 0; i < 6 && !found; i += 1) {
      await openFromMenu('admin', 'circle-admin');
      await waitFor(element(by.id('admin-loading'))).not.toExist().withTimeout(20_000);
      found = (await firstOf([removeBtn], 8_000)) === 0;
    }
    if (!found) throw new Error('the admin panel never offered a remove control for Bram');
    await element(removeBtn).atIndex(0).tap();
    // the confirm the op declares
    if (!await tapAlertButton('Confirm', 10_000)) throw new Error('the removal asked for no confirm');
    await new Promise((r) => setTimeout(r, 3000));
    peer.send({ do: 'my-circles' });
    const proposed = await peer.next('my-circles', () => true, 30_000);
    if (!proposed.holds) throw new Error("under the members' rule the removal must be a proposal, but Bram's device already dropped the circle");
    // Bram's yes (he is the only other member: with the phone's own yes it is the majority) approves it; it waits for an admin
    peer.send({ do: 'gov-vote', action: 'removeMember' });
    const voted = await peer.next('gov-voted', () => true, 120_000);
    if (!voted.ok) throw new Error(`Bram could not vote: ${JSON.stringify(voted)}`);
    // the phone, the admin, opens Decisions: Enact on the approved card; it says it is done
    const enact = by.id(`governance-enact-${voted.proposalId}`);
    let shown = false;
    for (let i = 0; i < 10 && !shown; i += 1) {
      await openFromMenu('governance', 'circle-governance');
      shown = (await firstOf([enact], 6_000)) === 0;
      if (!shown) await new Promise((r) => setTimeout(r, 3000));
    }
    await device.takeScreenshot('gova-04-approved-waiting');
    if (!shown) throw new Error(`the phone never offered Enact on the approved removal ${voted.proposalId}`);
    await element(enact).tap();
    await soon(by.id('circle-governance-notice'), 30_000);
    await device.takeScreenshot('gova-05-enacted');
    let gone = false; let last = null;
    for (let i = 0; i < 24 && !gone; i += 1) {
      await new Promise((r) => setTimeout(r, 5000));
      peer.send({ do: 'my-circles' });
      last = await peer.next('my-circles', () => true, 30_000);
      gone = !last.holds;
    }
    if (!gone) throw new Error(`Bram's device still holds the circle after the phone enacted the removal: ${JSON.stringify(last)}`);
  });
});
