// The landing surface: a cold launch opens Today, the home tab, and the Circles tab holds the circle launcher.
// (The launcher was the landing screen until Today became the home tab.)
//
// Runs against the RELEASE APK (embedded JS bundle).

const { launch, firstBoot, emulatorOnly } = require('./support/ui');
describe('a cold launch lands on Today; the launcher is one tab away', () => {
  beforeAll(async () => {
    // Detox installs the app anew for each spec file, so a launch here is a first launch: the welcome, then Today.
    // The fresh install is said out loud (it deletes the app: an emulator, or a test phone named in E2E_WIPE_OK).
    emulatorOnly('circleDefault');
    await launch({ fresh: true });
    await firstBoot();
  });

  it('cold launch lands on Today', async () => {
    await waitFor(element(by.id('vandaag-day'))).toBeVisible().withTimeout(60_000);
  });

  it('the Circles tab shows the circle launcher', async () => {
    await element(by.id('circle-tab-circles')).tap();
    await waitFor(element(by.id('circle-launcher'))).toBeVisible().withTimeout(30_000);
  });
});
