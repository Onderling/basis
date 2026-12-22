/* global device, element, by, waitFor, expect */
// THE WAKE SWITCH SAYS WHAT THIS BUILD CAN (Fable 2026-12-22). Wake signals are on by default (docs/decisions.md
// 2026-07-31), and the phone build carries push (expo-notifications, since 2026-12-22): the switch in a circle's
// settings is ON and tappable, with the sentence that names Expo's and Google's push services, and never the
// "this version cannot" sentence of a build without push. Detox installs with every permission granted, so the
// first start's one notification question is answered before it is asked.
// Runs against the RELEASE APK; deletes the app, so emulator only (or a phone given for it).

const { launch, soon, tapSoon, firstBoot, backToLauncher, emulatorOnly } = require('./support/ui');
const { startPeer, joinByInvite } = require('./support/peer');

const CIRCLE_EN = require('../../basis/src/locales/circle.en.json');
let peer = null;
let ready = null;

describe('the wake switch on a phone build with push', () => {
  beforeAll(async () => {
    emulatorOnly('wakeSwitch');
    peer = await startPeer(['--circle', 'Wekker Kring']);
    ready = peer.ready;
    await launch({ fresh: true });
    await firstBoot();
  });

  afterAll(async () => {
    peer?.stop();
  });

  it("the phone joins Bram's circle", async () => {
    await joinByInvite({ invite: ready.invite, circleId: ready.circleId, shot: 'wake-01-join' });
  });

  it('in the circle settings, the switch is on and tappable, and names the push services', async () => {
    await backToLauncher();
    await tapSoon(by.id(`circle-tile-${ready.circleId}`), 30_000);
    await tapSoon(by.id('circle-detail-more'), 30_000);
    await soon(by.id('circle-detail-more-menu'), 10_000);
    await element(by.id('circle-detail-settings')).tap();
    await soon(by.id('circle-settings'), 20_000);
    // the wake switch is an "Advanced" setting (alphaSurface.js): the fold's button is low on the screen, and once
    // open the switch is drawn in the connection section ABOVE it, so the walk goes back to the top and looks down from there
    await waitFor(element(by.id('circle-settings-advanced'))).toBeVisible().whileElement(by.id('circle-settings-scroll')).scroll(300, 'down');
    // a tap while the scroll still settles only stops it: tap until the fold says it is open
    const open = by.text(`▾ ${CIRCLE_EN.settings.advanced.text}`);
    for (let i = 0; i < 3; i += 1) {
      await element(by.id('circle-settings-advanced')).tap();
      try { await waitFor(element(open)).toExist().withTimeout(2_000); break; } catch { /* not open yet: tap again */ }
    }
    await expect(element(open)).toExist();
    await element(by.id('circle-settings-scroll')).scrollTo('top');
    await waitFor(element(by.id('control-wake-nudges'))).toBeVisible().whileElement(by.id('circle-settings-scroll')).scroll(200, 'down');
    await expect(element(by.id('control-wake-nudges-disabled'))).not.toExist();
    await expect(element(by.id('control-wake-nudges-switch'))).toHaveToggleValue(true);
    await expect(element(by.text(CIRCLE_EN.settings.wakeNudges_hint.text))).toExist();
    await expect(element(by.text(CIRCLE_EN.settings.wakeNudges_not_built.text))).not.toExist();
    await device.takeScreenshot('wake-02-on');
    // tappable: off is off at once (it forgets the token at the relay)
    await element(by.id('control-wake-nudges-switch')).tap();
    // waitFor has no toggle matcher: look again for up to ~10 s
    for (let i = 0; ; i += 1) {
      try { await expect(element(by.id('control-wake-nudges-switch'))).toHaveToggleValue(false); break; }
      catch (err) { if (i >= 20) throw err; await new Promise((r) => setTimeout(r, 500)); }
    }
    await device.takeScreenshot('wake-03-off');
  });
});
