/**
 * A circle USED by two real apps, as a person uses it: a list and a task the founder makes reach the member, and a
 * member's settings proposal is decided by the founder and reaches the member. Shared by the walks that make a circle
 * and then use it (each circle kind, walk-circle-kinds; the shared-pod circle, walk-circle-types-pod), so a move is
 * written once and every circle type is used the same way.
 */
import { expect } from '@playwright/test';
import { gotoCircles, openCircleMatching, openMore } from './peerHarness.js';
import { call } from './podWalk.js';

// a PERSON's act, as a tap on a button makes it: the door the circle's switches are asked at (circleActGate.js)
export const tap = (page, app, opId, args = {}) => page.evaluate(([a, o, g]) => window.onderlingCall?.(a, o, g, { door: 'tap' }), [app, opId, args]);
export const refused = (r) => !!(r?.error || r?.ok === false || r?.refused);
export const featureOn = (page, circleId, f) => page.evaluate(async ({ cid, f }) => {
  try { const p = await window.onderlingCirclePolicy?.get(cid); return p?.features?.[f] === true; } catch { return null; }
}, { cid: circleId, f });

/** The member has a task with this text in the circle (read through the member's own app). */
export const memberHasTask = async (page, circleId, text) => ((await call(page, 'tasks', 'listOpen', { circleId }))?.items ?? []).some((r) => r.text === text);

/**
 * The founder makes a list by a tap; with `on` it reaches the member, else it is refused.
 * @returns {Promise<void>}
 */
export async function listReaches(A, B, circleId, title, { on = true, what = 'circle' } = {}) {
  const made = await tap(A.page, 'lists', 'createList', { text: title, circleId });
  if (!on) {
    expect(refused(made), `a ${what} has lists off, yet a list was made: ${JSON.stringify(made)?.slice(0, 200)}`).toBe(true);
    return;
  }
  expect(refused(made), `a list in a ${what}: ${JSON.stringify(made)?.slice(0, 200)}`).toBe(false);
  await expect.poll(async () => JSON.stringify(await call(B.page, 'lists', 'listLists', { circleId })).includes(title),
    { timeout: 60_000, intervals: [2000], message: `the member does not have the list in a ${what}` }).toBe(true);
}

/** The founder adds a task by a tap; with `on` it reaches the member, else it is refused. */
export async function taskReaches(A, B, circleId, text, { on = true, what = 'circle', timeout = 60_000 } = {}) {
  const made = await tap(A.page, 'tasks', 'addTask', { circleId, text });
  if (!on) {
    expect(refused(made), `a ${what} has tasks off, yet a task was made: ${JSON.stringify(made)?.slice(0, 200)}`).toBe(true);
    return;
  }
  expect(refused(made), `a task in a ${what}: ${JSON.stringify(made)?.slice(0, 200)}`).toBe(false);
  await expect.poll(() => memberHasTask(B.page, circleId, text),
    { timeout, intervals: [2000], message: `the member does not have the task in a ${what}` }).toBe(true);
}

/**
 * A decision: the member proposes a settings change (one feature switched), the founder takes it over on its own
 * settings screen, and the change is the circle's on the member's device.
 */
export async function proposalDecided(A, B, circleId, re, { what = 'circle' } = {}) {
  const inCircle = async (page) => { if (!(await page.locator('.circle-view__more').count())) await openCircleMatching(page, re); };
  await gotoCircles(B.page); await inCircle(B.page);
  expect(await openMore(B.page, 'settings')).toBe(true);
  const save = B.page.locator('.circle-settings__save');
  await expect(save, "a member's Save proposes").toHaveAttribute('data-propose', 'true', { timeout: 30_000 });
  const box = B.page.locator('input[data-feature]:not([data-feature="chat"])').first();
  const feature = await box.getAttribute('data-feature');
  const was = await box.isChecked();
  if (was) await box.uncheck(); else await box.check();
  await save.click();
  await expect(B.page.locator('.cc-act-state[data-state="done"]')).toContainText(/Voorstel verstuurd|Proposal sent/, { timeout: 10_000 });
  await gotoCircles(A.page); await inCircle(A.page);
  await expect.poll(async () => {
    if (await A.page.locator('.circle-settings__back').count()) await A.page.locator('.circle-settings__back').first().click();
    await A.page.waitForTimeout(500);
    await inCircle(A.page);
    await openMore(A.page, 'settings');
    return A.page.locator('.circle-settings__proposal-yes').count();
  }, { timeout: 150_000, intervals: [5_000], message: `the founder is not asked about the member's proposal in a ${what}` }).toBeGreaterThan(0);
  await A.page.locator('.circle-settings__proposal-yes').first().click();
  await expect.poll(() => featureOn(B.page, circleId, feature), { timeout: 120_000, message: `the decided change did not reach the member in a ${what}` }).toBe(!was);
}
