/**
 * ANOTHER NAME IN ONE CIRCLE: the join fold's optional mask (decision 2026-11-06; Frits 2026-11-30: one persona name
 * everywhere, another only by choice). Measured first, before the fix: the typed name renamed the person in every
 * circle. Now asserted, over a real relay, two web apps:
 *   (1) Bea (named "Bea" under Me) joins Een under her own name and Twee as "Masker". What Anna's device RECEIVED for
 *       Bea in Twee (the folded member-props, `said`) holds "Masker" and none of Bea's names; Een holds "Bea"; Bea's
 *       own profile is still "Bea".
 *   (2) Bea renames herself under Me to "Beatrix": Een says Beatrix, Twee still says Masker.
 *   (3) Bea clears Twee's own name: Twee says Beatrix again (a roster statement like any other).
 *
 *   PEER_TEST_PORT=5273 PEER_TEST_RELAY=ws://127.0.0.1:8797 npx playwright test --project=relay test-browser/walk-another-name-one-circle.spec.js
 */
import { test, expect } from '@playwright/test';
import { openCircleAdd } from './helpers.js';
import {
  bootPeer, teardown, gotoCircles, createCircle, openCircleMatching, toChat, getInvite, log, shot,
} from './peerHarness.js';
import { nameMe } from './contactsWalk.js';

const R1 = process.env.PEER_TEST_RELAY || '';
test.skip(!R1, 'needs PEER_TEST_RELAY');

/** The join wizard walked as a person does; `another` is typed in the fold's name field (opened by its summary). */
async function join(page, inviteUri, { another = null, tag }) {
  await gotoCircles(page);
  page.once('dialog', (d) => d.accept(inviteUri));
  await openCircleAdd(page, 'join');   // I have an invitation: in the empty list, else in the "+ Add" window
  await page.waitForTimeout(2500);
  const card = page.locator('.cc-mydata-modal__card');
  const rules = card.locator('.cc-wizard-check input[type="checkbox"]').first();
  if (await rules.count()) await rules.check().catch(() => {});
  await card.locator('.cc-wizard-btn-primary').first().click().catch(() => {});
  await page.waitForTimeout(1200);
  const priv = card.locator('.cc-wizard-check input[type="checkbox"]');
  for (let i = 0; i < await priv.count(); i += 1) await priv.nth(i).check().catch(() => {});
  await card.locator('.cc-wizard-btn-primary').first().click().catch(() => {});
  await page.waitForTimeout(1200);
  if (another) {
    const fold = card.locator('details.cc-wizard-fold');
    if (!(await fold.evaluate((d) => d.open).catch(() => false))) await fold.locator('summary').click();
    await card.locator('.cc-wizard-handle-input:visible').first().fill(another);
    await page.waitForTimeout(400);
  }
  await shot(page, `${tag}-step3`);
  await card.locator('.cc-wizard-submit').first().click().catch(() => {});
  for (let i = 0; i < 26; i += 1) {
    await page.waitForTimeout(2500);
    if (!(await page.locator('.cc-mydata-modal__card').count())) return true;
  }
  return false;
}

/** The circle id a page holds under a name. */
async function circleIdNamed(page, re) {
  const names = await page.evaluate(async () => (await window.onderlingCall?.('pinboard', 'listMyCircles', {}))?.names ?? {});
  return Object.entries(names).find(([, name]) => re.test(String(name ?? '')))?.[0] ?? null;
}

/** What `page` received from the other member in a circle: the folded statements (`said`) of every row but its own. */
async function saidByOthers(page, groupId) {
  return page.evaluate(async (gid) => {
    const me = (await window.onderlingCall?.('pinboard', 'getMyProfile', { groupId: gid }))?.entry?.webid ?? null;
    const rows = (await window.onderlingCall?.('pinboard', 'listGroupMembers', { groupId: gid }))?.members ?? [];
    return rows.filter((r) => (r?.webid ?? r?.ref) !== me).map((r) => r?.said ?? {});
  }, groupId);
}

/** Polled until `ok(said)` holds for some other member's row, or the tries run out; the last reading is returned. */
async function waitForSaid(page, groupId, ok, { tries = 20, every = 2500 } = {}) {
  let last = [];
  for (let i = 0; i < tries; i += 1) {
    last = await saidByOthers(page, groupId);
    if (last.some(ok)) return last;
    await page.waitForTimeout(every);
  }
  return last;
}

/** The name card under Me writes the display name (the handle only when there is none): either field says the rename. */
const saysBeatrix = (s) => s.handle === 'Beatrix' || s.displayName === 'Beatrix';

test('a name typed as "another name in this circle" stays in that circle', async ({ browser }) => {
  test.setTimeout(600_000);
  let A = null; let B = null;
  try {
    A = await bootPeer(browser, 'A'); B = await bootPeer(browser, 'B');
    await nameMe(A.page, 'Anna'); await nameMe(B.page, 'Bea');

    await gotoCircles(A.page); await createCircle(A.page, 'Kring Een'); await openCircleMatching(A.page, /kring een/i); await toChat(A.page);
    expect(await join(B.page, await getInvite(A.page, 'een-invite'), { tag: 'een' })).toBe(true);
    await gotoCircles(A.page); await createCircle(A.page, 'Kring Twee'); await openCircleMatching(A.page, /kring twee/i); await toChat(A.page);
    expect(await join(B.page, await getInvite(A.page, 'twee-invite'), { another: 'Masker', tag: 'twee' })).toBe(true);

    const een = await circleIdNamed(A.page, /kring een/i);
    const twee = await circleIdNamed(A.page, /kring twee/i);
    expect(een && twee).toBeTruthy();

    // (1) what LEFT Bea's device for Twee is the mask only
    const tweeSaid = await waitForSaid(A.page, twee, (s) => s.handle === 'Masker');
    log('Anna received in Twee', 'INFO', JSON.stringify(tweeSaid));
    expect(tweeSaid.some((s) => s.handle === 'Masker')).toBe(true);
    expect(JSON.stringify(tweeSaid)).not.toMatch(/Bea/);
    const eenSaid = await waitForSaid(A.page, een, (s) => s.handle === 'Bea');
    expect(eenSaid.some((s) => s.handle === 'Bea')).toBe(true);
    const bProfile = await B.page.evaluate(async () => (await window.onderlingCall?.('pinboard', 'getMyProfile', {}))?.entry ?? null);
    expect(bProfile?.handle).toBe('Bea');

    // (2) a rename under Me reaches Een, not Twee
    await nameMe(B.page, 'Beatrix');
    const eenAfter = await waitForSaid(A.page, een, saysBeatrix);
    expect(eenAfter.some(saysBeatrix)).toBe(true);
    const tweeAfter = await saidByOthers(A.page, twee);
    log('Anna received in Twee after the rename', 'INFO', JSON.stringify(tweeAfter));
    expect(tweeAfter.some((s) => s.handle === 'Masker')).toBe(true);
    expect(JSON.stringify(tweeAfter)).not.toMatch(/Bea/);

    // (3) clearing Twee's own name brings the persona's name back there
    const tweeOnB = await circleIdNamed(B.page, /kring twee/i);
    const cleared = await B.page.evaluate(async (cid) => window.onderlingCall?.('agents', 'setProfileCircleMembership', { id: 'default', circleId: cid, chosenName: { handle: null, at: Date.now() } }), tweeOnB);
    expect(cleared?.ok).toBe(true);
    const tweeCleared = await waitForSaid(A.page, twee, saysBeatrix);
    log('Anna received in Twee after the clear', 'INFO', JSON.stringify(tweeCleared));
    expect(tweeCleared.some(saysBeatrix)).toBe(true);
  } finally {
    await teardown([A, B].filter(Boolean));
  }
});
