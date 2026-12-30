// Circle settings-family screens on the phone.
//
// A launch lands on Today, the home tab. This verifies the availability screen end-to-end on device: it opens from
// the persona panel, a Switch toggles, and Save returns to the tab it was opened over (persisting through the
// AsyncStorage-backed store).
//
// The per-circle Settings screen carries a testID (circle-settings, reached via
// circle-detail-settings; the person's own rows are its circle-settings-own part) but needs a created circle to navigate
// into, so
// they're left to the real-device pass + the vitest-covered shared model.
//
// Runs against the RELEASE APK (embedded JS bundle).

const { launch, firstBoot, emulatorOnly, isVisible } = require('./support/ui');
describe('circle availability screen (M3)', () => {
  beforeAll(async () => {
    // Detox installs the app anew for each spec file, so a launch here is a first launch: the welcome, then Today.
    // The fresh install is said out loud (it deletes the app: an emulator, or a test phone named in E2E_WIPE_OK).
    emulatorOnly('circleScreens');
    await launch({ fresh: true });
    await firstBoot();
    // a launch lands on Today, the home tab
    await waitFor(element(by.id('vandaag-day'))).toBeVisible().withTimeout(60_000);
  });

  // Availability opens from the persona panel's row (it left Verbinding and Vandaag, 2026-11-20); its Save and its back
  // return to the tab the panel was opened over (Vandaag here).
  async function openAvailability() {
    await waitFor(element(by.id('circle-tab-screens'))).toBeVisible().withTimeout(10_000);
    await element(by.id('circle-tab-screens')).tap();
    // The panel slides in: a row tapped while it moves is lost (seen on the Samsung, the first open after a fresh
    // boot), so the open is tried again until the loaded form shows.
    for (let attempt = 1; ; attempt += 1) {
      if (!(await isVisible(by.id('persona-panel-availability')))) {
        await waitFor(element(by.id('persona-button'))).toBeVisible().withTimeout(15_000);
        await element(by.id('persona-button')).tap();
        await waitFor(element(by.id('persona-panel-availability'))).toBeVisible().withTimeout(15_000);
      }
      await new Promise((r) => setTimeout(r, 600));
      await element(by.id('persona-panel-availability')).tap();
      // The loading state carries the same `circle-availability` id — wait for the loaded form (its holiday switch).
      try { await waitFor(element(by.id('holiday-active'))).toBeVisible().withTimeout(attempt < 3 ? 6_000 : 15_000); return; } catch (e) {
        if (attempt >= 3) throw e;
      }
    }
  }

  it('opens Availability from the persona panel, toggles holiday, Saves back; the ring turns to away', async () => {
    await openAvailability();
    await element(by.id('holiday-active')).tap();
    await element(by.id('circle-availability-save')).tap();
    await waitFor(element(by.id('persona-button-ring-away'))).toBeVisible().withTimeout(10_000);
  });

  it('the Circles tab returns from Availability to the launcher', async () => {
    await openAvailability();
    await element(by.id('circle-tab-circles')).tap();
    await waitFor(element(by.id('circle-launcher')))
      .toBeVisible()
      .withTimeout(10_000);
  });
});
