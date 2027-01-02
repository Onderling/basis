// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * ONE ATTACH STEP FOR EVERY DOOR (the attachment-menu walk, 2027-01-02; Frits the same day: a contact and a circle take
 * the same types and the same size path). A circle's chat, its board and a contact thread pick from the one list, resize
 * a picture to the circle's file cap on every shell, and end in one outcome shape: sent, held, refused (with a reason)
 * or cancelled. Before this a contact took a ZIP the circle refused, its chooser had no type filter, and the phone sent
 * a photo unresized.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createLocalBuiltins } from '../../src/core/localBuiltins.js';
import { ATTACH_RULE, attachOutcome, ATTACH_OUTCOMES } from '../../src/v2/attachStep.js';
import { PICKABLE_MIMES, ALLOWED_MIMES } from '@onderling-app/pinboard/lib/attachments';
import { FAN_FILE_MAX_BYTES, ASKED_FILE_MAX_BYTES } from '../../src/v2/circleMediaFan.js';
import { settleContactAttach } from '../../src/v2/contactAttachOutcome.js';
import { circleFileMessage } from '../../src/core/handlers/mediaEmbed.js';
import { initLocalisation, t } from '../../src/localisation.js';

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });
const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

function contactDoor({ file, encodeImage } = {}) {
  const sent = []; const pickerAsked = [];
  const agent = { peer: { address: 'app.peer-addr', status: 'connected' }, sendPeerMessage: async (a, msg) => { sent.push(msg); return { ok: true }; } };
  const handlers = createLocalBuiltins({
    catalogue: [], t, threadStore: { get: () => null, upsert: () => {}, list: () => [] }, setActive: () => {},
    callSkill: async () => ({}), localActor: 'me', agent, encodeImage,
    openFilePicker: async (opts) => { pickerAsked.push(opts); return file; },
  });
  return { send: () => handlers['send-file']({ peer: 'app.peer-addr' }), sent, pickerAsked };
}

describe('the one rule', () => {
  it('is the circle list and the circle caps, not copies', () => {
    expect(ATTACH_RULE.pickable).toBe(PICKABLE_MIMES);
    expect(ATTACH_RULE.stored).toBe(ALLOWED_MIMES);
    expect(ATTACH_RULE.pictureMaxBytes).toBe(FAN_FILE_MAX_BYTES);
    expect(ATTACH_RULE.askedMaxBytes).toBe(ASKED_FILE_MAX_BYTES);
  });
  it('names the four outcomes every door ends in', () => {
    expect([...ATTACH_OUTCOMES]).toEqual(['sent', 'held', 'refused', 'cancelled']);
  });
});

describe('a contact takes what a circle takes', () => {
  it('the chooser is asked for the one list', async () => {
    const door = contactDoor({ file: null });
    await door.send();
    expect(door.pickerAsked[0]?.accept).toEqual([...PICKABLE_MIMES]);
  });
  it('a ZIP is refused, naming the file, and nothing goes out', async () => {
    const door = contactDoor({ file: { name: 'map.zip', type: 'application/zip', size: 300, dataB64: 'AAAA' } });
    const r = await door.send();
    expect(r.ok).toBe(false);
    expect(r.error).toContain('map.zip');
    expect(door.sent).toHaveLength(0);
    expect(attachOutcome(r)).toEqual({ kind: 'refused', say: r.error });
  });
  it('a picture type the encoder does not take (an SVG) is refused by name, never "file read failed"', async () => {
    const { encodeImageFile } = await import('../../src/v2/attachmentEncoder.js');
    const door = contactDoor({ file: { name: 'logo.svg', type: 'image/svg+xml', size: 300, dataB64: 'AAAA' }, encodeImage: encodeImageFile });
    const r = await door.send();
    expect(r.ok).toBe(false);
    expect(r.code).toBe('refused');
    expect(r.error).toContain('logo.svg');
    expect(r.error).not.toMatch(/read failed|mime-not-allowed/);
    expect(door.sent).toHaveLength(0);
  });
  it('a picture is encoded to the circle\'s file cap, as a circle picture is', async () => {
    const asked = [];
    const door = contactDoor({
      file: { name: 'IMG.png', type: 'image/png', size: 5_000_000, dataB64: 'C'.repeat(64) },
      encodeImage: async (f, opts) => { asked.push(opts); return { mime: 'image/jpeg', dataB64: 'B'.repeat(400) }; },
    });
    await door.send();
    expect(asked).toEqual([{ maxBytes: FAN_FILE_MAX_BYTES }]);
    expect(door.sent).toHaveLength(1);
  });
});

describe('one outcome shape', () => {
  it('reads every door\'s answer the same way', () => {
    expect(attachOutcome({ ok: false, cancelled: true })).toEqual({ kind: 'cancelled', say: null });
    expect(attachOutcome({ ok: false, code: 'cancelled', error: 'x' })).toEqual({ kind: 'cancelled', say: null });
    expect(attachOutcome({ ok: true, embed: {} })).toEqual({ kind: 'sent', say: null });
    expect(attachOutcome({ message: 'm', file: { id: 'f' } })).toEqual({ kind: 'sent', say: null });
    expect(attachOutcome({ message: 'm', file: { id: 'f' }, held: true })).toEqual({ kind: 'held', say: null });
    expect(attachOutcome({ ok: false, error: 'too big' })).toEqual({ kind: 'refused', say: 'too big' });
  });
  it('the contact settle step and the circle file step both carry it', async () => {
    const held = await settleContactAttach({ message: 'm', file: { id: 'f1', name: 'a.pdf' }, held: true }, { contactId: 'c', peerAddr: 'p', t });
    expect(held.kind).toBe('held');
    const cancelled = await circleFileMessage({ openFilePicker: async () => null, mediaGateway: null, t });
    expect(cancelled.kind).toBe('cancelled');
    expect(cancelled.say).toBeNull();
    const refused = await circleFileMessage({ file: { name: 'a.zip', type: 'application/zip', size: 3, dataB64: 'AAAA' }, mediaGateway: null, t });
    expect(refused.kind).toBe('refused');
    expect(refused.say).toBe(refused.error);
  });

  it('both shells paint from it: the circle "+ → File" and the contact "+" read kind and say, nothing else', () => {
    const web = read('../../web/v2/circleApp.js');
    const phone = read('../../../basis-mobile/src/screens/v2/CircleDetailScreen.js');
    for (const src of [web, phone]) {
      const at = src.indexOf('const r = await circleFileMessage(');
      const body = src.slice(at, at + 500);
      expect(body).toMatch(/if \(r\.kind !== 'sent'\) \{/);
      expect(body).toMatch(/if \(r\.say\)/);
      expect(body).not.toMatch(/r\.cancelled|!r\.ok/);
    }
    for (const src of [web, read('../../../basis-mobile/src/screens/v2/ContactThreadScreen.js')]) {
      expect(src).toMatch(/const \{ kind, file, messageId, state, say \} = await settleContactAttach\(/);
      expect(src).toMatch(/if \(file && \(kind === 'sent' \|\| kind === 'held'\)\)/);
    }
  });
});

describe('both shells hand the chooser the list', () => {
  it('web: the file chooser sets accept from what it is asked', () => {
    const src = read('../../web/v2/circleApp.js');
    const body = src.slice(src.indexOf('function webFilePicker('), src.indexOf('function circleComposerCommands('));
    expect(body).toMatch(/input\.accept = /);
  });
  it('phone: the chooser asked for the list is the circle file picker (the list, and a picture resized)', () => {
    const src = read('../../../basis-mobile/src/core/filePicker.js');
    expect(src).toContain('openCircleFilePicker(');
  });
});
