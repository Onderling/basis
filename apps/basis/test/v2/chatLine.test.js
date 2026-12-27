// The filled chat's one projection (src/v2/chatLine.js): what the grey line under a bubble says, which face stands
// beside someone else's line, and how a file is said in words. Both shells only paint what this returns.
import { describe, it, expect } from 'vitest';
import { chatLineFoot, chatLineFace, chatLineFile } from '../../src/v2/chatLine.js';
import { personColour } from '../../src/v2/looks.js';
import { DELIVERY } from '../../src/v2/deliveryState.js';
import { CHAT_LINE_LOOK } from '../../src/v2/uiParts.js';
import { THEME } from '../../src/v2/theme.js';

const chat = (over = {}) => ({ id: 'm1', actor: 'did:me', ts: Date.UTC(2026, 11, 24, 12, 7), event: { payload: { kind: 'chat-message', scope: 'circle' } }, ...over });

describe('chatLineFoot — the one grey line under a bubble', () => {
  it('my own line: who can read it, how far it got, when — in that order', () => {
    const foot = chatLineFoot(chat(), { mine: true, delivery: { state: DELIVERY.MAYBE } });
    expect(foot.parts.map((p) => p.part)).toEqual(['audience', 'delivery', 'time']);
    expect(foot.parts[0].key).toBe('circle.scope.circle');
    expect(foot.parts[2].text).toMatch(/^\d{1,2}:\d{2}$/);
    expect(foot.align).toBe('end');
  });

  it('someone else\'s line never reports their sending; it stands on the left', () => {
    const foot = chatLineFoot(chat({ actor: 'did:other' }), { mine: false, delivery: { state: DELIVERY.MAYBE } });
    expect(foot.parts.map((p) => p.part)).toEqual(['audience', 'time']);
    expect(foot.align).toBe('start');
  });

  it('a message kept to oneself says so; a state that shows nothing leaves no gap', () => {
    const foot = chatLineFoot(chat({ event: { payload: { kind: 'chat-message' } } }), { mine: true, delivery: { state: null } });
    expect(foot.parts.map((p) => p.part)).toEqual(['audience', 'time']);
    expect(foot.parts[0].key).toBe('circle.scope.self');
  });

  it('someone else\'s line without a scope is not guessed to be "Only you"', () => {
    const foot = chatLineFoot(chat({ actor: 'did:other', event: { payload: { kind: 'chat-message' } } }), { mine: false });
    expect(foot.parts.map((p) => p.part)).toEqual(['time']);
  });

  it('is always there: a row without a time still has its line when it has an audience, and nothing for a bare row', () => {
    expect(chatLineFoot(chat({ ts: undefined }), { mine: false }).parts.map((p) => p.part)).toEqual(['audience']);
    expect(chatLineFoot({ id: 'x' }, { mine: false }).parts).toEqual([]);
  });
});

describe('chatLineFace — the small avatar beside what someone else said', () => {
  it('another member: their initial on their own colour (the persona\'s address is the seed)', () => {
    const face = chatLineFace(chat({ actor: 'addr-1', senderSeed: 'https://noa.example/profile#me' }), { mine: false, label: 'noa' });
    expect(face).toEqual({ initial: 'N', colour: personColour('https://noa.example/profile#me') });
  });

  it('one whole character, also for a name that starts with an emoji or an accent', () => {
    expect(chatLineFace(chat({ actor: 'a' }), { label: 'émile' }).initial).toBe('É');
    expect(chatLineFace(chat({ actor: 'a' }), { label: '🌻 Zon' }).initial).toBe('🌻');
  });

  it('none on my own lines, and none for the app speaking (it has no colour and no avatar)', () => {
    expect(chatLineFace(chat(), { mine: true, label: 'me' })).toBeNull();
    expect(chatLineFace(chat({ senderSelf: true }), { label: 'me' })).toBeNull();
    expect(chatLineFace(chat({ actor: 'bot' }), { label: 'Onderling' })).toBeNull();
    expect(chatLineFace(chat({ actor: 'x', event: { actor: 'bot', payload: {} } }), { label: 'Onderling' })).toBeNull();
  });
});

describe('chatLineFile — a file said in words: its name and what it is', () => {
  const card = (snap) => ({ kind: 'media-card', snapshot: { id: 'media-my0uar6k-1kbncx', ...snap } });

  it('a text file: its name, and "Text file" — never its media id or its mime', () => {
    const f = chatLineFile(card({ mime: 'text/plain', caption: 'walk-note.txt' }), '📝 walk-note.txt');
    expect(f).toEqual({ name: 'walk-note.txt', kindKey: 'media.kind.text', picture: false });
  });

  it('an older line without a caption takes the name from its own text, the kind icon left off', () => {
    expect(chatLineFile(card({ mime: 'application/pdf' }), '📄 rooster.pdf').name).toBe('rooster.pdf');
    expect(chatLineFile(card({ mime: 'text/plain' }), '📷 walk-note.txt').name).toBe('walk-note.txt');
  });

  it('a picture is marked so a shell keeps showing the picture itself', () => {
    expect(chatLineFile(card({ mime: 'image/jpeg', caption: 'tuin.jpg' }), '').picture).toBe(true);
  });

  it('nothing for a line without a file card', () => {
    expect(chatLineFile(null, 'hi')).toBeNull();
    expect(chatLineFile({ kind: 'time-card', snapshot: {} }, 'x')).toBeNull();
  });
});

describe('the chat line\'s look names theme tokens only (one edit changes both shells)', () => {
  const families = { size: THEME.type, radius: THEME.radius, space: THEME.space, color: THEME.color, weight: THEME.weight, avatar: THEME.avatar, leading: THEME.leading };
  const KIND = { radius: 'radius', padY: 'space', padX: 'space', gap: 'space', between: 'space', size: 'size', textSize: 'size', kindSize: 'size',
    fg: 'color', bg: 'color', mineBg: 'color', otherBg: 'color', otherBorder: 'color', kindFg: 'color', ring: 'color',
    weight: 'weight', nameWeight: 'weight', box: 'avatar', leading: 'leading' };
  it('every value under a known key is a token of its family', () => {
    for (const [part, look] of Object.entries(CHAT_LINE_LOOK)) {
      for (const [k, v] of Object.entries(look)) {
        const fam = KIND[k];
        if (!fam) continue;
        expect(families[fam], `${part}.${k}`).toHaveProperty(String(v));
      }
    }
  });
  it('the theme has a type scale both shells read', () => {
    expect(Object.keys(THEME.type)).toEqual(expect.arrayContaining(['meta', 'small', 'body', 'lead', 'title']));
  });
});

describe('the web chat rules end on tokens (Frits 2026-12-27: fonts, sizes, shapes changed in one place)', () => {
  it('no literal size, radius or padding in a chat line rule of circle.css; only hairline borders', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../../web/v2/circle.css', import.meta.url), 'utf8');
    const rules = css.split('\n').filter((l) => /^\.circle-view__(bubble|bubble-col|bubble-body|bubble-meta|bubble-sender|face|foot-part|file|file-name|file-kind|day|list)(?=[\s{,.:])[^{]*\{/.test(l)
      || /^\.circle-view__bubble--mine|^\.circle-view__bubble--consent|^\.circle-view__bubble-delivery/.test(l));
    // the picture card inside a bubble (.cc-media-*) is the shared card renderer's, not the chat line's: left as it was
    rules.splice(0, rules.length, ...rules.filter((l) => !l.includes(' .cc-')));
    expect(rules.length).toBeGreaterThan(10);
    for (const r of rules) {
      const literals = (r.replace(/border(-[a-z]+)?:\s*[\d.]+px/g, '').match(/(?<![\w-])\d+(\.\d+)?(px|%|em|rem)?(?![\w-])/g) ?? []).filter((n) => n !== '0' && n !== '1');
      expect(literals, r).toEqual([]);
    }
  });
});

describe('chatLineFoot — the app\'s own answer', () => {
  it('an answer of the app to me with no scope is mine alone: "Only you"', () => {
    const foot = chatLineFoot({ id: 'b', actor: 'bot', event: { actor: 'bot', payload: { kind: 'chat-message' } } }, { mine: false });
    expect(foot.parts[0]).toMatchObject({ part: 'audience', scope: 'self' });
  });
});
