// @reads-source: the two shells' cards are checked as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A DECISION CARD SAYS WHAT IS DECIDED AND WHERE THE COUNT STANDS (phone walk 2026-11-27). A settings change read only
 * "Change setting", open and settled alike: the card now names what changes, with the settings screen's own words. The
 * count read "1 of 2 needed", then "2 of 2 needed" once decided: the shared view now picks one line per state, and a
 * proposal that can no longer pass never reads "votes needed".
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { subjectLabelerFor, tallyLineOf } from '../../src/v2/governanceView.js';
import { policyChangeLines, policyChangeText, policyPatchBetween } from '../../src/v2/policyChangeWords.js';

const words = {
  'circle.settings.feat.lists': 'Lists',
  'circle.settings.change_on': '{{what}} on',
  'circle.settings.change_other': 'and {{n}} more',
  'circle.governance.other_settings': '{{n}} other settings',
  'circle.governance.other_settings_one': '1 other setting',
  'circle.settings.change_set': '{{what}}: {{to}}',
  'circle.settings.change_who': 'Who decides “{{what}}”: {{to}}',
  'circle.settings.conversationKinds': 'What the conversation contains',
  'circle.settings.kinds_none': 'nothing',
  'circle.conversationKinds.chat-message': 'Chat',
  'circle.conversationKinds.ask': 'Questions',
  'circle.governance.action.changePolicy': 'Change setting',
  'circle.governance.action.removeMember': 'Remove member',
  'circle.governance.class.any_admin': 'an admin decides',
  'circle.governance.class.admin_quorum': 'admin majority',
  'circle.governance.class.member_vote': 'member vote',
};
const t = (k, p = {}) => String(words[k] ?? k).replace(/\{\{(\w+)\}\}/g, (_, n) => String(p[n] ?? ''));

describe('a decision card says what is decided', () => {
  it('a settings change names what changes, never an object', () => {
    const label = subjectLabelerFor([], t);
    expect(label({ features: { lists: true } }, 'changePolicy')).toBe('Lists on');
    expect(label({ somethingNew: 1, another: 2, third: 3 }, 'changePolicy'), 'nothing it can name').toBe('3 other settings');
    expect(label({ somethingNew: 1 }, 'changePolicy'), 'one it cannot name: the singular').toBe('1 other setting');
    expect(label({ features: { lists: true } }, 'changePolicy')).not.toMatch(/object/);
  });

  // phone walk 2026-12-11: a who-decides change and a conversation-kind switch both read "1 other setting"
  it('a who-decides change names the action and who decides it now, in the governance screen\'s words', () => {
    const label = subjectLabelerFor([], t);
    expect(label({ governance: { changePolicy: 'member-vote' } }, 'changePolicy')).toBe('Who decides “Change setting”: member vote');
    expect(label({ governance: { removeMember: 'admin-quorum', changePolicy: 'any-admin' } }, 'changePolicy'))
      .toBe('Who decides “Remove member”: admin majority, Who decides “Change setting”: an admin decides');
    expect(label({ governance: { changePolicy: 'no-such-class' } }, 'changePolicy'), 'a class it cannot name is counted').toBe('1 other setting');
  });
  it('a conversation-kind switch names what the conversation contains now', () => {
    const label = subjectLabelerFor([], t);
    expect(label({ conversationKinds: ['chat-message', 'ask'] }, 'changePolicy')).toBe('What the conversation contains: Chat, Questions');
    expect(label({ conversationKinds: [] }, 'changePolicy')).toBe('What the conversation contains: nothing');
  });
  it('"Nieuw voor jou" reads the same words: the patch between two versions keeps only the action that changed', () => {
    const lines = policyChangeLines(policyPatchBetween(
      { governance: { removeMember: 'any-admin', changePolicy: 'any-admin' } },
      { governance: { removeMember: 'any-admin', changePolicy: 'member-vote' } },
    ));
    expect(policyChangeText(lines, t)).toBe('Who decides “Change setting”: member vote');
  });
});

describe('the words the describer reads exist in both languages', () => {
  it('the who-decides line and the empty conversation', () => {
    for (const lang of ['en', 'nl']) {
      const s = JSON.parse(readFileSync(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url), 'utf8')).settings;
      for (const k of ['change_who', 'kinds_none']) expect(s[k]?.text, `${lang}: settings.${k}`).toEqual(expect.any(String));
    }
  });
});

describe('the count, by state', () => {
  it('open and still able to pass: the votes needed', () => {
    expect(tallyLineOf({ status: 'pending', closed: false, tally: { yes: 1, no: 0, need: 2, of: 3 } }))
      .toEqual({ key: 'circle.governance.tally', params: { yes: 1, need: 2, of: 3 } });
  });
  it('enough votes: never "needed"', () => {
    expect(tallyLineOf({ status: 'approved', closed: false, tally: { yes: 2, no: 0, need: 2, of: 3 } }))
      .toEqual({ key: 'circle.governance.tally_enough', params: { yes: 2, need: 2 } });
  });
  it('rejected, closed, or no longer able to pass: for and against, never "needed"', () => {
    const fin = { key: 'circle.governance.tally_final', params: { yes: 1, no: 2 } };
    expect(tallyLineOf({ status: 'rejected', closed: true, tally: { yes: 1, no: 2, need: 2, of: 3 } })).toEqual(fin);
    expect(tallyLineOf({ status: 'pending', closed: true, tally: { yes: 1, no: 2, need: 2, of: 3 } })).toEqual(fin);
    // three voters, two against: the one left cannot reach two
    expect(tallyLineOf({ status: 'pending', closed: false, tally: { yes: 1, no: 2, need: 2, of: 3 } }), 'can no longer pass').toEqual(fin);
  });
  it('no tally, no line', () => { expect(tallyLineOf({ status: 'pending', tally: null })).toBe(null); });

  it('both shells say the view\'s line, not a key of their own; the words exist in both languages', () => {
    const web = readFileSync(new URL('../../web/v2/circleGovernancePanel.js', import.meta.url), 'utf8');
    const phone = readFileSync(new URL('../../../basis-mobile/src/screens/v2/CircleGovernanceScreen.js', import.meta.url), 'utf8');
    for (const [name, src] of [['web', web], ['phone', phone]]) {
      expect(src, `${name} still words the count itself`).not.toMatch(/'circle\.governance\.tally'/);
      expect(src, `${name} does not say the view's line`).toMatch(/row\.tallyLine/);
    }
    for (const lang of ['en', 'nl']) {
      const g = JSON.parse(readFileSync(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url), 'utf8')).governance;
      for (const k of ['tally', 'tally_enough', 'tally_final', 'other_settings', 'other_settings_one']) expect(g[k]?.text, `${lang}: ${k}`).toEqual(expect.any(String));
      expect(g.tally.text, lang).toMatch(/\{\{need\}\}/);
      expect(g.tally_final.text, `${lang}: the final line says "needed"`).not.toMatch(/needed|nodig/);
    }
  });
});
