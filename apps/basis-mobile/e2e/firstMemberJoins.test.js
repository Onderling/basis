/* global device, element, by */
// A NEW CIRCLE'S FIRST MEMBER, ON THE PHONE. On two phones (2026-12-21) a circle made right after a start could not admit
// its first member: the founder answered the redeem with "no code for … on this device", and the joiner was dropped back
// at Join with no word. Not reproduced since; this walks the founder's steps as they were then, so a return of it is seen:
// the app is stopped and started with its data kept, the first circle after the start is made, its invite card closed and
// opened again from the circle's menu, and Bram (e2e/support/relayPeer.mjs) redeems the link from that second card.
// Deletes the app; Samsung or emulator only.

const { launch, isVisible, soon, tapSoon, firstOf, firstBoot, backToLauncher, emulatorOnly } = require('./support/ui');
const { startPeer } = require('./support/peer');

let peer = null;
/** Make a circle by the wizard; answers the relay question with the peer's relay if it comes. Returns the invite link. */
async function makeCircle(name) {
  await backToLauncher();
  let wizard = false;
  for (let i = 0; i < 5 && !wizard; i += 1) {
    await tapSoon(by.id('circle-tab-circles'), 30_000);
    await tapSoon(by.id('launcher-new'), 30_000);
    wizard = (await firstOf([by.id('create-group-wizard')], 8_000)) === 0;
  }
  if (!wizard) throw new Error('Make a circle never opened the wizard');
  if (await isVisible(by.id('wizard-radio-household'))) await element(by.id('wizard-radio-household')).tap();
  await element(by.id('create-group-name')).typeText(name);
  await device.pressBack();
  if (await isVisible(by.id('wizard-handle'))) await element(by.id('wizard-handle')).replaceText('anna');
  await new Promise((r) => setTimeout(r, 800));
  await tapSoon(by.id('wizard-radio-household'), 20_000);
  for (let i = 0; i < 6; i += 1) {
    if (await isVisible(by.id('create-group-create'))) break;
    await element(by.id('create-group-next')).tap();
    await new Promise((r) => setTimeout(r, 600));
  }
  await element(by.id('create-group-create')).tap();
  const first = await firstOf([by.id('relay-question'), by.id('invite-link')], 90_000);
  if (first === 0) {
    await element(by.id('relay-question-input')).replaceText(peer.ready.relayUrl);
    for (let i = 0; i < 4 && await isVisible(by.id('relay-question-save')); i += 1) {
      try { await element(by.id('relay-question-save')).tap(); } catch { /* the sheet moved */ }
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  await soon(by.id('invite-link'), 90_000);
  const link = String((await element(by.id('invite-link')).getAttributes())?.text ?? '').trim();
  if (!link.startsWith('onderling-')) throw new Error(`the invite card's link reads ${JSON.stringify(link)}`);
  await tapSoon(by.id('invite-close'));
  return link;
}

describe('a new circle on the phone admits its first member', () => {
  beforeAll(async () => {
    emulatorOnly('firstMemberJoins');
    peer = await startPeer(['--join', '--handle', 'bram']);
    await launch({ fresh: true });
    await firstBoot();
  });
  afterAll(async () => {
    peer?.stop();
  });

  it('after a restart, the first circle made, its invite opened again from the menu: Bram joins from that link', async () => {
    await makeCircle(`Eerste ${Date.now().toString(36)}`);
    console.log(`[walk] ${new Date().toISOString()} force-stop and start, the data kept`);
    await launch({ fresh: false });
    await new Promise((r) => setTimeout(r, 5000));
    const name = `Tweede ${Date.now().toString(36)}`;
    await makeCircle(name);   // closes the wizard's own invite
    await device.takeScreenshot('again-01-made');
    await backToLauncher();
    await tapSoon(by.text(name), 30_000);
    await tapSoon(by.id('circle-detail-more'), 30_000);
    await soon(by.id('circle-detail-more-menu'), 10_000);
    await element(by.id('circle-detail-invite')).tap();
    await soon(by.id('invite-link'), 60_000);
    const link = String((await element(by.id('invite-link')).getAttributes())?.text ?? '').trim();
    console.log(`[walk] ${new Date().toISOString()} second invite screen; Bram redeems its link`);
    peer.send({ do: 'join', invite: link });
    const joined = await peer.next('joined', () => true, 150_000);
    console.log(`[walk] ${new Date().toISOString()} Bram: ${JSON.stringify(joined)}`);
    await device.takeScreenshot('again-02-after');
    if (!joined.ok) throw new Error(`Bram could not join from the second invite screen: ${joined.error}`);
  });
});
