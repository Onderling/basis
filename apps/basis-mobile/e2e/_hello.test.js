// Detox sanity check (D-0 sanity). Minimal — just proves
// that the build-test-launch loop works.  If this fails, the
// problem isn't in our test logic.
//
// Runs against the RELEASE APK (embedded JS bundle, no
// expo-dev-launcher).  Metro doesn't need to be running.

const { launch, firstBoot, emulatorOnly } = require('./support/ui');
describe('Detox sanity', () => {
  beforeAll(async () => {
    // Detox installs the app anew for each spec file, so a launch here is a first launch: the welcome, then Today.
    // The fresh install is said out loud (it deletes the app: an emulator, or a test phone named in E2E_WIPE_OK).
    emulatorOnly('_hello');
    await launch({ fresh: true });
    await firstBoot();
  });

  it('app launches and Today (the home tab) is visible', async () => {
    await waitFor(element(by.id('vandaag-day'))).toBeVisible().withTimeout(60_000);
  });
});
