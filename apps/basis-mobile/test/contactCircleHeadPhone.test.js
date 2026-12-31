/**
 * The help bot opened on the phone is its contact, not a circle page — the twin of basis
 * test/v2/contactCircleHead.dom.test.js. CircleDetail paints the shared head (`circleViewHead`): for the help circle
 * "‹ Contacts", the contact's name, no tab row, no member count and no "⋯"; its back (the head's link and Android's
 * back key) goes to Contacten, where its row is, not to the circle list.
 */
// @reads-source: RN screens have no test runtime (src/screens is excluded), so their wiring is read as text
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const screen = readFileSync(resolve(__dirname, '../src/screens/v2/CircleLauncherScreen.js'), 'utf8');
const detailFile = readFileSync(resolve(__dirname, '../src/screens/v2/CircleDetailScreen.js'), 'utf8');
const detail = detailFile.slice(detailFile.indexOf('function CircleDetail('), detailFile.indexOf('function renderBubblesWithDayDividers('));

describe('a contact opened from the inside, on the phone', () => {
  it('the detail paints the shared head: its tabs, its "⋯" and its member line follow the head', () => {
    expect(detail).toMatch(/const tabs = head\.tabs;/);
    expect(detail).toMatch(/button=\{head\.menu \? \{/);
    expect(detail).toMatch(/\{head\.memberLine && circle\.memberCount != null \? \(/);
  });

  it('its back goes where the head says: Contacten for a contact\'s conversation, else the circle list', () => {
    const leave = screen.slice(screen.indexOf('const leaveCircle = () => {'), screen.indexOf('};', screen.indexOf('const leaveCircle = () => {')));
    expect(leave).toMatch(/circleViewHead\(selected, t\)\.back\.to !== 'contacten'\) \{ closeCircle\(\); return; \}/);
    expect(leave).toMatch(/setView\('contacten'\)/);
    const el = screen.slice(screen.indexOf('<CircleDetail'), screen.indexOf('/>', screen.indexOf('onBack=', screen.indexOf('<CircleDetail'))));
    expect(el).toMatch(/onBack=\{leaveCircle\}/);
    expect(screen).toMatch(/if \(selected\) \{ leaveCircle\(\); return true; \}/);
  });
});
