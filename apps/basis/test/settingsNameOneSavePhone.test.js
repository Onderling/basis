// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE PHONE SETTINGS WIZARD SAVES "YOUR NAME" AS ONE FIELD, through the same shared save as web's wizard, the person's
 * own editor and Today's name card (`saveYourName`): a bot's name refused with the reason, a half-save said as partly
 * saved, the answer in the shared words (`nameCardWords`). It had two fields with a Save each (the handle, the display
 * name) and showed the raw error. `src/rn/**` cannot render under vitest, so the wizard is pinned as source text (as
 * settingsWizardRelayThroughWaist.test.js does); the save's behaviour is proven in settingsNameOneSave.dom.test.js.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/rn/wizards/settingsWizardModal.js', import.meta.url), 'utf8');

describe('the phone settings wizard: "Your name", one field', () => {
  it('saves through the shared one-name save and says its answer in the shared words', () => {
    expect(src).toMatch(/saveYourName\(nameInput, \{ callSkill, profile: state\.profile \}\)/);
    expect(src).toMatch(/flash\(nameCardWords\(r, t\)\)/);
    expect(src).toMatch(/setNameInput\(yourNameOf\(next\.profile\)\)/);
  });
  it('has no second name field and writes neither fact itself', () => {
    expect(src).not.toMatch(/saveHandle|saveDisplayName|setMyHandle|setMyDisplayName|handleInput|displayInput/);
    expect(src).not.toMatch(/'circle\.wizard\.settings\.(handle|display_name)'/);
  });
});
