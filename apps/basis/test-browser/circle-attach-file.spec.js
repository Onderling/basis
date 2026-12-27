/**
 * A CIRCLE'S "+" OFFERS A PHOTO. The circle's attach menu is built when the circle opens; its sealed-media path
 * resolves a moment later. The menu was never rebuilt when it did, so the file entry ("Bestand") stayed out of the
 * "+" while the composer had the media pipeline all along — no photo could be attached in a circle (2026-10-24).
 * The photo then posts: the composer shows it as a media chip.
 *
 *   PEER_TEST_PORT=5273 npx playwright test --project=no-relay test-browser/circle-attach-file.spec.js
 */
import { test, expect } from '@playwright/test';
import { bootCircle } from './helpers.js';

test.setTimeout(120_000);

test('the circle "+" offers the file entry, and a picked photo posts', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await bootCircle(page, 'Foto Kring');
  const plus = page.locator('.circle-view__attach').first();
  await expect(plus).toBeVisible({ timeout: 20_000 });
  const fileEntry = page.locator('.circle-view__attach-item[data-op-id="embed-file"]');
  await expect.poll(async () => { if (!(await fileEntry.count())) { await page.keyboard.press('Escape'); await plus.click(); } return fileEntry.count(); },
    { timeout: 20_000, message: 'the "+" offers the file entry' }).toBeGreaterThan(0);

  // a small PNG: the encoder's input
  const png = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 64, 48);
    return Array.from(atob(c.toDataURL('image/png').split(',')[1]), (ch) => ch.charCodeAt(0));
  }));
  if (await fileEntry.isHidden()) await plus.click();
  const chooser = page.waitForEvent('filechooser', { timeout: 15_000 });
  await fileEntry.first().click();
  await (await chooser).setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png });
  // the picture in its line: its thumbnail, then its name once and what it is in words (Frits 2026-12-27)
  const pic = page.locator('.circle-view__bubble .circle-view__file').last();
  await expect(pic.locator('img.cc-media-thumb'), 'the photo posted with its thumbnail').toBeVisible({ timeout: 30_000 });
  await expect(pic.locator('.circle-view__file-name')).toHaveText('foto.png');
  const bubble = page.locator('.circle-view__bubble').filter({ has: page.locator('.circle-view__file') }).last();
  const said = await bubble.innerText();
  expect(said.split('foto.png').length - 1, 'the name said once').toBe(1);
  expect(said, 'no mime, no pixel size, no kind icon').not.toMatch(/image\/png|\d+×\d+|📷|📎/);
  expect(errs).toEqual([]);
});

// A PDF in a circle (the alpha file types): it posts, its line says its name and what it is, and a tap on the name opens
// it as itself (a link the browser opens), never as a broken picture.
test('a picked PDF posts, says "PDF document", and opens as itself', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await bootCircle(page, 'Pdf Kring');
  const plus = page.locator('.circle-view__attach').first();
  await expect(plus).toBeVisible({ timeout: 20_000 });
  const fileEntry = page.locator('.circle-view__attach-item[data-op-id="embed-file"]');
  await expect.poll(async () => { if (!(await fileEntry.count())) { await page.keyboard.press('Escape'); await plus.click(); } return fileEntry.count(); },
    { timeout: 20_000, message: 'the "+" offers the file entry' }).toBeGreaterThan(0);
  if (await fileEntry.isHidden()) await plus.click();
  const chooser = page.waitForEvent('filechooser', { timeout: 15_000 });
  await fileEntry.first().click();
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  await (await chooser).setFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: pdf });
  // the filled chat: a file is said in words in the bubble — its name, then what it is — and its name opens it
  const file = page.locator('.circle-view__bubble .circle-view__file').last();
  await expect(file.locator('.circle-view__file-kind'), 'the line says what the file is').toContainText(/PDF/, { timeout: 30_000 });
  await expect(file.locator('.circle-view__file-name'), 'the line says the file\'s name, not its media id').toHaveText('notes.pdf');
  await file.locator('.circle-view__file-name').click();
  const open = page.locator('.cc-media-lightbox a.cc-media-lightbox__open');
  await expect(open, 'View opens the PDF as itself').toBeVisible({ timeout: 15_000 });
  expect(await page.locator('.cc-media-lightbox img').count()).toBe(0);
  expect(errs).toEqual([]);
});
