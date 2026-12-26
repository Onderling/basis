/**
 * (J4) — the ATTACHMENT projector wired into the basis WEB composer.
 *
 * Covers the three seams the wiring rests on:
 *   1. renderAttachments(basisManifest) projects the attach menu from each op's
 *      `surfaces.attach` (Bestand/Kaart/Afspraak), in manifest order.
 *   2. the noticeboard + circle composers render that menu behind a "+" affordance
 *      (replacing the hand-coded 📎).
 *   3. selecting the FILE entry routes through the media pipeline (onAttach); every
 *      OTHER entry dispatches its {opId} via onAttachCommand (the host → callSkill).
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderAttachments } from '@onderling/app-manifest';
import { basisManifest } from '../manifest.js';
import { attachEntriesFor } from '../src/v2/attachEntries.js';
import { renderCircleNoticeboard } from '../web/v2/circleNoticeboard.js';
import { renderCircleView } from '../web/v2/circleView.js';

const LABELS = {
  'circle.attach.file': 'Bestand',
  'circle.attach.card': 'Kaart',
  'circle.attach.appointment': 'Afspraak',
};
const t = (k) => LABELS[k] ?? k;

describe('renderAttachments(basisManifest) — the ATTACHMENT projector', () => {
  const { attachMenu } = renderAttachments(basisManifest);

  it('lists exactly the ops that declare surfaces.attach, in manifest order', () => {
    // `embed` is NOT here, and its absence is the decision: it takes an item id, so as a "+" entry it
    // could only open a form asking a person to type one. It is a ROW ACTION on the item instead —
    // the item is on the screen and knows its own id. The "+" is for things that do not exist yet.
    // `send-file` declares an attach entry too, scoped to a contact thread only (its own "+", addressed to that contact).
    expect(attachMenu.map((e) => e.opId)).toEqual(['embed-file', 'embed-time', 'feedback', 'send-file']);
    expect(attachMenu.find((e) => e.opId === 'send-file')?.scopes).toEqual(['contact']);
  });

  it('a circle "+" never offers the contact-only send-file; a contact thread "+" offers only it', () => {
    const circle = attachEntriesFor({ manifestsByOrigin: { basis: basisManifest } }).map((e) => e.opId);
    expect(circle).not.toContain('send-file');
    expect(attachEntriesFor({ manifestsByOrigin: { basis: basisManifest }, scope: 'contact' }).map((e) => e.opId)).toEqual(['send-file']);
  });

  it('projects the file entry (embed-file → "Bestand") with its itemType', () => {
    const file = attachMenu.find((e) => e.opId === 'embed-file');
    expect(file.label).toBe('circle.attach.file');   // locale KEY (invariant #8)
    expect(t(file.label)).toBe('Bestand');
    expect(file.itemType).toBe('file');
  });

  it('carries params for an op that needs them (embed-time → title · when)', () => {
    const appt = attachMenu.find((e) => e.opId === 'embed-time');
    expect(t(appt.label)).toBe('Afspraak');
    expect(appt.params.map((p) => p.name)).toContain('when');
  });

  it('slash-parity: every attach entry is also a real slash command', () => {
    const slash = new Set(
      basisManifest.operations.filter((o) => o.surfaces?.slash?.command).map((o) => o.id),
    );
    for (const e of attachMenu) expect(slash.has(e.opId)).toBe(true);
  });
});

// the "+" opens the shared window (on its own layer at the end of the page); a row's tap closes it again
const openAttach = (el, ns) => { el.querySelector(`.${ns}__attach`).click(); return document.querySelector(`.${ns}__attach-menu`); };

describe('noticeboard composer — the projected "+" attach menu', () => {
  // a circle's composer offers the CIRCLE-scope entries (an own-scope one — feedback — is the "+" sheet's)
  const attachMenu = renderAttachments(basisManifest).attachMenu.filter((e) => (e.scopes ?? ['circle']).includes('circle'));

  it('renders a "+" trigger + a menu item per entry (not the hardcoded 📎)', () => {
    const el = renderCircleNoticeboard(document.createElement('div'), {
      posts: [], t, attachMenu, onAttach: () => {}, onAttachCommand: () => {},
    });
    const trigger = el.querySelector('.cc-noticeboard__attach');
    expect(trigger).not.toBeNull();
    expect(trigger.textContent).toBe('+');            // "+" affordance, no 📎
    expect(document.querySelector('.cc-noticeboard__attach-menu')).toBeNull();
    const win = openAttach(el, 'cc-noticeboard');
    const items = [...win.querySelectorAll('.cc-noticeboard__attach-item')];
    expect(items.map((i) => i.dataset.opId)).toEqual(['embed-file', 'embed-time']);
    expect(items.map((i) => i.textContent)).toEqual(['Bestand', 'Afspraak']);
    win.querySelector('.cc-window__close').click();
  });

  it('the "+" opens the menu window, and its ✕ closes it', () => {
    const el = renderCircleNoticeboard(document.createElement('div'), {
      posts: [], t, attachMenu, onAttach: () => {}, onAttachCommand: () => {},
    });
    const trigger = el.querySelector('.cc-noticeboard__attach');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    const win = openAttach(el, 'cc-noticeboard');
    expect(win).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    win.querySelector('.cc-window__close').click();
    expect(document.querySelector('.cc-noticeboard__attach-menu')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('selecting the FILE entry routes through the media pipeline, NOT the dispatcher', () => {
    const onAttach = vi.fn();
    const onAttachCommand = vi.fn();
    const el = renderCircleNoticeboard(document.createElement('div'), {
      posts: [], t, attachMenu, onAttach, onAttachCommand,
    });
    const fileInput = el.querySelector('.cc-noticeboard__file');
    fileInput.click = vi.fn();   // the file entry opens the picker (media pipeline)
    openAttach(el, 'cc-noticeboard').querySelector('.cc-noticeboard__attach-item[data-op-id="embed-file"]').click();
    expect(fileInput.click).toHaveBeenCalledTimes(1);
    expect(onAttachCommand).not.toHaveBeenCalled();

    // …and a picked file still reaches onAttach (createMediaEmbed / sealed upload).
    const file = new File(['x'], 'pic.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    expect(onAttach).toHaveBeenCalledWith(file);
  });

  it('selecting a NON-file entry dispatches its {opId} via onAttachCommand', () => {
    const onAttachCommand = vi.fn();
    const el = renderCircleNoticeboard(document.createElement('div'), {
      posts: [], t, attachMenu, onAttach: () => {}, onAttachCommand,
    });
    openAttach(el, 'cc-noticeboard').querySelector('.cc-noticeboard__attach-item[data-op-id="embed-time"]').click();
    expect(onAttachCommand).toHaveBeenCalledWith(expect.objectContaining({ opId: 'embed-time' }));
  });
});

describe('circle composer — the same projected "+" menu', () => {
  // a circle's composer offers the CIRCLE-scope entries (an own-scope one — feedback — is the "+" sheet's)
  const attachMenu = renderAttachments(basisManifest).attachMenu.filter((e) => (e.scopes ?? ['circle']).includes('circle'));
  const CIRCLE = { id: 'c1', name: 'Buren' };

  it('renders the menu + routes the file entry through onAttachMedia', () => {
    const onAttachMedia = vi.fn();
    const onAttachCommand = vi.fn();
    const el = renderCircleView(document.createElement('div'), {
      circle: CIRCLE, rows: [], t, onSend: () => {},
      attachMenu, onAttachMedia, onAttachCommand,
    });
    const items = [...openAttach(el, 'circle-view').querySelectorAll('.circle-view__attach-item')];
    expect(items.map((i) => i.dataset.opId)).toEqual(['embed-file', 'embed-time']);

    const fileInput = el.querySelector('.circle-view__file');
    fileInput.click = vi.fn();
    items[0].click();
    expect(fileInput.click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.circle-view__attach-menu'), 'a choice closes the window').toBeNull();

    openAttach(el, 'circle-view').querySelector('.circle-view__attach-item[data-op-id="embed-time"]').click();
    expect(onAttachCommand).toHaveBeenCalledWith(expect.objectContaining({ opId: 'embed-time' }));
  });
});
