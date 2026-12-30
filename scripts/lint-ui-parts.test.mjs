import { describe, it, expect } from 'vitest';
import { phoneWindows, webWindows, cssWindows, webButtons, countAll, compare } from './lint-ui-parts.mjs';

describe('lint-ui-parts', () => {
  it('counts a phone Modal, not one in a comment', () => {
    const src = ['<Modal visible={open} transparent>', '// a <Modal of old', ' * <Modal in a doc', '<PartWindow open={open}>'].join('\n');
    expect(phoneWindows(src)).toEqual([1]);
  });
  it("counts web's own overlay layers, both spellings, and circle.css's overlay rules but the part's", () => {
    const js = ["Object.assign(el.style, { position: 'fixed', inset: '0' });", "wrap.style.cssText = 'position:fixed;inset:0;';", "pad.style.inset = '0';", "x.style.top = '0';"].join('\n');
    expect(webWindows(js)).toEqual([1, 2, 3]);
    const css = '.cc-window { position: fixed; inset: 0; }\n.my-modal { position: fixed; inset: 0; z-index: 9; }\n.bar { position: fixed; bottom: 0; }';
    expect(cssWindows(css)).toEqual(['.my-modal']);
  });
  it('does not count a named layer that is no window (the start), and counts the same rule under another name', () => {
    const css = '.start-line { position: fixed; inset: 0; z-index: 1000; pointer-events: none; }\n.start-line-2 { position: fixed; inset: 0; }';
    expect(cssWindows(css)).toEqual(['.start-line-2']);
  });
  it("counts a web button whose class is not the family's or a part's", () => {
    const src = [
      "const a = document.createElement('button');",
      "a.className = 'cc-btn cc-btn--quiet';",
      "const b = document.createElement('button');",
      "b.className = 'my-screen__go';",
      "const c = doc.createElement('button');",
      "c.classList.add('cc-row');",
      "const d = document.createElement('button');",
    ].join('\n');
    expect(webButtons(src)).toEqual([3, 7]);
  });
  it('skips the parts themselves, and compares against the baseline both ways', () => {
    const read = () => '<Modal>';
    expect(countAll(['apps/basis-mobile/src/screens/v2/PartWindow.js', 'apps/basis-mobile/src/screens/v2/X.js'], read))
      .toEqual({ 'apps/basis-mobile/src/screens/v2/X.js': { window: 1 } });
    const { grew, fell } = compare({ a: { window: 2 }, b: { button: 1 } }, { a: { window: 1 }, b: { button: 3 } });
    expect(grew).toEqual([{ file: 'a', kind: 'window', now: 2, base: 1 }]);
    expect(fell).toEqual([{ file: 'b', kind: 'button', now: 1, base: 3 }]);
  });
});
