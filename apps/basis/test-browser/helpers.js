/**
 * Shared Playwright helpers for the basis v2 app (index.html / circleApp).
 *
 * (The classic-shell + NKN cross-tab primitives — bootTabs/typeCmd/openThreadByName/waitForNknConnect/
 * expectBubbleSoon — were removed 2026-06-29 when the browser suite migrated off classic.html: their only
 * consumers (mesh-and-dm, multi-device-journeys) were retired, the NKN-cross-tab/DM flows having no v2 surface.)
 *
 * v2 DOM conventions: circle composer `.circle-view__composer-input` / `.circle-view__composer-send`,
 * bubbles `.circle-view__bubble`, launcher `.circle-tile` / `.circle-launcher__add` (+ its window's `.cc-add__row--new`), circles tab
 * `[data-tab="circles"]`, chat toggle `.circle-view__view-toggle-btn`.
 */
import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { yourNameOf } from '../src/v2/yourName.js';

// The wizard's last button, in every language the app ships — read from the locale files, so a reworded or newly
// keyed label cannot leave the walks clicking nothing (keyed in Dutch as "Kring maken", a copied regex missed it).
const CREATE_LABELS = ['en', 'nl'].map((l) =>
  JSON.parse(readFileSync(new URL(`../src/locales/circle.${l}.json`, import.meta.url), 'utf8')).wizard.create.create_button.text.toLowerCase());
const isCreateLabel = (s) => CREATE_LABELS.includes(String(s).trim().toLowerCase());

/** Boot the v2 app and open a circle chat composer. Resolves once `.circle-view__composer-input` is visible.
 *  Lifted from the per-spec `openCircleComposer` (circle-view-*.spec.js) so migrated specs share ONE boot. */
/**
 * Turn a circle's display name into the `circle id` the launcher tile actually shows.
 * The wizard requires lowercase letters, digits and hyphens, and the tile renders the ID — not the name.
 */
export function circleSlug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * Create a circle through the CREATE WIZARD.
 *
 * Circle creation used to be a `prompt()`, which is why every spec here did
 * `page.on('dialog', d => d.accept(name))`. It is now a five-step wizard — Identity · Governance · Rules ·
 * Offerings · Tech — ending in "Review →" then "Create circle". No dialog is ever raised, so the old
 * approach could not create a circle at all: it accepted a prompt that never appeared, then clicked a tile
 * that never existed.
 *
 * Only the two REQUIRED fields are filled (Name, Circle id); every other step is accepted as it comes, so
 * this helper keeps working when a step gains a field and fails loudly if a step gains a required one.
 */
/** Today's set-up cards sit in one closed strip (onboardingStrip.js): open it, once, before touching a card. */
export async function openOnboardingStrip(page) {
  const strip = page.locator('.circle-screen__onb-strip');
  await strip.waitFor({ timeout: 30_000 });
  if ((await strip.getAttribute('aria-expanded')) !== 'true') await strip.click();
}

/**
 * A row of the Circles "+ Add" window (`new`: Make a circle, `join`: I have an invitation): in the empty list itself,
 * else behind the header's one "+ Add". Opens the Circles tab first when the launcher is not showing. False when
 * neither is there.
 */
export async function openCircleAdd(page, id) {
  if (await page.locator('.circle-launcher__title').count() === 0) {
    await page.locator('[data-tab="circles"]').first().click();
    await page.locator('.circle-launcher__title').waitFor({ timeout: 15_000 }).catch(() => {});
  }
  const row = page.locator(`.cc-add__row--${id}`).first();
  if (!(await row.isVisible().catch(() => false))) {
    const add = page.locator('.circle-launcher__add').first();
    if (!(await add.count())) return false;
    await add.click();
  }
  await row.click();
  return true;
}

export async function createCircleViaWizard(page, name, { handle = 'founder', kind = 'household' } = {}) {
  // the app opens on Vandaag (the home) since 2026-10-15: "Make a circle" lives in the circles list's "+ Add" window
  await openCircleAdd(page, 'new');
  await page.waitForTimeout(3500);
  const inputs = page.locator('.cc-wizard-input:visible');
  await inputs.nth(0).fill(name);
  await fillFounderHandle(page, handle);
  // the kind, asked on the first step (never assumed): the household the specs were written against, unless named
  await page.locator(`.cc-wizard input[type=radio][value="${kind}"]:visible, input[type=radio][value="${kind}"]:visible`).first().check();
  // The id is NOT typed any more. It used to be `circleSlug(name)` filled into the wizard's second
  // field — which meant this helper MANUFACTURED the very collision the L49 walk went on to report:
  // two peers "independently" naming a circle the same thing shared an id because the harness had
  // given them one. The wizard now derives the id from the founder, and a walk that types one is
  // measuring itself (2026-08-28).
  for (let step = 0; step < 10; step += 1) {
    // the step's one primary button: Next on each step, the create button on the last
    const advance = page.locator('.cc-wizard-btn-primary:visible');
    if (await advance.count() === 0) break;
    const label = (await advance.first().textContent() ?? '').trim();
    await advance.first().click();
    await page.waitForTimeout(1500);
    if (isCreateLabel(label)) break;      // the last step; the invite panel follows
  }
  await page.waitForTimeout(4000);
  // Creating leaves the INVITE panel open ("Copy URL · Copy code · Done") on top of the launcher. The tile
  // exists behind it but is not clickable, which surfaces as a click timeout on an element Playwright can
  // see — the confusing kind. Dismiss it so the caller lands back on the launcher.
  const done = page.locator('button:visible').filter({ hasText: /^(done|klaar)$/i });
  if (await done.count()) { await done.first().click(); await page.waitForTimeout(1500); }
  return name;      // the id is the product's to derive; a caller matches on what a PERSON sees
}

/**
 * The create wizard asks the founder's own name on its first step when their profile has none — and a fresh
 * browser profile has none, so without this the first step's Next stays off and every walk that creates a
 * circle stops there. Filled only when the field is shown; a profile that already has a handle is not asked.
 */
export async function fillFounderHandle(page, handle = 'founder') {
  const field = page.locator('.cc-wizard-handle-input:visible');
  if (await field.count()) { await field.first().fill(handle); await page.waitForTimeout(300); }
}

/** Boot the v2 app and open a circle chat composer for OUR circle, creating it if needed.
 *  Lifted from the per-spec `openCircleComposer` so every spec shares ONE boot. */
/**
 * Turn the per-circle TASKS feature on, through the settings surface a person would use.
 *
 * A circle created through the wizard has tasks OFF — that is the intended default, asserted by its own
 * test. So anything exercising `@assistant add X` has to enable it first, or the bot correctly answers
 * "That isn't turned on for this circle" and no task is ever created. Three specs assumed tasks-on because
 * they used to inherit whatever circle they happened to land in.
 */
export async function enableTasksFeature(page, on = true) {
  await page.locator('.circle-view__more').click();
  await page.locator('.circle-view__more-item[data-action="settings"]').click();
  await page.waitForTimeout(800);
  const box = page.locator('input[data-feature="tasks"]');
  await expect(box).toBeVisible({ timeout: 5000 });
  // Both directions. A gate is only proven by watching it CLOSE as well as open, and which way a
  // feature happens to start is a product decision that moves (tasks went on by default on 2026-09-08).
  // A test that reads the default as if it were the rule goes stale every time someone changes their
  // mind; one that toggles proves the mechanism whatever the default is.
  if (on && !(await box.isChecked())) await box.check();
  if (!on && (await box.isChecked())) await box.uncheck();
  await page.locator('.circle-settings__save').click();   // the toggle alone only edits local state
  await page.waitForTimeout(800);
  const back = page.locator('.circle-settings__back');
  if (await back.count()) { await back.click(); await page.waitForTimeout(800); }
  const chat = page.locator('.circle-view__view-toggle-btn', { hasText: 'Chat' });
  if (await chat.count()) { await chat.click(); await page.waitForTimeout(800); }
}

/**
 * The things a circle keeps (tasks, lists) are kinds inside its one Items tab. This opens Items and, when it shows a
 * row of kinds (two or more), the given kind. The Items tab names its kinds in `data-kinds`, so whether a kind is on
 * reads without opening it: `itemsKindTab(page, 'lists')`.
 */
export function itemsKindTab(page, kind) {
  return page.locator(`.circle-view__tab[data-tab="items"][data-kinds~="${kind}"]`);
}
export async function openItemsKind(page, kind) {
  await itemsKindTab(page, kind).click();
  const k = page.locator(`.circle-view__kind[data-tab="${kind}"]`);
  if (await k.count()) await k.click();
}

export async function bootCircle(page, circleName = 'Test Circle', { tasks = false } = {}) {
  await page.goto('/');
  await page.waitForTimeout(2500);
  await page.locator('[data-tab="circles"]').click();
  await page.waitForTimeout(1500);

  // Open OUR circle by id — never "the first tile".
  //
  // Two product changes broke this and the suite was not run afterwards, so it went unnoticed:
  //   • help-circle provisioning (2026-07-18) means a fresh profile ALWAYS has one circle, so the old
  //     `if (no tiles) create` never fired and every spec silently ran inside Help — where the bot answers
  //     help topics and the deterministic gates do not apply;
  //   • circle creation became a wizard, so the `prompt()` these specs accepted is never raised.
  // Selecting by NAME is the contract now. It used to select by the slugified id, which worked only
  // because the id WAS the name slugified — the very coupling that let two unrelated circles share an
  // identity (fixed 2026-08-28: the id is derived from the founder). A test that names its circle still
  // cannot be quietly re-pointed at a different one, which was the point.
  const mine = page.locator('.circle-tile', { hasText: circleName });
  if (await mine.count() === 0) await createCircleViaWizard(page, circleName);
  await mine.first().click();
  await page.waitForTimeout(2500);
  // The chat/scherm pill is GONE from the shipping surface — `ALPHA_VIEW_MODES` is `['chat']`, and
  // `circleView` paints the toggle only when there is more than one mode. Clicking it unguarded made
  // 17 specs fail with `waiting for locator('.circle-view__view-toggle-btn')` on a circle that was
  // open, with its composer visible: the app was fine and the harness was reaching for a control the
  // alpha cut removed (PR #68, 2026-09-08). Ten lines up, `enableTasksFeature` already guards the same
  // click with `.count()` — this one did not, which is why the walk specs were unaffected and these
  // were not. Guarded the same way, so it works whether or not the pill comes back.
  const chatPill = page.locator('.circle-view__view-toggle-btn', { hasText: 'Chat' });
  if (await chatPill.count()) { await chatPill.click(); await page.waitForTimeout(1200); }
  await expect(page.locator('.circle-view__composer-input')).toBeVisible();
  if (tasks) await enableTasksFeature(page);
}

/** Send a circle composer line (explicit send button — no Enter/Escape dropdown dance). */
export async function sendCircle(page, text, settleMs = 2500) {
  await page.locator('.circle-view__composer-input').fill(text);
  await page.locator('.circle-view__composer-send').click();
  await page.waitForTimeout(settleMs);
}

/** All circle bubble texts (the v2 equivalent of reading #messages). */
export async function circleBubbles(page) {
  return page.locator('.circle-view__bubble').allTextContents();
}

/**
 * FILL "YOUR NAME" ONLY ONCE THE EDITOR HAS PAINTED THE STORED NAME. The editor paints at once with an empty field and
 * again when the stored profile arrives (`profileBasics.js`: `data-drawn` is what it painted). A fill that lands between
 * the two loses its selection to the second paint and its text goes after the stored name ("founder" + "Anna 02po",
 * seen in CI on 2026-12-28). So this waits until `data-drawn` is the name the editor loads (`getMyProfile`, read as the
 * field reads it, `yourNameOf`), fills, and checks the field holds exactly the new name.
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 * @param {{ scope?: string }} [o]  a selector the field sits in (e.g. `.cc-persona-editor`)
 */
export async function fillProfileNameAfterLoad(page, name, { scope = '' } = {}) {
  const field = page.locator(`${scope ? `${scope} ` : ''}.cc-profile__name`).first();
  const profile = (await page.evaluate(() => window.onderlingCall('pinboard', 'getMyProfile', {})))?.entry ?? {};
  await expect(field, 'the editor has painted the stored name').toHaveAttribute('data-drawn', yourNameOf(profile), { timeout: 20_000 });
  await field.fill(name);
  await expect(field, 'the name field holds exactly what was typed').toHaveValue(name);
}
