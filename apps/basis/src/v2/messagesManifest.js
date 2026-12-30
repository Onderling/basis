/**
 * messages — the manifest for saying a line somewhere from the person's own "+": in a circle, to a person or to a bot
 * (./passLine.js). Plumbing, like the parameter register: no item types and no nouns, one op. What the line then is (a
 * chat statement, a contact turn) is declared where it is kept.
 */
import { PASS_LINE_APP, PASS_LINE_OP } from './passLine.js';

/** @type {import('@onderling/app-manifest').__types__} */
export const messagesManifest = {
  app:         PASS_LINE_APP,
  itemTypes:   [],
  hosts:       [],
  domainVerbs: { 'pass-line': 'write' },
  nouns:       {},
  operations: [
    {
      // Offered in the own place only, always as a card. The widest it writes is a circle's chat: it weighs as that.
      id:     PASS_LINE_OP,
      verb:   'pass-line',
      scopes: ['own'],
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'text', kind: 'string', required: true },
        { name: 'to',   kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/stuur', body: 'argline' },
        chat:  { reply: 'text', hint: 'Send a message to a circle, a person or a bot. text: the message in the person\'s own words, nothing added. to: the name as the person said it; leave it out when they said only "the circle". The person sees the message and presses send: never say it was sent.' },
      },
    },
  ],
};

export default messagesManifest;
