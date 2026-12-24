/* global device, element, by */
// Make a circle on the phone by the wizard, as a person does. Answers the relay question with `relayUrl` when it comes
// (a test peer's relay). Returns the invite link the card shows, and closes the card.

const { isVisible, soon, tapSoon, firstOf, backToLauncher } = require('./ui');

/**
 * The open create wizard, filled as a person fills it, up to its Create button: a Household with this name and handle.
 * One copy for every walk that makes a circle (firstFiveMinutes had its own, without the second tap on the kind, and
 * stopped at a grey Review when the keyboard closing swallowed the first).
 */
async function fillCreateWizard(name, { handle = 'anna' } = {}) {
  if (await isVisible(by.id('wizard-radio-household'))) await element(by.id('wizard-radio-household')).tap();
  await element(by.id('create-group-name')).typeText(name);
  await device.pressBack();
  if (await isVisible(by.id('wizard-handle'))) await element(by.id('wizard-handle')).replaceText(handle);
  await new Promise((r) => setTimeout(r, 800));
  // the kind radio again: the keyboard closing can swallow the first tap
  await tapSoon(by.id('wizard-radio-household'), 20_000);
  for (let i = 0; i < 6; i += 1) {
    if (await isVisible(by.id('create-group-create'))) break;
    await element(by.id('create-group-next')).tap();
    await new Promise((r) => setTimeout(r, 600));
  }
}

async function makeCircle(name, { relayUrl = null, handle = 'anna' } = {}) {
  await backToLauncher();
  let wizard = false;
  for (let i = 0; i < 5 && !wizard; i += 1) {
    await tapSoon(by.id('circle-tab-circles'), 30_000);
    await tapSoon(by.id('launcher-new'), 30_000);
    wizard = (await firstOf([by.id('create-group-wizard')], 8_000)) === 0;
  }
  if (!wizard) throw new Error('Make a circle never opened the wizard');
  await fillCreateWizard(name, { handle });
  await element(by.id('create-group-create')).tap();
  await answerRelayQuestion(relayUrl);
  await soon(by.id('invite-link'), 90_000);
  const link = String((await element(by.id('invite-link')).getAttributes())?.text ?? '').trim();
  if (!link.startsWith('onderling-')) throw new Error(`the invite card's link reads ${JSON.stringify(link)}`);
  await tapSoon(by.id('invite-close'));
  return link;
}

/**
 * Create was tapped: the relay question comes first on a device that knows no relay, else the invite card. One Save tap
 * is sometimes lost while the sheet still moves (the Samsung, 2026-12-22: the address filled in, the sheet still up), so
 * Save is tapped again until the sheet is gone.
 */
async function answerRelayQuestion(relayUrl, ms = 90_000, { beforeSave } = {}) {
  const first = await firstOf([by.id('relay-question'), by.id('invite-link')], ms);
  if (first !== 0) return;
  if (!relayUrl) throw new Error('the wizard asked for a relay and the walk named none');
  await element(by.id('relay-question-input')).replaceText(relayUrl);
  if (beforeSave) await beforeSave();
  for (let i = 0; i < 4 && await isVisible(by.id('relay-question-save')); i += 1) {
    try { await element(by.id('relay-question-save')).tap(); } catch { /* the sheet moved */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

module.exports = { makeCircle, fillCreateWizard, answerRelayQuestion };
