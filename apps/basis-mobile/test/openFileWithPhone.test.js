/**
 * A CIRCLE FILE OPENS IN THE PHONE'S OWN VIEWER: the bytes go to the app's cache under the name the shared side chose,
 * then to the phone (expo-sharing), with the type the receiver allows. A phone without a viewer, or a failed write,
 * says so; nothing is thrown at the person.
 */
import { describe, it, expect, vi } from 'vitest';
import { openFileWithPhone, fileOpenWords, sweepCircleFileCopies } from '../src/core/fileSave.js';

const fakeFs = (fail) => ({
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64' },
  makeDirectoryAsync: vi.fn(async () => {}),
  writeAsStringAsync: vi.fn(async () => { if (fail) throw new Error('disk full'); }),
  deleteAsync: vi.fn(async () => {}),
  getContentUriAsync: vi.fn(async (uri) => uri.replace('file:///cache/', 'content://org.onderling.basis.FileSystemFileProvider/cached_expo_files/')),
});
const fakeIntent = (fail) => ({ startActivityAsync: vi.fn(async () => { if (fail) throw new Error(fail); return { resultCode: 0 }; }) });

describe('openFileWithPhone: an OPEN in the phone\'s viewer, never a send', () => {
  it('writes the bytes under the chosen name and opens them with VIEW on a content URI, reading only', async () => {
    const fs = fakeFs(); const intent = fakeIntent();
    const r = await openFileWithPhone({ dataB64: 'aGk=', mime: 'application/pdf', name: 'Rooster.pdf' }, { fs, intent });
    expect(r).toEqual({ ok: true, uri: 'file:///cache/circle-files/Rooster.pdf' });
    expect(fs.writeAsStringAsync).toHaveBeenCalledWith('file:///cache/circle-files/Rooster.pdf', 'aGk=', { encoding: 'base64' });
    expect(intent.startActivityAsync).toHaveBeenCalledWith('android.intent.action.VIEW', {
      data: 'content://org.onderling.basis.FileSystemFileProvider/cached_expo_files/circle-files/Rooster.pdf', type: 'application/pdf', flags: 1,
    });
  });
  it('no app for the type is said in words, never turned into a send', async () => {
    const r = await openFileWithPhone({ dataB64: 'aGk=', mime: 'text/plain', name: 'a.txt' }, { fs: fakeFs(), intent: fakeIntent('No Activity found to handle Intent { act=android.intent.action.VIEW }') });
    expect(r).toEqual({ ok: false, error: 'no-viewer' });
  });
  it('a phone with no intent launcher says so before writing anything', async () => {
    const fs = fakeFs();
    expect(await openFileWithPhone({ dataB64: 'aGk=', mime: 'text/plain', name: 'a.txt' }, { fs, intent: {} })).toEqual({ ok: false, error: 'no-viewer' });
    expect(fs.writeAsStringAsync).not.toHaveBeenCalled();
  });
  it('a failed write says why', async () => {
    expect(await openFileWithPhone({ dataB64: 'aGk=', mime: 'text/plain', name: 'a.txt' }, { fs: fakeFs(true), intent: fakeIntent() })).toEqual({ ok: false, error: 'disk full' });
  });
  it('no bytes, nothing to open', async () => {
    expect(await openFileWithPhone({ mime: 'text/plain', name: 'a.txt' }, { fs: fakeFs(), intent: fakeIntent() })).toEqual({ ok: false, error: 'no-data' });
  });
  it('the phone build carries no send module for this (Fable 2026-12-23: an open is never a share)', async () => {
    const { readFileSync } = await import('node:fs');
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url).pathname, 'utf8'));
    expect(pkg.dependencies['expo-sharing']).toBeUndefined();
    expect(readFileSync(new URL('../src/core/fileSave.js', import.meta.url).pathname, 'utf8')).not.toMatch(/expo-sharing|shareAsync/);
  });
});

describe('fileOpenWords: what the person hears when it cannot open', () => {
  it.each([
    [{ ok: true }, null],
    [{ ok: false, error: 'not-here' }, 'media.open.not_here'],
    [{ ok: false, error: 'asked' }, 'media.open.asked'],
    [{ ok: false, error: 'no-media' }, 'media.no_gateway'],
    [{ ok: false, error: 'no-viewer' }, 'media.open.no_viewer'],
    [{ ok: false, error: 'disk full' }, 'media.open.failed'],
  ])('%j → %s', (r, key) => { expect(fileOpenWords(r)?.key ?? null).toBe(key); });
});

// @reads-source: the circle screen has no test runtime (src/screens is excluded), so its wiring is read as text
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
describe('the circle screen: a tap on a file card opens it', () => {
  const src = readFileSync(fileURLToPath(import.meta.url).replace(/test\/openFileWithPhone\.test\.js$/, 'src/screens/v2/CircleLauncherScreen.js'), 'utf8');
  it('a media card (a picture too) is its words, pressable, and calls the delivery option', () => {
    // every media card is said in words now (chatLineFile; a picture with its thumbnail above them, Frits 2026-12-27);
    // the message's author goes with the tap: a file this phone does not hold is asked of them
    expect(src).toMatch(/const fileInWords = !!file;/);
    expect(src).toMatch(/const canOpenFile = fileInWords && typeof deliveryOpts\?\.onOpenCardFile === 'function';/);
    expect(src).toMatch(/<Pressable disabled=\{!canOpenFile\}[^>]*onPress=\{\(\) => deliveryOpts\.onOpenCardFile\(payload\.card, text, row\.event\?\.actor \?\? null\)\}/s);
  });
  it('the option reads through the shared side and opens through the phone, and says why when it cannot', () => {
    expect(src).toMatch(/onOpenCardFile: async \(card, text, posterRef\) => \{\s*const read = await readCircleCardFile\(\{ card, media: circleMedia, text, circleId: circle\?\.id \?\? null, posterRef, callSkill: pinboardCall \}\);\s*const words = fileOpenWords\(read\.ok \? await openFileWithPhone\(read\) : read\);/);
    expect(src).toMatch(/if \(words\) appendCircleMessage\(\{ actor: 'bot', text: t\(words\.key, words\.params\) \}\)/);
  });
});

describe('the opened copy goes: a sealed circle file never stays plain on disk (Fable 2026-12-23)', () => {
  it('the copy is deleted when the viewer returns', async () => {
    const fs = fakeFs(); const order = [];
    const intent = { startActivityAsync: vi.fn(async () => { order.push('viewer'); return { resultCode: 0 }; }) };
    fs.deleteAsync.mockImplementation(async () => { order.push('delete'); });
    await openFileWithPhone({ dataB64: 'aGk=', mime: 'application/pdf', name: 'Rooster.pdf' }, { fs, intent });
    expect(fs.deleteAsync).toHaveBeenCalledWith('file:///cache/circle-files/Rooster.pdf', { idempotent: true });
    expect(order).toEqual(['viewer', 'delete']);
  });
  it('a copy written for a type no app opens goes too', async () => {
    const fs = fakeFs();
    await openFileWithPhone({ dataB64: 'aGk=', mime: 'text/plain', name: 'a.txt' }, { fs, intent: fakeIntent('No Activity found to handle Intent') });
    expect(fs.deleteAsync).toHaveBeenCalledWith('file:///cache/circle-files/a.txt', { idempotent: true });
  });
  it('a copy left by an app that was ended while a viewer had it goes at the next start', async () => {
    const fs = fakeFs();
    expect(await sweepCircleFileCopies({ fs })).toBe(true);
    expect(fs.deleteAsync).toHaveBeenCalledWith('file:///cache/circle-files/', { idempotent: true });
    expect(await sweepCircleFileCopies({ fs: { cacheDirectory: null } })).toBe(false);
  });
  it('App.js sweeps at start', async () => {
    const { readFileSync } = await import('node:fs');
    const app = readFileSync(new URL('../App.js', import.meta.url).pathname, 'utf8');
    expect(app).toMatch(/import \{[^}]*\bsweepCircleFileCopies\b[^}]*\} from '\.\/src\/core\/fileSave\.js'/);
    expect(app).toMatch(/useEffect\(\(\) => \{\s*sweepCircleFileCopies\(\)\.catch\(\(\) => \{\}\);\s*\}, \[\]\);/);
  });
});
