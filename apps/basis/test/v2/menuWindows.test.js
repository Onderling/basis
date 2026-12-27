/**
 * A circle's three menus — the "⋯", the composer's "+" and the circle's long-press (right-click on web) menu — are the
 * one shared window with rows in it. What rows each holds, in what order, and how a row looks (opens a place, destroys,
 * cannot be used yet and says why, has its own "Pin to +") is decided here once, for both shells.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import basisManifest from '../../manifest.js';
import { menuRowParts, ROW_OPENS_MARK } from '../../src/v2/uiParts.js';
import { moreMenuRows, tileMenuRows, attachMenuRows, messageMenuRows } from '../../src/v2/menuWindows.js';
import { circleActions, circleActionsMobile } from '../../src/v2/actionProjection.js';
import { initLocalisation, t } from '../../src/localisation.js';

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });

describe('a menu row (the row part, inside the window)', () => {
  it('a row that opens a place ends in "›"; an act does not', () => {
    expect(menuRowParts({ label: 'Circle settings', opens: true }).mark).toBe(ROW_OPENS_MARK);
    expect(menuRowParts({ label: 'Mute' }).mark).toBeNull();
  });

  it('a row that destroys wears the danger colour', () => {
    expect(menuRowParts({ label: 'Leave circle', danger: true }).tone).toBe('danger');
    expect(menuRowParts({ label: 'Mute' }).tone).toBe('ink');
  });

  it('a row that cannot be used yet is grey, not pressable, and its grey line says why', () => {
    const p = menuRowParts({ label: 'Admin', opens: true, disabled: true, reason: 'Still reading who the admins are' });
    expect(p).toMatchObject({ tone: 'off', live: false, sub: 'Still reading who the admins are', mark: null, pin: null });
  });

  it('"Pin to +" is a text button of the row, dropped when it has no words or no act', () => {
    const onPin = () => {};
    expect(menuRowParts({ label: 'Appointment', pin: { label: 'Pin to +', onPin } }).pin).toEqual({ label: 'Pin to +', onPin });
    expect(menuRowParts({ label: 'Appointment', pin: { label: '', onPin } }).pin).toBeNull();
    expect(menuRowParts({ label: 'Appointment', pin: { label: 'Pin to +' } }).pin).toBeNull();
  });
});

describe('the "⋯" menu: the projected actions as rows', () => {
  it('every row opens a place; the header\'s back is not a row', () => {
    const rows = moreMenuRows(circleActions(basisManifest, { platform: 'web', isAdmin: true }));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.id)).not.toContain('back');
    expect(rows.every((r) => r.opens === true)).toBe(true);
  });

  it('while the roster is unknown an admin-only row is grey with the sentence that says why', () => {
    const rows = moreMenuRows(circleActions(basisManifest, { platform: 'web', isAdmin: null }));
    const greyed = rows.filter((r) => r.disabled);
    expect(greyed.length).toBeGreaterThan(0);
    for (const r of greyed) expect(typeof r.reasonKey).toBe('string');
  });

  it('web and phone get the same rows', () => {
    const web = moreMenuRows(circleActions(basisManifest, { platform: 'web', isAdmin: true })).map((r) => r.id);
    const phone = moreMenuRows(circleActionsMobile(basisManifest, { isAdmin: true })).map((r) => r.id);
    // the phone has a share screen web does not (a declared `platforms: ['mobile']` entry)
    expect(phone.filter((id) => id !== 'share')).toEqual(web);
  });
});

describe('the long-press menu of a circle: six rows', () => {
  const ids = (rows) => rows.map((r) => r.id);

  it('Invite, Pin to top, Mute, Put away, Settings, Leave — in that order', () => {
    expect(ids(tileMenuRows({ id: 'c1' }))).toEqual(['invite', 'pin', 'mute', 'put-away', 'settings', 'leave']);
  });

  it('"Put away" says what it means under it: out of the list, still a member', () => {
    const r = tileMenuRows({ id: 'c1' }).find((x) => x.id === 'put-away');
    expect(r.labelKey).toBe('circle.tile.menu.put_away');
    expect(r.subKey).toBe('circle.tile.menu.put_away_sub');
    expect(t('circle.tile.menu.put_away_sub')).toBe('Out of the list, still a member');
  });

  it('Leave is the danger colour; Invite and Settings open a place', () => {
    const rows = tileMenuRows({ id: 'c1' });
    expect(rows.find((x) => x.id === 'leave').danger).toBe(true);
    expect(rows.filter((x) => x.opens).map((x) => x.id)).toEqual(['invite', 'settings']);
  });

  it('the toggles say the way back once done', () => {
    const rows = tileMenuRows({ id: 'c1' }, { pinned: true, muted: true, putAway: true });
    const key = (id) => rows.find((x) => x.id === id).labelKey;
    expect([key('pin'), key('mute'), key('put-away')]).toEqual(['circle.tile.menu.unpin', 'circle.tile.menu.unmute', 'circle.tile.menu.take_out']);
    expect(rows.find((x) => x.id === 'put-away').subKey).toBeNull();
  });

  it('a circle this device does not hold has no "Put away" (that is the device\'s own opt-out)', () => {
    expect(ids(tileMenuRows({ id: 'c1' }, { notHere: true }))).not.toContain('put-away');
  });
});

describe('the composer\'s "+": one row per entry, "Pin to +" behind what can be pinned', () => {
  const entries = [
    { opId: 'embed-file', appOrigin: 'basis', label: 'circle.attach.file', via: 'media' },
    { opId: 'embed-time', appOrigin: 'basis', label: 'circle.attach.time' },
    { opId: 'postRequest', appOrigin: 'basis', label: 'Lend something out', args: { intent: 'lend' } },
  ];

  it('a row per entry, in order, none opening a place', () => {
    const rows = attachMenuRows(entries, { canPin: true });
    expect(rows.map((r) => r.entry.opId)).toEqual(['embed-file', 'embed-time', 'postRequest']);
    expect(rows.every((r) => !r.opens)).toBe(true);
  });

  it('an entry that fixes its args is not pinned (a bookmark is an address only)', () => {
    const rows = attachMenuRows(entries, { canPin: true });
    expect(rows.map((r) => r.pin)).toEqual([true, true, false]);
  });

  it('nothing is pinned where the host wired no pin; the file only where a bookmark can open the picker', () => {
    expect(attachMenuRows(entries, { canPin: false }).some((r) => r.pin)).toBe(false);
    expect(attachMenuRows(entries, { canPin: true, pinsFile: false }).map((r) => r.pin)).toEqual([false, true, false]);
  });

  it('the window is titled for where it adds', () => {
    expect(t('circle.view.attach_title', { name: 'Club Zuid' })).toBe('Add to Club Zuid');
  });
});

describe('a message\'s long-press menu (a right-click on web): what can be done with someone else\'s line', () => {
  const line = (over = {}) => ({ id: 'm1', actor: 'addr-noa', type: 'chat-message', event: { actor: 'addr-noa', type: 'chat-message', payload: { kind: 'chat-message', text: 'hoi' } }, ...over });

  it('another person\'s line: "Report message" (to the circle\'s admins, governance) — the bubble holds no button for it', () => {
    const rows = messageMenuRows(line(), { mine: false, canReport: true });
    expect(rows).toEqual([{ id: 'report', labelKey: 'circle.governance.report_message', subKey: null, opens: false, danger: false }]);
    expect(t(rows[0].labelKey)).not.toBe(rows[0].labelKey);
  });

  it('never on my own line, never on the app\'s, never when the host cannot file a report', () => {
    expect(messageMenuRows(line(), { mine: true, canReport: true })).toEqual([]);
    expect(messageMenuRows(line({ senderSelf: true }), { canReport: true })).toEqual([]);
    expect(messageMenuRows(line({ actor: 'bot' }), { canReport: true })).toEqual([]);
    expect(messageMenuRows(line({ event: { actor: 'bot', payload: { kind: 'chat-message' } } }), { canReport: true })).toEqual([]);
    expect(messageMenuRows(line(), { canReport: false })).toEqual([]);
    expect(messageMenuRows(line({ id: null }), { canReport: true })).toEqual([]);
  });

  it('only a person\'s chat line: a notice the app renders is not a message to report', () => {
    expect(messageMenuRows(line({ type: 'membership-notice', event: { payload: { kind: 'membership-notice' } } }), { canReport: true })).toEqual([]);
  });
});
