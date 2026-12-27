// The filled chat, web ≡ mobile: both shells paint the ONE projection (src/v2/chatLine.js) and the ONE look
// (CHAT_LINE_LOOK, src/v2/uiParts.js). The phone's chat line styles come from the theme's tokens only, so a letter size,
// a radius or the avatar's size is changed in one place for both (Frits 2026-12-27).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { chatLineStyles } from '../src/screens/v2/partStyles.js';
import { CHAT_LINE_LOOK } from '../../basis/src/v2/uiParts.js';
import { THEME } from '../../basis/src/v2/theme.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, rel), 'utf8');
const launcher = read('../src/screens/v2/CircleLauncherScreen.js');
const webView = read('../../basis/web/v2/circleView.js');
const chip = read('../src/rn/DeliveryChip.js');
const theme = { color: THEME.color, radius: THEME.radius, space: THEME.space, type: THEME.type, leading: THEME.leading, weight: THEME.weight, avatar: THEME.avatar };

describe('a chat line — one projection, both shells', () => {
  it('both shells ask the shared projection for the grey line, the face and the file', () => {
    for (const [name, src] of [['phone', launcher], ['web', webView]]) {
      expect(src, name).toMatch(/chatLineFoot\(row, \{/);
      expect(src, name).toMatch(/chatLineFace\(row, \{ mine: isMine, label: sender(Text)? \}\)/);
      expect(src, name).toMatch(/chatLineFile\(/);
    }
  });

  it('the phone draws no scope pill in the bubble any more, and the delivery chip is no pill', () => {
    expect(launcher).not.toMatch(/bubbleScope/);
    expect(launcher).not.toMatch(/👥 \$\{t\('circle\.scope\.circle'\)\}/);
    expect(chip).not.toMatch(/borderRadius|borderWidth|paddingHorizontal/);
  });

  it('the phone joins the line\'s parts with the look\'s mark, as web does with --chat-foot-join', () => {
    expect(launcher).toMatch(/CHAT_LINE_LOOK\.foot\.join/);
  });
});

describe('the phone chat line styles are the theme\'s tokens', () => {
  const s = chatLineStyles(theme);
  it('the grey line, the bubble, the face and the file read the look\'s tokens', () => {
    expect(s.chatFootText.fontSize).toBe(THEME.type[CHAT_LINE_LOOK.foot.size]);
    expect(s.chatFootText.color).toBe(THEME.color[CHAT_LINE_LOOK.foot.fg]);
    expect(s.bubble.borderRadius).toBe(THEME.radius[CHAT_LINE_LOOK.bubble.radius]);
    expect(s.bubble.paddingHorizontal).toBe(THEME.space[CHAT_LINE_LOOK.bubble.padX]);
    expect(s.bubbleText.fontSize).toBe(THEME.type[CHAT_LINE_LOOK.bubble.size]);
    expect(s.chatFace.width).toBe(THEME.avatar[CHAT_LINE_LOOK.face.box]);
    expect(s.chatFileKind.fontSize).toBe(THEME.type[CHAT_LINE_LOOK.file.kindSize]);
    expect(s.chatFileName.fontWeight).toBe(THEME.weight[CHAT_LINE_LOOK.file.nameWeight]);
  });

  it('the chat line styles hold no number of their own but hairline borders', () => {
    const src = read('../src/screens/v2/partStyles.js');
    const body = src.slice(src.indexOf('export function chatLineStyles'));
    const literals = (body.replace(/(borderWidth|flexShrink|minWidth): [\d.]+/g, '').match(/:\s*\d+(\.\d+)?\b/g) ?? []);
    expect(literals).toEqual([]);
  });
});
