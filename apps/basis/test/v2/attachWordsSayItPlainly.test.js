/**
 * WHAT A FILE DOOR SAYS WHEN IT REFUSES, in words a person can act on (the attachment-menu walk, 2027-01-02): a
 * refusal names the file it refused, a size reads in KB or MB (never "2000069 bytes"), the too-large text promises no
 * resize the door does not do, and "not connected" or "no media here" come without programme words (NKN, a slash
 * command, "blob-gateway seams"). Both shells paint these same strings; the test reads them where they live.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createLocalBuiltins } from '../../src/core/localBuiltins.js';
import { attachRefusal } from '../../src/v2/attachmentEncoder.js';
import { ATTACH_TYPE_NAMES } from '@onderling-app/pinboard/lib/attachments';
import { mediaErrorText } from '../../src/core/handlers/mediaEmbed.js';
import { initLocalisation, t } from '../../src/localisation.js';
import hostEn from '../../src/locales/host.en.json' with { type: 'json' };
import hostNl from '../../src/locales/host.nl.json' with { type: 'json' };
import circleEn from '../../src/locales/circle.en.json' with { type: 'json' };
import circleNl from '../../src/locales/circle.nl.json' with { type: 'json' };

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });

const PROGRAMME_WORDS = /NKN|\/peer-connect|blob-gateway|seams|bytes\b/;
const at = (bundle, key) => key.split('.').reduce((o, k) => o?.[k], bundle)?.text;

function contactDoor(file) {
  const sent = [];
  const agent = {
    peer: { address: 'app.peer-addr', status: 'connected' },
    sendPeerMessage: async (addr, msg) => { sent.push(msg); return { ok: true }; },
  };
  const handlers = createLocalBuiltins({
    catalogue: [], t, threadStore: { get: () => null, upsert: () => {}, list: () => [] }, setActive: () => {},
    callSkill: async () => ({}), localActor: 'me', agent, openFilePicker: async () => file,
  });
  return { send: () => handlers['send-file']({ peer: 'app.peer-addr' }), sent };
}

describe('a file too large for a contact', () => {
  it('names the file, says the sizes in MB and KB, and promises no resize', async () => {
    const door = contactDoor({ name: 'notulen.pdf', type: 'application/pdf', size: 2000069, dataB64: 'AA==' });
    const r = await door.send();
    expect(r.ok).toBe(false);
    expect(r.error).toContain('notulen.pdf');
    expect(r.error).toContain('1.9 MB');
    expect(r.error).toContain('586 KB');
    expect(r.error).not.toMatch(/2000069|600000|bytes|made smaller/);
    expect(door.sent).toHaveLength(0);
  });

  it('a file with no name is "this file", never a sentence that starts with nothing', async () => {
    const door = contactDoor({ name: '', type: 'application/pdf', size: 2000069, dataB64: 'AA==' });
    const r = await door.send();
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^This file is too large/);
    expect(r.error).toContain('1.9 MB');
  });
});

describe('a type a circle does not take', () => {
  it('the refusal names the file it refused, with the types that do work', () => {
    const r = attachRefusal(new Error('file-mime-not-allowed:application/zip'), { name: 'map.zip' });
    expect(r).toEqual({ key: 'circle.noticeboard.attach_type_refused_named', vars: { name: 'map.zip', types: ATTACH_TYPE_NAMES.join(', ') } });
    expect(t(r.key, r.vars)).toContain('map.zip');
  });
  it('a file too big for the circle is named too', () => {
    const err = Object.assign(new Error('over'), { code: 'FILE_OVER_CAP' });
    expect(mediaErrorText(err, t, { name: 'film.ogg' })).toContain('film.ogg');
  });
});

describe('the words carry no programme words, in every shipped language', () => {
  const keys = [
    [hostEn, hostNl, 'sendFile.not_connected'],
    [hostEn, hostNl, 'media.no_gateway'],
    [hostEn, hostNl, 'sendFile.too_large'],
    [hostEn, hostNl, 'media.too_big_named'],
    [circleEn, circleNl, 'noticeboard.attach_type_refused_named'],
  ];
  it.each(keys)('%#: a plain sentence in en and nl', (en, nl, key) => {
    for (const bundle of [en, nl]) {
      const text = at(bundle, key);
      expect(text, key).toBeTruthy();
      expect(text, key).not.toMatch(PROGRAMME_WORDS);
    }
  });
  it('the too-large text no longer says photos are made smaller', () => {
    expect(at(hostEn, 'sendFile.too_large')).not.toMatch(/smaller/);
    expect(at(hostNl, 'sendFile.too_large')).not.toMatch(/kleiner/);
  });
});
