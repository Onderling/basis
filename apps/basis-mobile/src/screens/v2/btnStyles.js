/** The phone's button family: the look of each `BUTTON_VARIANTS` variant, from the one declaration of the looks
 *  (src/v2/uiParts.js BUTTON_LOOK: theme colour names, every kind round) and the theme (Btn.js paints it; plain JS so
 *  the parity test can read it). Web twin: `.cc-btn--<variant>` in web/v2/circle.css. */
import { BUTTON_LOOK } from '../../../../basis/src/v2/uiParts.js';

export function btnStyles(theme) {
  const c = theme.color;
  const base = { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1.5, borderColor: 'transparent', alignItems: 'center' };
  const text = { fontSize: 13.5, fontWeight: '700' };
  const look = (v) => {
    const l = BUTTON_LOOK[v];
    return {
      box: { ...base, ...(l.bg ? { backgroundColor: c[l.bg] } : {}), ...(l.border ? { borderColor: c[l.border] } : {}) },
      text: { ...text, color: c[l.fg] },
    };
  };
  const ghost = look('ghost');
  return {
    quiet: look('quiet'),
    // the theme's accent (cream in the dark theme): one per screen or window
    primary: look('primary'),
    danger: look('danger'),
    // dangerText: a red text button, what destroys said in a row (web: .cc-btn--ghost.is-danger)
    ghost: { box: { ...ghost.box, paddingHorizontal: 6, borderWidth: 0 }, text: { ...ghost.text, fontWeight: '400' }, dangerText: { ...ghost.text, fontWeight: '400', color: c.danger } },
  };
}
