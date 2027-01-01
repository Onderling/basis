/**
 * What an op does, in a person's words, read where a person meets the op (the assistant plan's step C, ledger L1025):
 * the "/" list shows it under each command, in the person's language; an app not described yet keeps the model's hint.
 */
import { describe, it, expect } from 'vitest';
import { opDescription, opWhat, OP_DESCRIPTIONS } from '../../src/v2/opDescriptions.js';
import { buildCommandPool } from '../../src/v2/commandSuggest.js';
import { mergeManifests } from '../../src/manifestMerge.js';
import { listsManifest } from '../../../lists/manifest.js';
import { pinboardManifest } from '../../../pinboard/manifest.js';

describe('the words of an op', () => {
  it('a described op has its sentence and its params\' phrases, per language; an undescribed app has none', () => {
    expect(opWhat('lists', 'addToList', 'nl')).toBe('Voeg iets toe aan een lijst: zet erop wat je nodig hebt of wat op is.');
    expect(opWhat('lists', 'addToList', 'en')).toBe('Add something to a list: put on what you need or are out of.');
    expect(opDescription('lists', 'addToList', 'nl').params.list).toBe('op welke lijst');
    expect(opWhat('lists', 'addToList', 'fr'), 'another language: English').toBe('Add something to a list: put on what you need or are out of.');
    expect(opWhat('no-such-app', 'postRequest', 'nl')).toBeNull();   // an app with no words file
    expect(Object.keys(OP_DESCRIPTIONS)).toContain('lists');
    expect(opWhat('calendar', 'addEvent', 'nl')).toBe('Zet een afspraak in de agenda.');
    expect(opDescription('calendar', 'listEvents', 'en').params.day).toBe('on which day');
  });
  it('the plumbing manifests in basis: described beside each manifest, a lane statement said as what it records', () => {
    expect(opWhat('params', 'set-param', 'nl')).toBe('Verander één instelling via de sleutel ervan; alleen instellingen die een persoon mag kiezen.');
    expect(opWhat('membership', 'membership.leave', 'en')).toBe('Record that you leave the circle.');
    expect(opWhat('items-lane', 'items.remove', 'nl')).toBe('Leg vast dat een item weg is.');
  });
  it("assistant: the household bot's own commands described, meant as its help phrases mean them", () => {
    expect(opWhat('assistant', 'assistant-forget', 'nl')).toBe('Laat de bot je gesprek nu vergeten; wat je op een lijst zette, blijft.');
    expect(opDescription('assistant', 'remindMe', 'en').params.rules).toBe('when, for example 60 minutes before or morning');
  });
  it('basis: its own commands described, a page and a block by the words the screens use', () => {
    expect(opWhat('basis', 'screen-undo', 'nl')).toBe('Maak je laatste wijziging aan je pagina\'s, je vastgezette dingen of welke persona\'s je ziet ongedaan.');
    expect(opDescription('basis', 'screen-move-block', 'en').params.pageId).toBe('which page');
  });
  it('pinboard: described, a shared parameter phrased once (the circle)', () => {
    expect(opWhat('pinboard', 'postRequest', 'nl')).toBe('Zet iets op het prikbord: iets wat je zoekt, aanbiedt, of wilt lenen of uitlenen.');
    expect(opDescription('pinboard', 'removeMember', 'en').params.groupId).toBe('which circle');
  });
  it('folio: described, where a file stays said in the sentence', () => {
    expect(opWhat('folio', 'deleteFromPod', 'nl')).toBe('Haal een bestand weg van je pod; op dit apparaat blijft het.');
    expect(opDescription('folio', 'searchNotes', 'en').params.mode).toBe('words (lexical), meaning (semantic) or both (hybrid)');
  });
  it('agents: described, a persona by the word the app already uses', () => {
    expect(opWhat('agents', 'revokeAgent', 'nl')).toBe('Zet een agent uit: al zijn rechten vervallen.');
    expect(opDescription('agents', 'getPersonaRelease', 'en').params.id).toBe('which persona');
  });
  it('tasks: described under its app origin (the manifest lives in tasks-v0)', () => {
    expect(opWhat('tasks', 'claimTask', 'nl')).toBe('Pak een taak op: jij gaat hem doen.');
    expect(opDescription('tasks', 'rejectTask', 'en').params.note).toBe('why, in a sentence');
  });
  it('household: its device and recovery ops described, the phrase named as the person knows it', () => {
    expect(opWhat('household', 'revealOwnerPhrase', 'nl')).toBe('Laat je herstelzin zien.');
    expect(opDescription('household', 'replaceDevice', 'en').params.mnemonic).toBe('your recovery phrase');
  });
});

describe('the "/" list shows it under the command', () => {
  // an app with no words file of its own: a made-up one, so the case does not depend on which apps are described yet
  const plain = { app: 'plain', itemTypes: [], operations: [{ id: 'doPlain', visibility: 'authenticated', verb: 'add', params: [],
    surfaces: { slash: { command: '/plain' }, chat: { reply: 'text', hint: 'the model\'s own hint' } } }] };
  it('a lists command shows its sentence in the person\'s language; another app keeps the model\'s hint', () => {
    const cat = mergeManifests([{ manifest: listsManifest }, { manifest: plain }]);
    const nl = buildCommandPool(cat, { lang: 'nl' });
    expect(nl.find((e) => e.opId === 'addToList')?.hint).toBe('Voeg iets toe aan een lijst: zet erop wat je nodig hebt of wat op is.');
    expect(buildCommandPool(cat, { lang: 'en' }).find((e) => e.opId === 'addToList')?.hint).toBe('Add something to a list: put on what you need or are out of.');
    expect(nl.find((e) => e.opId === 'doPlain')?.hint).toBe('the model\'s own hint');
  });
  it('pinboard, described, shows its sentence too', () => {
    const nl = buildCommandPool(mergeManifests([{ manifest: pinboardManifest }]), { lang: 'nl' });
    expect(nl.find((e) => e.opId === 'addContact')?.hint).toBe('Voeg een contact toe.');
  });
});

describe('a generic op (a noun with the generic verbs): the verb described once, the noun by its own names', async () => {
  const { encodeGenericOpId } = await import('@onderling/app-manifest');
  it('the sentence takes "een" + the singular, or the plural with no article; the param phrase too', () => {
    const op = (atom) => encodeGenericOpId('household', atom, 'note');
    expect(opWhat('household', op('add'), 'nl')).toBe('Maak een notitie.');
    expect(opWhat('household', op('list'), 'nl')).toBe('Laat je notities zien.');
    expect(opWhat('household', op('add'), 'en')).toBe('Make a note.');
    expect(opWhat('household', op('list'), 'en')).toBe('Show your notes.');
    // no noun in the "which" phrase: Dutch would need a stored de/het ('welke aanbod'), so it names none
    expect(opDescription('household', op('remove'), 'nl').params.id).toBe('welke je bedoelt');
    expect(opDescription('household', op('get'), 'en').params.id).toBe('which one you mean');
    // update follows its label (Aanpassen): Pas … aan, not Verander
    expect(opWhat('household', op('update'), 'nl')).toBe('Pas een notitie aan.');
    expect(opDescription('household', op('add'), 'nl').params.body).toBe('wat erin staat');
  });
  it('a noun not described yet, or a non-generic op of an undescribed app: none', () => {
    expect(opWhat('pinboard', encodeGenericOpId('pinboard', 'complete', 'lend'), 'nl')).toBeNull();
    expect(opWhat('no-such-app', 'postRequest', 'nl')).toBeNull();   // an app with no words file
  });
});
