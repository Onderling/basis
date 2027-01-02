// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A FILE IN A CONTACT THREAD reads like a file in a circle (the attachment-menu walk, 2027-01-02): its icon, its name,
 * the kind word the circle's file line uses ("PDF-document"), and a real size. A 69-byte file read "0 KB" because each
 * shell divided by 1024 and rounded; now one shared line (`fileLineOf`) says it, and both shells paint what it says.
 * The way to keep it is readable on the bubble it sits on (web: a default blue link on black; phone: dark on black).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fileLineOf } from '../../src/v2/fileKind.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('the one file line', () => {
  it('a tiny file says its bytes, never 0 KB', () => {
    expect(fileLineOf({ name: 'note.txt', mime: 'text/plain', size: 69 })).toEqual({ icon: '📝', name: 'note.txt', kindKey: 'media.kind.text', size: '69 B' });
  });
  it('a bigger one in KB or MB, with the kind word the circle uses', () => {
    expect(fileLineOf({ name: 'notulen.pdf', mime: 'application/pdf', size: 2000069 })).toMatchObject({ icon: '📄', kindKey: 'media.kind.pdf', size: '1.9 MB' });
    expect(fileLineOf({ name: 'x.zip', mime: 'application/zip', size: 3000 })).toMatchObject({ icon: '📎', kindKey: 'media.kind.file', size: '2.9 KB' });
  });
  it('no size known, no size said; no name, the kind word stands in', () => {
    expect(fileLineOf({ mime: 'image/png' })).toEqual({ icon: '📷', name: '', kindKey: 'media.kind.picture', size: '' });
  });
});

describe('both shells paint the one line', () => {
  const web = read('../../web/v2/contactThread.js');
  const phone = read('../../../basis-mobile/src/screens/v2/ContactThreadScreen.js');
  it.each([['web', web], ['phone', phone]])('%s: calls fileLineOf and divides no size itself', (_, src) => {
    expect(src).toContain('fileLineOf(');
    expect(src).not.toMatch(/size \/ 1024/);
  });
  it('web: the keep link takes the bubble colour, not the default link blue', () => {
    expect(read('../../web/v2/circle.css')).toMatch(/\.cc-cthread__file-download\s*\{[^}]*color:\s*inherit/);
  });
  it('phone: the file line takes the colour of the bubble it is on', () => {
    expect(phone).toMatch(/\[m\.origin === 'user' \? styles\.bubbleUserText : styles\.bubbleBotText, styles\.fileMeta\]/);
  });
});
