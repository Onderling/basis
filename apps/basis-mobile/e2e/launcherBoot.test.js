/* global device, element, by, waitFor, expect */
const { mayWipe } = require('./support/wipeOk');
// The launcher's boot, restart and composer, pinned on an emulator — the three checks the classic chat shell's specs
// made (cold boot, restart survival, a slash command's round trip), driven where a person now is: the circle launcher
// and a circle's composer.
//
//   1. A fresh install boots to the app: the first-run welcome, the recovery words once, then Today (the home tab) —
//      and never the boot-failed state.
//   2. A restart lands on Today straight away: no welcome, no recovery words (the identity survived).
//   3. A slash command typed into a thread's composer does what it says: `/settings` opens the settings. The help bot
//      is a contact (Contacts holds its row, the launcher has no help tile), so its thread is where a fresh install
//      has a composer.
//
// Runs against the RELEASE APK (embedded JS bundle), like the rest of this suite.

const HOME = 'vandaag-day';                  // Today, the home tab a launch lands on
const HELP_BOT = 'urn:onderling:bot';        // the help row's contact (apps/basis/src/v2/helpCircle.js)

async function launch({ fresh }) {
  // The app's network timers never let RN idle; launch with synchronization off (see circleDefault.test.js).
  await device.launchApp({ newInstance: true, delete: !!fresh, launchArgs: { detoxEnableSynchronization: 0 } });
  await device.disableSynchronization();
}

async function isVisible(matcher) {
  try { await expect(element(matcher)).toBeVisible(); return true; } catch { return false; }
}

describe('the launcher boots, survives a restart, and its composer takes a slash command', () => {
  beforeAll(async () => {
    // This spec DELETES the app (a fresh install): emulator only, refused before the device is touched.
    if (!mayWipe(device.id)) {
      throw new Error(`launcherBoot refuses to run on ${device.id}: it deletes the app — an emulator, or the test phone named in E2E_WIPE_OK`);
    }
  });

  it('a fresh install boots to Today', async () => {
    await launch({ fresh: true });
    await waitFor(element(by.id('first-run-welcome'))).toBeVisible().withTimeout(90_000);
    await element(by.id('first-run-start')).tap();
    // the recovery words come once, not always first (see walkFixes20261008.test.js): confirm them whenever they show
    const until = Date.now() + 180_000;
    let home = false;
    while (Date.now() < until && !home) {
      if (await isVisible(by.id('launcher-boot-failed'))) throw new Error('first boot: the launcher says the boot failed');
      if (await isVisible(by.id('mnemonic-create'))) await element(by.id('mnemonic-create-written')).tap();
      home = await isVisible(by.id(HOME));
      if (!home) await new Promise((r) => setTimeout(r, 500));
    }
    if (!home) throw new Error('first boot: Today never showed (180 s)');
  }, 300_000);

  it('a restart lands on Today — no welcome, no recovery words', async () => {
    await launch({ fresh: false });
    const until = Date.now() + 90_000;
    let home = false;
    while (Date.now() < until && !home) {
      if (await isVisible(by.id('first-run-welcome'))) throw new Error('restart: the first-run welcome came back');
      if (await isVisible(by.id('mnemonic-create'))) throw new Error('restart: the recovery words came back');
      if (await isVisible(by.id('launcher-boot-failed'))) throw new Error('restart: the launcher says the boot failed');
      home = await isVisible(by.id(HOME));
      if (!home) await new Promise((r) => setTimeout(r, 250));
    }
    if (!home) throw new Error('restart: Today never showed (90 s)');
  }, 180_000);

  it("a thread's composer takes a slash command: /settings opens the settings", async () => {
    await element(by.id('circle-tab-contacten')).tap();
    await waitFor(element(by.id(`contact-row-${HELP_BOT}`))).toBeVisible().withTimeout(30_000);
    await element(by.id(`contact-row-${HELP_BOT}`)).tap();
    await waitFor(element(by.id('circle-detail-composer-input'))).toBeVisible().withTimeout(30_000);
    await element(by.id('circle-detail-composer-input')).replaceText('/settings');
    // the composer re-renders with its suggestion first: a send tapped before that lands on the old, empty state
    await waitFor(element(by.text('/settings').withAncestor(by.id('circle-detail-composer')))).toExist().withTimeout(5_000);
    await new Promise((r) => setTimeout(r, 800));
    await element(by.id('circle-detail-composer-send')).tap();
    // a built-in, not the bot: the settings screen opens (its back control is on screen)
    await waitFor(element(by.id('circle-settings-back'))).toBeVisible().withTimeout(15_000);
    await expect(element(by.text('Render Error'))).not.toExist();
  });
});
