/**
 * One "Items" tab over the kinds of things a circle keeps. The Tasks and Lists tabs became kinds inside it, each kind
 * keeping today's view; a navigation that names an old tab lands on Items with that kind chosen, through one shared
 * function (`itemsTabTarget`), on both shells.
 */
import { describe, it, expect } from 'vitest';
import {
  buildCircleTabs, itemsTabTarget, openTabView, tabViewOn, itemsKindsRow, DEFAULT_CIRCLE_TAB,
} from '../../src/v2/circleTabs.js';
import { DEFAULT_CIRCLE_POLICY } from '../../src/v2/circlePolicy.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const both = { features: { chat: true, noticeboard: true, tasks: true, lists: true, memberDirectory: true } };
const tasksOnly = { features: { chat: true, noticeboard: true, tasks: true, lists: false, memberDirectory: true } };
const none = { features: { chat: true, noticeboard: true, tasks: false, lists: false, memberDirectory: true } };

describe('the Items tab', () => {
  it('the default circle has Chat · Noticeboard · Items · Members', () => {
    expect(buildCircleTabs(DEFAULT_CIRCLE_POLICY).map((x) => x.id)).toEqual(['conversation', 'noticeboard', 'items', 'members']);
  });

  it('with tasks and lists off there is no Items tab; with one on there is, and no kinds row', () => {
    expect(buildCircleTabs(none).map((x) => x.id)).not.toContain('items');
    const tabs = buildCircleTabs(tasksOnly);
    expect(tabs.find((x) => x.id === 'items').kinds.map((k) => k.id)).toEqual(['tasks']);
    expect(itemsKindsRow(tabs)).toEqual([]);
  });

  it('with both on the kinds row shows Tasks and Lists, each with its own label', () => {
    const t = (k) => `T:${k}`;
    const row = itemsKindsRow(buildCircleTabs(both, t));
    expect(row.map((k) => [k.id, k.label])).toEqual([['tasks', 'T:circle.tabs.tasks'], ['lists', 'T:circle.tabs.lists']]);
  });

  it('a navigation to an old tab lands on Items with that kind chosen', () => {
    expect(itemsTabTarget('tasks')).toEqual({ tab: 'items', kind: 'tasks' });
    expect(itemsTabTarget('lists')).toEqual({ tab: 'items', kind: 'lists' });
    expect(itemsTabTarget('members')).toEqual({ tab: 'members', kind: null });
    expect(itemsTabTarget(null)).toEqual({ tab: DEFAULT_CIRCLE_TAB, kind: null });
  });

  it('opening Items keeps the kind that was open, else the first kind of this circle', () => {
    const tabs = buildCircleTabs(both);
    expect(openTabView(tabs, 'items', 'lists')).toBe('lists');
    expect(openTabView(tabs, 'items', 'conversation')).toBe('tasks');
    expect(openTabView(buildCircleTabs({ features: { ...both.features, tasks: false } }), 'items', 'tasks')).toBe('lists');
    expect(openTabView(tabs, 'members', 'lists')).toBe('members');
  });

  it('a view is on only when its tab, and its kind, are in this circle', () => {
    expect(tabViewOn(buildCircleTabs(both), 'lists')).toBe(true);
    expect(tabViewOn(buildCircleTabs(tasksOnly), 'lists')).toBe(false);
    expect(tabViewOn(buildCircleTabs(tasksOnly), 'members')).toBe(true);
    expect(tabViewOn(buildCircleTabs(none), 'tasks')).toBe(false);
  });

  it('"Items" is the word in en and nl', () => {
    expect(en.tabs.items?.text).toBe('Items');
    expect(nl.tabs.items?.text).toBe('Items');
  });
});
