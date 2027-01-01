/**
 * The contact thread's header keeps the fixed persona button's room (top-right on every screen), so its ⋯ (Hide, Delete)
 * is never under it. Found on the phone (2026-11-14: a tap on the ⋯ landed on the avatar); web paints the same avatar
 * `position: fixed` and its Contacten head already clears it, the thread header did not.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../../web/v2/circle.css', import.meta.url)), 'utf8');
const rule = (sel) => (css.match(new RegExp(`\\${sel} \\{([^}]*)\\}`)) ?? [])[1] ?? '';

describe('the thread header beside the persona button', () => {
  it('clears it as the Contacten head does', () => {
    // the Contacten head is the tab head now (every tab has the same): its line keeps the two fixed buttons' room
    const room = (rule('.cc-tab-head__row').match(/padding-right: ([^;]+);/) ?? [])[1];
    expect(room, 'the Contacten head clears the avatar').toBe('var(--tab-head-box-reserve)');
    expect(rule('.cc-cthread__header')).toContain(`padding-right: ${room}`);
  });
});
