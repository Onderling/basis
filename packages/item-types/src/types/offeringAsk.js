/**
 * `offering-ask` type — a question a member of one of my circles put to me about something I offer there. One row per
 * question, in the own-devices scope of the self it is for (sealed, carried between the person's own devices), never
 * in a circle: a circle's store syncs to every member, which would show all of them who asked whom.
 *
 * What the person does with it is state ON this row: open, accepted, answered (with the answer's words) or declined;
 * a question I asked can also come back `undelivered` (the other side's door could not let it on).
 * Nothing about it is written to the circle: no task, no post, no field on the roster.
 *
 * A question I put to someone else is the same row with `to`: the address in that circle it was sent to. Its state is
 * what they answered (a decline is never told, so it stays open).
 *
 * `from` is the asker's identity as this device knows them; `circleId` the circle the offering is shown in;
 * `offering` the offering's key (the first characters of its text); `askId` the asker's own id for the question, so a
 * repeat of one question is one row on every device of mine.
 */

import { BASE_PROPERTIES, BASE_REQUIRED, NAMESPACE } from '../baseSchema.js';

/** The states a question can be in. */
export const OFFERING_ASK_STATES = Object.freeze(['open', 'accepted', 'answered', 'declined', 'undelivered']);

export const OFFERING_ASK_SCHEMA = {
  iri:         `${NAMESPACE}OfferingAsk`,
  description: 'A question a circle member put to me about something I offer, with my answer as its state (own-devices scope only).',
  type:        'object',
  required:    [...BASE_REQUIRED, 'self', 'from', 'circleId', 'offering', 'askId', 'state'],
  properties: {
    ...BASE_PROPERTIES,
    type:      { const: 'offering-ask' },
    self:      { type: 'string', minLength: 1 },
    from:      { type: 'string', minLength: 1 },
    to:        { type: 'string', minLength: 1 },
    circleId:  { type: 'string', minLength: 1 },
    offering:  { type: 'string', minLength: 1 },
    askId:     { type: 'string', minLength: 1 },
    text:      { type: 'string' },
    askedAt:   { type: 'number' },
    state:     { enum: [...OFFERING_ASK_STATES] },
    answer:    { type: 'string' },
    decidedAt: { type: 'number' },
  },
};
