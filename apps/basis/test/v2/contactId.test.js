import { describe, it, expect } from 'vitest';
import { contactIdOf, contactParts, contactRowNamed, contactIdAmong, contactMovesOf, withContactNamed } from '../../src/v2/contactId.js';
import { movedFromMark } from '@onderling-app/pinboard/lib/movedFromMark';
import { mergeContacts, pinboardContactToRow } from '../../src/v2/contactsSource.js';
import { createContactDmStore } from '../../src/v2/contactDmStore.js';

const CLUB = { webid: 'cor', persona: 'p-club', displayName: 'Cor' };
const BUURT = { webid: 'cor', persona: 'p-buurt', displayName: 'Cor' };
const MINE = { webid: 'cor', persona: 'default', displayName: 'Cor' };

describe('the contact id names the person and whose contact they are', () => {
  it('goes both ways, also for a webid with a colon; the general persona\'s is the person', () => {
    for (const webid of ['cor', 'https://pod.example/cor#me', 'telegram:4242']) {
      expect(contactParts(contactIdOf(webid, 'p-club'))).toEqual({ webid, persona: 'p-club' });
      for (const general of [null, undefined, 'default']) expect(contactIdOf(webid, general)).toBe(webid);
      expect(contactParts(webid)).toEqual({ webid, persona: null });
    }
  });

  it('the person alone: the general persona\'s row, else the only one, of several none', () => {
    expect(contactRowNamed([CLUB, MINE], 'cor')).toBe(MINE);
    expect(contactRowNamed([CLUB], 'cor')).toBe(CLUB);
    expect(contactRowNamed([CLUB, BUURT], 'cor')).toBeNull();
    expect(contactRowNamed([CLUB, BUURT], contactIdOf('cor', 'p-buurt'))).toBe(BUURT);
    expect(contactRowNamed([CLUB], contactIdOf('cor', 'p-buurt')), 'another persona\'s row never answers').toBeNull();
    expect(contactIdAmong([CLUB], 'cor')).toBe(contactIdOf('cor', 'p-club'));
    expect(contactIdAmong([CLUB, BUURT], 'cor')).toBe('cor');
  });

  it('an act names the person and whose contact; any other act is untouched', () => {
    expect(withContactNamed({ webid: contactIdOf('cor', 'p-club'), hidden: true })).toEqual({ webid: 'cor', persona: 'p-club', hidden: true });
    const plain = { webid: 'cor' };
    expect(withContactNamed(plain)).toBe(plain);
    expect(withContactNamed(undefined)).toBeUndefined();
  });
});

describe('the contacts list', () => {
  const graph = [{ contactId: 'cor', name: 'cor', peerAddr: 'cor' }];
  it('someone who wrote to a persona and is in no book has the row of that thread, not the general persona\'s', () => {
    const id = contactIdOf('cor', 'p-buurt');
    expect(mergeContacts(graph, [], [id]).map((r) => [r.contactId, r.persona])).toEqual([[id, 'p-buurt']]);
  });
  it('one persona\'s contact who also wrote to the general one: two rows', () => {
    expect(mergeContacts(graph, [pinboardContactToRow(CLUB)], ['cor']).map((r) => r.contactId).sort()).toEqual([contactIdOf('cor', 'p-club'), 'cor'].sort());
  });
  it('the graph adds no row for a person the book has', () => {
    expect(mergeContacts(graph, [pinboardContactToRow(CLUB)], []).map((r) => r.contactId)).toEqual([contactIdOf('cor', 'p-club')]);
  });
});

it('a re-filed contact takes the turns until then along; later ones at the old persona stay there', async () => {
  const store = createContactDmStore();
  const turn = (text, sentAt) => ({ type: 'chat-message', text, source: { dm: true, threadKey: contactIdOf('cor', 'p-club'), sentAt } });
  await store.addItems([turn('voor', 1), turn('na', 9)]);
  const row = { ...BUURT, movedFrom: movedFromMark('p-club', BUURT.webid, 5), personaAt: 5 };
  expect(JSON.stringify(row), 'the row does not name the other persona').not.toContain('p-club');
  expect(contactMovesOf([row], ['default', 'p-buurt']), 'a device without that persona cannot tell').toEqual([]);
  const [move] = contactMovesOf([row], ['default', 'p-buurt', 'p-club']);
  await store.moveThread(move.from, move.to, move.at);
  const at = async (id) => (await store.listOpen()).filter((r) => r.source.threadKey === id).map((r) => r.text);
  expect(await at(move.to)).toEqual(['voor']);
  expect(await at(move.from)).toEqual(['na']);
});
