// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A CIRCLE'S ID IS MADE BY THE CREATE, never by a wizard. It once came from the NAME (two people who both called their
 * circle "Proeftuin" held one id, and a device that learned of both merged them), then from the founder's key at the
 * moment a wizard OPENED (the persona was chosen after, and a nonce waited between two calls). Now the agent's
 * createGroupV2 seam mints it from the facts of the creation, for the persona picked (foundingFacts.js `mintAtCreate`),
 * and answers it. This fails a create path that makes or takes an id of its own: the wizards, the quick create.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('fitness — no create path makes a circle id', () => {
  const root = path.resolve(__dirname, '../../src');
  const wizards = ['web/wizards/createGroupWizard.js', 'rn/wizards/createGroupWizardModal.js'];

  for (const rel of wizards) {
    it(`${rel} sets no id: the create answers it`, () => {
      const src = readFileSync(path.join(root, rel), 'utf8');
      expect(src, 'an id set in the wizard').not.toMatch(/state\.groupId\s*=|groupId:\s*(newFounder|derive|slugify|mint)/);
      expect(src, 'never from the name').not.toMatch(/groupId[^\n]*slugify\(/);
      expect(src, 'and offers no id field to type into').not.toMatch(/onChangeText=\{\(v\) => setState\(\(s\) => \(\{ \.\.\.s, groupId: v/);
    });
  }

  it('the quick create takes only a SYSTEM circle\'s pinned id; every other id is the create\'s', () => {
    const src = readFileSync(path.join(root, 'v2/circleCreate.js'), 'utf8');
    const sets = src.split('\n').filter((l) => /state\.groupId\s*=/.test(l));
    expect(sets, 'one place sets an id: the pinned system circle').toHaveLength(1);
    expect(sets[0]).toMatch(/typeof id === 'string' && id\.trim\(\)/);
  });
});
