/* global device, element, by, waitFor */
// THE INTRODUCTION ON THE PHONE: Today's "New to Basis?" card → "Read more" opens the introduction cards, one per screen;
// "Next" turns the page, the last card's button leaves for Today, and the card has gone from Today. Web twin:
// apps/basis/test-browser/intro-deck.spec.js. Release APK, an emulator or an agreed test device (E2E_WIPE_OK).

const { launch, soon, tapSoon, firstBoot, emulatorOnly, openOnboardingStrip } = require('./support/ui');

const { execFileSync } = require('child_process');
const path = require('path');
const { pathToFileURL } = require('url');
// the cards as the app has them (apps/basis/src/v2/introDeck.js), read in a node process of its own: Detox's Jest
// refuses a dynamic import of an ES module, and a copy here fell behind once (seven names after "look" was added)
const CARDS = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
  `import { INTRO_CARDS } from ${JSON.stringify(pathToFileURL(path.join(__dirname, '../../basis/src/v2/introDeck.js')).href)};`
  + ' process.stdout.write(JSON.stringify(INTRO_CARDS));'], { encoding: 'utf8' }));

describe('the introduction on the phone', () => {
  beforeAll(async () => {
    emulatorOnly('introDeck');
    await launch({ fresh: true });
    await firstBoot();
  });

  it('"Read more" opens the cards in order; the last button leaves for Today and the card is gone', async () => {
    await tapSoon(by.id('circle-tab-screens'));
    await openOnboardingStrip();   // the set-up cards sit in one closed strip at the top of Today
    // the intro card sits below the other set-up cards: Today is scrolled until its button is in view
    await soon(by.id('vandaag-scroll'), 30_000);
    await waitFor(element(by.id('onb-intro-more'))).toBeVisible().whileElement(by.id('vandaag-scroll')).scroll(300, 'down');
    await tapSoon(by.id('onb-intro-more'));
    for (const [i, id] of CARDS.entries()) {
      await soon(by.id(`intro-deck-card-${id}`), 10_000);
      await device.takeScreenshot(`intro-${i + 1}-${id}`);
      await tapSoon(by.id('intro-deck-next'));
    }
    await waitFor(element(by.id('intro-deck'))).not.toExist().withTimeout(10_000);
    await waitFor(element(by.id('onb-card-intro'))).not.toExist().withTimeout(15_000);
    await device.takeScreenshot('intro-done-today');
  });
});
