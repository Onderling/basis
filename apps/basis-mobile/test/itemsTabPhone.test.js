// @reads-source: the circle screen has no test runtime (src/screens is excluded), so its wiring is read as text.
/**
 * The phone paints the circle's one Items tab the way web does, through the same shared functions: the tab bar marks
 * the tab a view sits in (itemsTabTarget: a kind's view is in Items), a tap opens a view through openTabView, and the
 * row of kinds comes from itemsKindsRow (none with one kind). Web's half is apps/basis/test/v2/itemsTabWeb.dom.test.js.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../src/screens/v2/CircleDetailScreen.js', import.meta.url)), 'utf8');

describe('the Items tab on the phone', () => {
  it('the tab bar marks the tab a view sits in, and a tap opens its view through the shared openTabView', () => {
    expect(src).toMatch(/<CircleTabs\s+tabs=\{tabs\}\s+active=\{itemsTabTarget\(activeTab\)\.tab\}[\s\S]{0,200}?onTab=\{openTab\} \/>/);
    expect(src).toMatch(/const openTab = \(tapped\) => \{\s+const id = openTabView\(tabs, tapped, activeTab\);/);
  });

  it('inside Items it paints the row of kinds from itemsKindsRow, each kind opening through the same tap', () => {
    expect(src).toMatch(/const kindsRow = itemsTabTarget\(activeTab\)\.tab === 'items' \? itemsKindsRow\(tabs\) : \[\];/);
    expect(src).toMatch(/<CircleTabs\s+tabs=\{kindsRow\}\s+active=\{activeTab\}\s+label=\{t\('circle.view.kinds_label'\)\}\s+testID="circle-detail-kinds"[\s\S]{0,120}?onTab=\{openTab\} \/>/);
  });

  it('a view the settings took away goes back to the conversation', () => {
    expect(src).toMatch(/if \(!tabViewOn\(tabs, activeTab\)\) setActiveTab\(DEFAULT_CIRCLE_TAB\);/);
  });
});
