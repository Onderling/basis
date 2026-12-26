/* global device, element, by, expect */
// The phone walks' shared moves: launch, poll for a screen, tap through the moment one RN modal closes as the next
// opens, and the first boot of a fresh install. One copy, so a fix to a flake lands in every walk.
const { mayWipe } = require('./wipeOk');

async function launch({ fresh = false } = {}) {
  // The app's network timers never let RN idle; launch with synchronization off (see circleDefault.test.js).
  await device.launchApp({ newInstance: true, delete: !!fresh, launchArgs: { detoxEnableSynchronization: 0 } });
  await device.disableSynchronization();
}

async function isVisible(matcher) {
  try { await expect(element(matcher)).toBeVisible(); return true; } catch { return false; }
}

/** Poll until visible — survives the moment one RN modal closes as the next opens (no window focus, Detox throws). */
async function soon(matcher, ms = 30_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (await isVisible(matcher)) return; await new Promise((r) => setTimeout(r, 400)); }
  // what the screen showed instead — a timeout without a picture sends the next reader guessing
  try { await device.takeScreenshot(`not-visible-${Date.now()}`); } catch { /* the device may be gone */ }
  throw new Error(`not visible within ${ms} ms: ${JSON.stringify(matcher)}`);
}

/** Tap once it is visible, retrying through the same moment without focus. */
async function tapSoon(matcher, ms = 30_000) {
  await soon(matcher, ms);
  for (let i = 0; i < 6; i += 1) {
    try { await element(matcher).tap(); return; } catch (err) { if (i === 5) throw err; await new Promise((r) => setTimeout(r, 500)); }
  }
}

/** Today's set-up cards sit in one closed strip: open it (a tap) before a card's button. */
async function openOnboardingStrip(ms = 30_000) {
  await tapSoon(by.id('onb-strip'), ms);
}

/** Wait for the first of several matchers; returns its index (-1 when none showed). */
async function firstOf(matchers, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    for (let i = 0; i < matchers.length; i += 1) if (await isVisible(matchers[i])) return i;
    await new Promise((r) => setTimeout(r, 300));
  }
  return -1;
}

/** A fresh install's first minutes: the welcome, then the recovery words once (a throwaway identity), until Today,
 *  the home tab, shows. The words do not always come first, so they are confirmed whenever they appear. */
async function firstBoot({ ms = 180_000 } = {}) {
  await soon(by.id('first-run-welcome'), 90_000);
  await element(by.id('first-run-start')).tap();
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await isVisible(by.id('mnemonic-create'))) await element(by.id('mnemonic-create-written')).tap();
    if (await isVisible(by.id('vandaag-day'))) return;   // Today, the home tab a launch lands on
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`first boot: no launcher within ${ms} ms`);
}

/** Back out to the launcher (its tab bar showing), so a test starts where the last one should have left the app —
 *  a failed test can leave it in a thread. Bounded, and only while the tab bar is gone, so it never leaves the app. */
async function backToLauncher(tries = 4) {
  for (let i = 0; i < tries && !(await isVisible(by.id('circle-tab-circles'))); i += 1) {
    await device.pressBack();
    await new Promise((r) => setTimeout(r, 1200));
  }
}

/** The person's own editor (the About-me panel), as a person opens it: the persona button opens the persona panel, and
 *  "Edit" beside the name (`mij-edit`) opens the editor. With several selves the panel has a tab per self: the general
 *  self's is picked first, so the editor is the general self's. */
async function openAboutMe() {
  await backToLauncher();
  await tapSoon(by.id('persona-button'), 20_000);
  await soon(by.id('persona-panel'), 15_000);
  if (await isVisible(by.id('persona-panel-tab-default'))) {
    await element(by.id('persona-panel-tab-default')).tap();
    await new Promise((r) => setTimeout(r, 600));
  }
  await tapSoon(by.id('mij-edit'), 15_000);
  await soon(by.id('circle-aboutme-panel'), 20_000);
}

/** A walk that deletes the app must never run on a person's phone: an emulator, or an agreed test device the run names
 *  in E2E_WIPE_OK (wipeOk.js: two locks; a phone not on the agreed list is refused whatever a run says). */
function emulatorOnly(name) {
  if (!mayWipe(device.id)) {
    throw new Error(`${name} refuses to run on ${device.id}: it deletes the app — an emulator, or an agreed test device named in E2E_WIPE_OK`);
  }
}

/**
 * Tap a button of the platform's own alert by its words. Android paints those buttons in capitals ("CONFIRM") and,
 * depending on the device, a text matcher sees either spelling; returns false when neither showed within `ms`.
 */
async function tapAlertButton(word, ms = 20_000) {
  const spellings = [by.text(word), by.text(word.toUpperCase())];
  const which = await firstOf(spellings, ms);
  if (which < 0) return false;
  await element(spellings[which]).tap();
  return true;
}

/**
 * The phone an `adb` call of a walk must name: ANDROID_SERIAL, else the device Detox drives (DETOX_ADB_NAME). With two
 * devices attached an adb call without -s is refused ("more than one device"); null only with neither set.
 */
const adbSerial = () => process.env.ANDROID_SERIAL || process.env.DETOX_ADB_NAME || null;

/**
 * A row of the Circles "+ Add" window (`new`: Make a circle, `join`: I have an invitation): in the empty list itself,
 * else behind the header's one "+ Add" (testID launcher-add).
 */
async function tapCircleAdd(id, ms = 30_000) {
  const row = by.id(`add-circles-${id}`);
  if (!(await isVisible(row))) await tapSoon(by.id('launcher-add'), ms);
  await tapSoon(row, ms);
}

module.exports = { tapCircleAdd, adbSerial, tapAlertButton, launch, isVisible, soon, tapSoon, firstOf, firstBoot, backToLauncher, emulatorOnly, openOnboardingStrip, openAboutMe };
