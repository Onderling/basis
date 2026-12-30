/**
 * AN ANSWER FROM SOMEONE I INVITED LANDS ON MY OWN CALENDAR. A person's calendar is their own store, which keeps only
 * what that person writes; a peer's answer used to be written AS the peer there and was refused (not this self), so it
 * never showed. It is kept as an item of the appointment, written as me, naming the peer who answered: the sender the
 * wire names, checked against the people the appointment invites. Booted real agent; the shared inbound table, as the
 * phone composes it.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode } from '../support/pairRealAgents.js';
import { buildInboundWiring } from '../../src/v2/inboundWiring.js';

const QUIET = { info() {}, warn() {}, error() {}, debug() {} };
const SOON = () => new Date(Date.now() + 86_400_000).toISOString();
const GUEST = 'a'.repeat(64);
const OTHER = 'c'.repeat(64);

describe('an answer from someone I invited lands on my own calendar', () => {
  let node = null;
  afterAll(async () => { await node?.agent?.stop?.(); });

  it('the invitee\'s accept shows on my appointment; someone I did not invite still changes nothing', async () => {
    node = await bootRealAgentNode('host', { contactChannel: true });
    const callSkill = (app, op, args) => node.agent.callSkill(app, op, args);
    const { handlers } = buildInboundWiring({
      agent: node.agent, callSkill, logger: QUIET,
      contactChannel: { subtypes: { out: 'contact-msg', in: 'contact-reply' }, replyHandler: () => () => {}, messageHandler: () => () => {}, knownSender: () => true },
      calendar: { addMainBubble: () => {} },
    });
    const added = await callSkill('calendar', 'addEvent', { title: 'Borrel', when: SOON(), 'attendees-addr': GUEST });
    const id = added?.itemId ?? added?.id;
    expect(id, JSON.stringify(added)).toBeTruthy();
    const rsvpOf = async () => (await callSkill('calendar', 'getEventSnapshot', { id }))?.event?.rsvp ?? {};

    await handlers['calendar-rsvp'](GUEST, { eventId: id, response: 'accepted' });
    await handlers['calendar-rsvp'](OTHER, { eventId: id, response: 'declined' });
    await new Promise((r) => setTimeout(r, 50));
    expect(await rsvpOf(), 'the invitee\'s answer is on my appointment, and only theirs').toEqual({ [GUEST]: 'accepted' });

    // a later answer from the same person replaces the earlier one
    await handlers['calendar-rsvp'](GUEST, { eventId: id, response: 'tentative' });
    await new Promise((r) => setTimeout(r, 50));
    expect(await rsvpOf()).toEqual({ [GUEST]: 'tentative' });
  }, 30_000);
});

describe('a received answer counts only on the own agenda, written by one of my selves', () => {
  it('in a circle store (the default rule) a member\'s received item naming another member counts for nothing', async () => {
    const { answersByEvent, receivedRsvpItem, ownAgendaAnswerRule } = await import('../../src/v2/rsvpItems.js');
    // a co-member (bram) writes an item marked received, naming anna
    const forged = { ...receivedRsvpItem({ eventId: 'e1', person: 'anna', response: 'declined' }), updatedBy: 'bram' };
    expect(answersByEvent([forged])).toEqual({});
    // on my own agenda, the same shape written by one of my selves stands; by anyone else it does not
    const mine = ownAgendaAnswerRule((by) => by === 'me');
    expect(answersByEvent([{ ...forged, updatedBy: 'me' }], mine)).toEqual({ e1: { anna: 'declined' } });
    expect(answersByEvent([forged], mine)).toEqual({});
  });
});
