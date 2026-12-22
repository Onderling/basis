/* global element, by, waitFor, device */
// NEARBY HAS ONE DOOR TO ITS MENU: the state line at the top. There is no gear on Nearby (the one gear on the screen is
// the global Settings); the line ends in a word that reads as a door, and a tap on it opens the Nearby menu, a second
// tap closes it. Web twin: apps/basis/test-browser/nearby-tabs.spec.js. Release APK, an emulator or an agreed test device
// (E2E_WIPE_OK).

const { launch, soon, tapSoon, firstBoot, emulatorOnly } = require('./support/ui');

describe('Nearby: the state line is the door', () => {
  beforeAll(async () => {
    emulatorOnly('nearbyOneDoor');
    await launch({ fresh: true });
    await firstBoot();
  });

  it('no gear; the line opens and closes the Nearby menu', async () => {
    await tapSoon(by.id('circle-tab-nearby'));
    // the first time the wizard is the page: "just look" leaves it without becoming visible
    await soon(by.id('nearby-wizard-step1'), 30_000);
    await device.takeScreenshot('nearby-1-wizard');
    await tapSoon(by.id('nearby-wizard-look'));
    await waitFor(element(by.id('nearby-wizard-step1'))).not.toExist().withTimeout(10_000);

    await waitFor(element(by.id('nearby-gear'))).not.toExist().withTimeout(5_000);
    const line = by.id(/nearby-visibility-.*/);   // Detox matches the WHOLE id on Android
    await soon(line, 15_000);
    await device.takeScreenshot('nearby-2-state-line');
    await tapSoon(line);
    await soon(by.id('nearby-menu'), 10_000);
    await device.takeScreenshot('nearby-3-menu-open');
    await tapSoon(by.id('nearby-menu-close'));
    await waitFor(element(by.id('nearby-menu'))).not.toExist().withTimeout(10_000);
  });
});
