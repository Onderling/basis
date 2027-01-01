/**
 * The tab head sits in ONE place on every tab (Frits 2026-12-30: the persona button, the settings button and the title
 * stood in slightly different places from tab to tab). Every tab paints the shared tab head (web/v2/uiParts.js
 * `paintTabHead`), so its title, its one button ("+ Add") and the fixed persona and settings buttons share one line:
 * the same top, the same middle, on Today, Circles and Contacts.
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/tab-head-aligned.spec.js
 */
import { test, expect } from '@playwright/test';

test.setTimeout(90_000);

const box = async (loc) => {
  const b = await loc.boundingBox();
  return b ? { top: Math.round(b.y), mid: Math.round(b.y + b.height / 2), left: Math.round(b.x), right: Math.round(b.x + b.width) } : null;
};

async function measure(page) {
  const head = page.locator('.cc-tab-head:visible').first();
  await expect(head).toBeVisible({ timeout: 20_000 });
  return {
    title: await box(head.locator('.cc-tab-head__title')),
    persona: await box(page.locator('.cc-persona-button__button')),
    gear: await box(page.locator('.cc-persona-button__settings')),
    button: (await head.locator('.cc-tab-head__button').count()) ? await box(head.locator('.cc-tab-head__button')) : null,
  };
}

test('Today, Circles and Contacts: the title, "+ Add", the settings and the persona button on one line, the same on every tab', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cc-persona-button__button')).toBeVisible({ timeout: 20_000 });
  const seen = {};
  seen.screens = await measure(page);
  for (const tab of ['circles', 'contacten']) {
    await page.locator(`[data-tab="${tab}"]`).first().click();
    await page.waitForTimeout(400);
    seen[tab] = await measure(page);
  }
  if (process.env.TAB_HEAD_SHOTS) {
    for (const tab of ['screens', 'circles', 'contacten']) {
      await page.locator(`[data-tab="${tab}"]`).first().click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.TAB_HEAD_SHOTS}-${tab}.tmp.png`, clip: { x: 0, y: 0, width: 420, height: 160 } });
    }
  }
  const ref = seen.screens;
  for (const [tab, m] of Object.entries(seen)) {
    // the persona and settings buttons do not move between tabs
    expect(m.persona, tab).toEqual(ref.persona);
    expect(m.gear, tab).toEqual(ref.gear);
    // the title stands on the buttons' line, at the same height on every tab
    expect(Math.abs(m.title.mid - m.persona.mid), `${tab} title middle vs persona`).toBeLessThanOrEqual(1);
    expect(m.title.top, `${tab} title top`).toBe(ref.title.top);
    expect(m.title.left, `${tab} title left`).toBe(ref.title.left);
    // the tab's own button ("+ Add") on that line too, and clear of the settings button
    if (m.button) {
      expect(Math.abs(m.button.mid - m.persona.mid), `${tab} button middle vs persona`).toBeLessThanOrEqual(1);
      expect(m.button.right, `${tab} button clear of the gear`).toBeLessThanOrEqual(m.gear.left);
    }
  }
});
