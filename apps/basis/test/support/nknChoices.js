/**
 * The person's NKN choices for a test agent (`opts.nknChoices`): the persona(s) named have NKN switched on "always".
 * A shell hands the sealed store (`sealedNknChoiceStore`); a test needs only its `read`.
 */
import { nknChoiceFrom } from '../../src/v2/nknSwitch.js';

export function nknAlwaysOn(...personaIds) {
  const ids = personaIds.length ? personaIds : ['default'];
  return { read: async () => Object.fromEntries(ids.map((id) => [id, { persona: nknChoiceFrom('always') }])) };
}
