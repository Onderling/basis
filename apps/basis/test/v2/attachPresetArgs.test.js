// A "+" entry made from a preset (the noticeboard's ask · offer · lend) fixes args the form does not ask:
// both shells dispatch through `attachEntryArgs`, so the intent rides with the words whichever door opened the form.
import { describe, it, expect } from 'vitest';
import { attachEntriesFor, attachEntryArgs, attachEntryKey, attachEntryPinnable } from '../../src/v2/attachEntries.js';
import pinboardManifest from '../../../pinboard/manifest.js';

describe('a preset entry', () => {
  const entries = attachEntriesFor({ manifestsByOrigin: { pinboard: pinboardManifest } });
  it('the "+" offers the board\'s ask, offer and lend', () => {
    expect(entries.filter((e) => e.opId === 'postRequest').map((e) => e.args?.intent)).toEqual(['ask', 'offer', 'lend']);
  });
  it('its dispatch carries the fixed args with what the form asked', () => {
    const lend = entries.find((e) => e.args?.intent === 'lend');
    expect(attachEntryArgs(lend, { text: 'boormachine' })).toEqual({ text: 'boormachine', intent: 'lend' });
  });
  it('the form cannot overwrite a fixed arg; an entry with none passes the form\'s args as they are', () => {
    const ask = entries.find((e) => e.args?.intent === 'ask');
    expect(attachEntryArgs(ask, { text: 'x', intent: 'offer' }).intent).toBe('ask');
    expect(attachEntryArgs({ opId: 'addTask' }, { text: 'x' })).toEqual({ text: 'x' });
  });
});

describe('each entry is its own', () => {
  // three entries share postRequest: keyed or bookmarked by the op alone, a tap on "Offer something" opened "Ask for
  // something" (the first match), and the phone's menu painted three children under one React key
  const entries = attachEntriesFor({ manifestsByOrigin: { pinboard: pinboardManifest } });
  it('every entry has a key no other entry has', () => {
    const keys = entries.map(attachEntryKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('a preset entry is not offered as a bookmark (a bookmark is an address, never args); a plain entry is', () => {
    expect(entries.filter((e) => e.args).every((e) => !attachEntryPinnable(e))).toBe(true);
    expect(attachEntryPinnable({ opId: 'addTask', appOrigin: 'tasks' })).toBe(true);
  });
});
