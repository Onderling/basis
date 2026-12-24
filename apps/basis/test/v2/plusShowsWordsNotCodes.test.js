// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE "+" SHOWS WORDS, NOT CODES. A walk on the Samsung (a member, not an admin) found three things a person should never
 * read:
 *   1. "+ → Announcement" refused with the raw code "admin-only", on the form and as a chat bubble. A refusal code gets
 *      its sentence from the one place refusal codes are worded (`circle.refusal.<code>`), in en and nl, on both forms
 *      and in the conversation; every code an op the "+" offers can return has one.
 *   2. "+ → List item" painted the op's schema ("list *" over "string", "kind", "quantity" over "number"). Every field
 *      a "+" form asks has a label a person reads, in en and nl.
 *   3. A text file's post line started with a camera. A file's line wears its kind's icon (the circle files' icons);
 *      only a picture wears the camera.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { attachEntriesFor, attachFormOp } from '../../src/v2/attachEntries.js';
import { catalogueManifests } from '../../src/v2/manifestSources.js';
import { composerReplyToStream } from '../../src/v2/composerReply.js';
import * as refusalModule from '../../src/v2/refusal.js';
const replyErrorText = (...a) => refusalModule.replyErrorText(...a);
import { cardSummary } from '../../src/v2/cardSummary.js';
import { buildFormSpec } from '../../src/forms/buildFormSpec.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const lookup = (bundle, key) => {
  const node = String(key).replace(/^circle\./, '').split('.').reduce((o, s) => o?.[s], bundle);
  return typeof node === 'string' ? node : node?.text;
};
/** A t over one bundle that, like the real one, answers the key itself when it has no entry. */
const tOf = (bundle) => (k, v = {}) => {
  const s = lookup(bundle, k);
  return typeof s === 'string' ? s.replace(/{{(\w+)}}/g, (_, n) => String(v[n] ?? '')) : k;
};
const tEn = tOf(en);
const tNl = tOf(nl);

const manifestsByOrigin = Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
const plusEntries = [
  ...attachEntriesFor({ manifestsByOrigin, mediaWired: true }),
  ...attachEntriesFor({ manifestsByOrigin, mediaWired: true, scope: 'own' }),
];

describe('1. a refusal code reads as a sentence', () => {
  it('the composer note says the sentence, in en and in nl', () => {
    const reply = { ok: false, error: 'admin-only' };
    expect(composerReplyToStream(reply, { t: tEn })).toEqual({ kind: 'note', text: lookup(en, 'circle.refusal.admin-only') });
    expect(composerReplyToStream(reply, { t: tNl })).toEqual({ kind: 'note', text: lookup(nl, 'circle.refusal.admin-only') });
    expect(lookup(en, 'circle.refusal.admin-only')).toBeTruthy();
    expect(lookup(nl, 'circle.refusal.admin-only')).toBeTruthy();
  });

  it('a code with no sentence of its own says the general refusal, never the code', () => {
    expect(replyErrorText({ ok: false, error: 'some-new-code' }, tEn)).toBe(lookup(en, 'circle.refusal.refused'));
    expect(replyErrorText({ ok: false, error: 'SOME_CODE' }, tNl)).toBe(lookup(nl, 'circle.refusal.refused'));
  });

  it('a sentence stays the sentence; a refusal object says its own words', () => {
    expect(replyErrorText({ ok: false, error: 'The list is full.' }, tEn)).toBe('The list is full.');
    expect(replyErrorText({ ok: false, refusal: { layer: 'door-role', code: 'role' } }, tEn)).toBe(lookup(en, 'circle.refusal.role'));
    expect(replyErrorText({ ok: true }, tEn)).toBe('');
  });

  it('both forms and the conversation word a reply\'s error through it', () => {
    expect(read('../../src/web/pagePanel.js')).toMatch(/replyErrorText\(reply/);
    expect(read('../../../basis-mobile/src/screens/v2/OpPageModal.js')).toMatch(/replyErrorText\(reply/);
    expect(read('../../src/v2/composerReply.js')).toMatch(/replyErrorText\(reply/);
  });

  // every `error: '<code>'` the handler of an op the "+" offers can return, read from the app's skills
  it('every code an op the "+" offers can return has a sentence, in en and nl', () => {
    const missing = [];
    let handlers = 0;
    for (const e of plusEntries) {
      const file = `../../../${e.appOrigin}/src/skills/index.js`;
      const url = new URL(file, import.meta.url);
      if (!existsSync(url)) continue;
      const src = readFileSync(url, 'utf8');
      const at = src.indexOf(`defineSkill('${e.opId}'`);
      if (at < 0) continue;
      handlers += 1;
      const next = src.indexOf('defineSkill(', at + 12);
      const body = src.slice(at, next < 0 ? undefined : next);
      for (const m of body.matchAll(/error:\s*'([A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*)'/g)) {
        for (const [lang, bundle] of [['en', en], ['nl', nl]]) {
          if (!lookup(bundle, `circle.refusal.${m[1]}`)) missing.push(`${e.appOrigin}:${e.opId} '${m[1]}' (${lang})`);
        }
      }
    }
    expect(handlers, 'the reader finds the handlers').toBeGreaterThanOrEqual(4);
    expect([...new Set(missing)]).toEqual([]);
  });
});

describe('2. every field a "+" form asks has a label a person reads', () => {
  it('finds the entries (the reader itself works)', () => {
    expect(plusEntries.map((e) => e.opId)).toEqual(expect.arrayContaining(['addToList', 'createList', 'postAnnouncement', 'addTask']));
  });

  it('each asked field carries a labelKey with an en and an nl sentence', () => {
    const bare = [];
    for (const e of plusEntries) {
      if (e.via === 'media') continue;   // the file entry opens the file picker, not a form
      // an entry whose op needs nothing runs at once on both shells (attachCommandDispatch / runAttachEntry): no form
      if (!(e.params ?? []).some((p) => p?.required)) continue;
      const declared = manifestsByOrigin[e.appOrigin]?.operations?.find((o) => o.id === e.opId) ?? null;
      const op = attachFormOp(e, declared, tEn);
      const spec = buildFormSpec({ opParams: op.params ?? [], missing: [], prefilledArgs: {}, opId: op.id, appOrigin: e.appOrigin });
      for (const f of spec.fields) {
        if (f.readOnly) continue;
        if (!f.labelKey || !lookup(en, f.labelKey) || !lookup(nl, f.labelKey)) bare.push(`${e.appOrigin}:${e.opId}.${f.name}`);
      }
    }
    expect([...new Set(bare)]).toEqual([]);
  });
});

describe('3. a file\'s line wears its kind\'s icon; only a picture wears the camera', () => {
  const media = (snapshot) => ({ kind: 'media-card', snapshot, itemRef: 'm1' });
  it('the caption a file card rides under', () => {
    expect(composerReplyToStream(media({ title: 'notes.txt', mime: 'text/plain' }), { t: tEn }).text).toBe('📝 notes.txt');
    expect(composerReplyToStream(media({ title: 'song.mp3', mime: 'audio/mpeg' }), { t: tEn }).text).toBe('🎵 song.mp3');
    expect(composerReplyToStream(media({ title: 'brief.pdf', mime: 'application/pdf' }), { t: tNl }).text).toBe('📄 brief.pdf');
    expect(composerReplyToStream(media({ title: 'IMG_1.jpg', mime: 'image/jpeg' }), { t: tEn }).text).toBe('📷 IMG_1.jpg');
  });
  it('the card the phone paints wears the same icon', () => {
    expect(cardSummary(media({ title: 'notes.txt', mime: 'text/plain' })).icon).toBe('📝');
    expect(cardSummary(media({ title: 'IMG_1.jpg', mime: 'image/jpeg' })).icon).toBe('📷');
  });
  it('the line a "+ → File" post says fills every place in its sentence (one step, both shells)', () => {
    const step = read('../../src/core/handlers/mediaEmbed.js');
    expect(step).toMatch(/tt\('circle\.media\.outgoing', \{ name: [^}]*icon: fileKindOf\(/);
  });
});
