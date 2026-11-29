/**
 * The Blocked list opens from Contacts and goes back there, so its back link says Contacts, not "My data" (the
 * two-phone walk found "back to My data" on a screen opened from Contacts). @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderBlockedList } from '../../web/v2/blockedList.js';

const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);

describe('the Blocked list says where back goes', () => {
  it('names Contacts, the tab it came from', () => {
    const onBack = vi.fn();
    const el = renderBlockedList(document.createElement('div'), { t, rows: [], onBack });
    const back = (el ?? document).querySelector?.('.cc-blocked__back') ?? null;
    expect(back?.textContent).toBe('circle.back_to:{"place":"circle.tab.contacten"}');
    back.click();
    expect(onBack).toHaveBeenCalled();
  });
});
