/**
 * The phone's circle "+ → File" offers what web offers (the one allowed list, pinboard's): a PDF, a song, a voice note
 * or a text file goes as its bytes; a picture is still resized to the circle's file cap first. One picker, the
 * document picker; a picture among its picks is resized from its uri.
 */
import { describe, it, expect, vi } from 'vitest';
import { PICKABLE_MIMES } from '@onderling-app/pinboard/lib/attachments';
import { openCircleFilePicker, MEDIA_PRESET } from '../src/core/mediaPicker.js';
import { openFilePicker } from '../src/core/filePicker.js';
import { ATTACH_PICK } from '../../basis/src/v2/attachStep.js';

const doc = (over = {}) => ({ uri: 'file:///cache/x', name: 'notes.pdf', mime: 'application/pdf', bytes: 9, dataB64: 'JVBERi0xLjcK', ...over });

describe("the phone's circle file picker", () => {
  it('offers every pickable type, and a PDF goes as its bytes', async () => {
    const pickDoc = vi.fn(async () => doc());
    const resize = vi.fn();
    const f = await openCircleFilePicker({ _pickDoc: pickDoc, _resize: resize });
    expect([...pickDoc.mock.calls[0][0].type].sort()).toEqual([...PICKABLE_MIMES].sort());
    expect(f).toEqual({ name: 'notes.pdf', type: 'application/pdf', mime: 'application/pdf', size: 9, dataB64: 'JVBERi0xLjcK' });
    expect(resize).not.toHaveBeenCalled();
  });

  it('a picture is resized from its uri to the circle cap, keeping its name', async () => {
    const resize = vi.fn(async () => ({ mime: 'image/jpeg', width: 1280, height: 960, dataB64: 'AAAA', bytes: 3, thumbnail: 'data:image/jpeg;base64,BB' }));
    const f = await openCircleFilePicker({ _pickDoc: async () => doc({ name: 'IMG_1.heic', mime: 'image/heic' }), _resize: resize });
    expect(resize).toHaveBeenCalledWith('file:///cache/x', MEDIA_PRESET);
    expect(f).toMatchObject({ name: 'IMG_1.heic', type: 'image/jpeg', width: 1280, height: 960, dataB64: 'AAAA', thumbnail: 'data:image/jpeg;base64,BB' });
  });

  it('a cancel is null', async () => {
    expect(await openCircleFilePicker({ _pickDoc: async () => null, _resize: vi.fn() })).toBeNull();
  });
});

// A contact's "+" asks the device picker for the one list (attachStep's ATTACH_PICK): it gets this same picker, so a
// contact takes what a circle takes and a picture leaves resized, as on web.
describe("the device picker asked for the one list", () => {
  it('is the circle file picker: the list offered, a picture resized', async () => {
    const pickDoc = vi.fn(async () => doc({ name: 'IMG_2.png', mime: 'image/png' }));
    const resize = vi.fn(async () => ({ mime: 'image/jpeg', width: 800, height: 600, dataB64: 'AAAA', bytes: 3 }));
    const f = await openFilePicker({ ...ATTACH_PICK, _pickDoc: pickDoc, _resize: resize });
    expect([...pickDoc.mock.calls[0][0].type].sort()).toEqual([...PICKABLE_MIMES].sort());
    expect(resize).toHaveBeenCalledWith('file:///cache/x', MEDIA_PRESET);
    expect(f).toMatchObject({ name: 'IMG_2.png', type: 'image/jpeg' });
  });
});
