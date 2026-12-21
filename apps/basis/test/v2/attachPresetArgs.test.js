// A "+" entry made from a preset (the noticeboard's ask · offer · lend, ledger L1665) fixes args the form does not ask:
// both shells dispatch through `attachEntryArgs`, so the intent rides with the words whichever door opened the form.
import { describe, it, expect } from 'vitest';
import { attachEntriesFor, attachEntryArgs } from '../../src/v2/attachEntries.js';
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
