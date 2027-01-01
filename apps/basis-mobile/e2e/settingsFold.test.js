/* global element, by, waitFor, expect */
// THE "ADVANCED" FOLD IN CIRCLE SETTINGS FOLDS WHAT IT HOLDS (the groups of circleSettingsLayout.js), as the web's
// <details> does. Before 2026-12-22 the phone drew the advanced policy axes (reveal policy, deciding time, …) below
// the fold's button whether or not it was open. The pin on the source: test/settingsAdvancedFolds.test.js.
// Runs against the RELEASE APK; deletes the app, so emulator only (or a phone given for it).

const { launch, soon, tapSoon, firstBoot, backToLauncher, emulatorOnly } = require('./support/ui');
const { startPeer, joinByInvite } = require('./support/peer');

const CIRCLE_EN = require('../../basis/src/locales/circle.en.json');
const ADVANCED_OPTION = 'opt-pairwise';   // the reveal policy's first option: an advanced axis
let peer = null;
let ready = null;

describe('the Advanced fold in Circle settings', () => {
  beforeAll(async () => {
    emulatorOnly('settingsFold');
    peer = await startPeer(['--circle', 'Vouw Kring']);
    ready = peer.ready;
    await launch({ fresh: true });
    await firstBoot();
  });

  afterAll(async () => {
    peer?.stop();
  });

  it("the phone joins Bram's circle", async () => {
    await joinByInvite({ invite: ready.invite, circleId: ready.circleId, shot: 'fold-01-join' });
  });

  it('closed, the fold hides the advanced axes; open, it shows them', async () => {
    await backToLauncher();
    await tapSoon(by.id(`circle-tile-${ready.circleId}`), 30_000);
    await tapSoon(by.id('circle-detail-more'), 30_000);
    await soon(by.id('circle-detail-more-menu'), 10_000);
    await element(by.id('circle-detail-settings')).tap();
    await soon(by.id('circle-settings'), 20_000);
    await waitFor(element(by.id('circle-settings-advanced'))).toBeVisible().whileElement(by.id('circle-settings-scroll')).scroll(300, 'down');
    await expect(element(by.id(ADVANCED_OPTION))).not.toExist();
    // a tap while the scroll still settles only stops it: tap until the fold says it is open
    const open = by.text(`▾ ${CIRCLE_EN.settings.advanced.text}`);
    for (let i = 0; i < 3; i += 1) {
      await element(by.id('circle-settings-advanced')).tap();
      try { await waitFor(element(open)).toExist().withTimeout(2_000); break; } catch { /* not open yet: tap again */ }
    }
    await waitFor(element(by.id(ADVANCED_OPTION))).toBeVisible().whileElement(by.id('circle-settings-scroll')).scroll(300, 'down');
  });
});
