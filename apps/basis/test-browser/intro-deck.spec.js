/**
 * THE INTRODUCTION: Today's "New to Basis?" card → "Read more" opens the eight cards, one per screen; "Next" turns
 * the page, the last card's button leaves for Today, "Skip" leaves at once. Either way the card is gone from Today.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/intro-deck.spec.js
 */
import { test, expect } from '@playwright/test';
import { openOnboardingStrip } from './helpers.js';

test.setTimeout(90_000);

const CARDS = ['welcome', 'look', 'circles', 'contacts', 'plus', 'selves', 'nearby', 'keys'];
const introCard = (page) => page.locator('.circle-screen__onb-card[data-card="intro"]');

test('"Read more" opens the eight cards in order; the last button leaves for Today and the card is gone', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await openOnboardingStrip(page);
  await introCard(page).locator('.circle-screen__onb-btn').first().click();   // "Lees meer"
  const deck = page.locator('.circle-intro');
  for (const [i, id] of CARDS.entries()) {
    await expect(deck, `card ${i + 1}`).toHaveAttribute('data-card', id);
    await expect(deck.locator('.circle-intro__title')).not.toBeEmpty();
    await expect(deck.locator('.circle-intro__body')).not.toBeEmpty();
    await expect(deck.locator('.circle-intro__skip'), 'Skip under every card but the last').toHaveCount(i === CARDS.length - 1 ? 0 : 1);
    await deck.locator('.circle-intro__next').click();
  }
  await expect(deck, 'the last button leaves the deck').toHaveCount(0);
  await expect(page.locator('.circle-vandaag__head')).toBeVisible();
  await expect(introCard(page), 'the card has gone from Today').toHaveCount(0);
  expect(errs).toEqual([]);
});

test('"Skip" leaves the introduction at once, and the card is gone from Today', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await openOnboardingStrip(page);
  await introCard(page).locator('.circle-screen__onb-btn').first().click();
  await page.locator('.circle-intro__next').click();
  await expect(page.locator('.circle-intro')).toHaveAttribute('data-card', 'look');
  await page.locator('.circle-intro__skip').click();
  await expect(page.locator('.circle-intro')).toHaveCount(0);
  await expect(introCard(page)).toHaveCount(0);
});

test('a click outside the card leaves the introduction too, and Today is painted again without the card', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await openOnboardingStrip(page);
  await introCard(page).locator('.circle-screen__onb-btn').first().click();
  await expect(page.locator('.circle-intro')).toHaveAttribute('data-card', 'welcome');
  // the overlay itself, outside the card (its top-left corner)
  await page.locator('.cc-mydata-modal').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.circle-intro')).toHaveCount(0);
  await expect(introCard(page), 'Today painted again: the card has gone').toHaveCount(0);
});

test('once seen, the introduction opens again from Settings (its door beside Help)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await openOnboardingStrip(page);
  await introCard(page).locator('.circle-screen__onb-btn--ghost').click();   // "Begrepen": the card is gone for good
  await expect(introCard(page)).toHaveCount(0);
  await page.locator('.cc-persona-button__settings').click();
  await page.locator('.cc-settings__door-row--intro').click();
  await expect(page.locator('.circle-intro')).toHaveAttribute('data-card', 'welcome');
});

test('the look card: Warm is painted at once, the accent is the header avatar\'s colour, and a reload paints Warm first', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await page.goto('/');
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  const root = page.locator('html');
  // the header avatar's colour is known once the agent is up: the persona button and the root carry it
  await expect(root).toHaveAttribute('data-colour', /^[a-z]+$/, { timeout: 20_000 });
  const colour = await root.getAttribute('data-colour');
  await expect(page.locator('.cc-persona-button__button')).toHaveAttribute('data-colour', colour);
  await openOnboardingStrip(page);
  await introCard(page).locator('.circle-screen__onb-btn').first().click();
  await page.locator('.circle-intro__next').click();
  const deck = page.locator('.circle-intro');
  await expect(deck).toHaveAttribute('data-card', 'look');
  await expect(deck.locator('.circle-intro__looks [aria-pressed="true"]')).toHaveAttribute('data-choice', 'neutral');
  await expect(deck.locator('.circle-intro__evening input')).toBeChecked();
  await deck.locator('.circle-intro__looks [data-choice="warm"]').click();
  await expect(root, 'Warm stays Warm in the evening too').toHaveAttribute('data-look', 'warm');
  await expect(deck.locator('.circle-intro__looks [aria-pressed="true"]')).toHaveAttribute('data-choice', 'warm');
  // the accent token is the person's colour, not the text colour
  const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-ink').trim());
  const ink = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ink').trim());
  expect(accent).not.toBe(ink);
  // a reload: the pre-paint hook stamps the look and colour before any module runs
  await page.reload({ waitUntil: 'domcontentloaded' });
  expect(await root.getAttribute('data-look')).toBe('warm');
  expect(await root.getAttribute('data-colour')).toBe(colour);
  await expect(page.locator('.circle-vandaag__head')).toBeVisible({ timeout: 20_000 });
  await expect(root, 'the register agrees once the agent is up').toHaveAttribute('data-look', 'warm');
  expect(errs).toEqual([]);
});
