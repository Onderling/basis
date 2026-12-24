// @vitest-environment happy-dom
/**
 * "Pas aan": the customise sheet's model (shared by both shells) and its acts, each one a screen op — driven here
 * through the real ops over a book, and through the web painter's controls.
 */
import { describe, it, expect, vi } from 'vitest';
import { createObjectVersionsAdapter } from '@onderling/kring-host/objectVersionsStorage';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createUserScreenStore, getActiveScreen } from '../../src/v2/userScreens.js';
import { createScreenOps } from '../../src/v2/screenOps.js';
import { ensureVandaagBook, customiseModel, customiseOp, expandedPage, EXPANDED_LIMIT, circlesWords } from '../../src/v2/vandaag.js';
import { EventLog } from '../../src/eventLog.js';
import { renderVandaagCustomise, CUSTOMISE_UI_START } from '../../web/v2/vandaagCustomise.js';

const t = (k) => k;
let clock = 1;
const world = async () => {
  let book = null;
  const store = createUserScreenStore({
    io: { load: async () => book, save: async (b) => { book = b; } },
    versions: createObjectVersionsAdapter({ storeName: 'screens', backend: createMemoryBackend(), now: () => (clock += 10) }),
  });
  await ensureVandaagBook({ store, t });
  const ops = createScreenOps({ store, log: new EventLog({ initial: [], muted: [] }), actor: 'me' });
  const act = async (a, args) => { const { opId, args: opArgs } = customiseOp(a, args); return ops[opId](opArgs); };
  return { store, act };
};

describe('Pas aan', () => {
  it('the model lists the page\'s blocks with their controls, and what may be added (the person\'s pages only)', async () => {
    const { store } = await world();
    const m = customiseModel(await store.get());
    // the first steps on top (the onboarding strip, no settings of its own), then the day
    expect(m.blocks.map((b) => b.type)).toEqual(['onboarding', 'calendar', 'tasks', 'circlesUnread']);
    expect(m.blocks[0].controls.map((c) => c.kind)).toEqual([]);
    expect(m.blocks[1].controls.map((c) => c.kind)).toEqual(['horizonDays', 'limit']);
    expect(m.blocks[2].controls.map((c) => c.kind)).toEqual(['scope', 'limit', 'withinDays']);
    expect(m.blocks[0].canUp).toBe(false);
    expect(m.addable.map((a) => a.type)).not.toContain('rules');
    expect(m.addable.every((a) => a.descriptionKey.startsWith('circle.recipe.block_desc.'))).toBe(true);
    expect(m.canRemovePage).toBe(false);
  });

  it('every act is a screen op: move, configure, add, remove, page acts, undo', async () => {
    const { store, act } = await world();
    let m = customiseModel(await store.get());
    const base = { pageId: m.pageId };
    await act('down', { ...base, blockId: m.blocks[1].blockId, index: 1 });
    expect(getActiveScreen(await store.get()).blocks.map((b) => b.type)).toEqual(['onboarding', 'tasks', 'calendar', 'circlesUnread']);
    m = customiseModel(await store.get());
    await act('config', { ...base, blockId: m.blocks[2].blockId, kind: 'horizonDays', value: 30 });
    expect(getActiveScreen(await store.get()).blocks[2].config.horizonDays).toBe(30);
    await act('add', { ...base, type: 'text' });
    expect(getActiveScreen(await store.get()).blocks.map((b) => b.type)).toContain('text');
    await act('rename-page', { ...base, name: 'Mijn dag' });
    expect(getActiveScreen(await store.get()).name).toBe('Mijn dag');
    await act('undo', {});
    expect(getActiveScreen(await store.get()).name).not.toBe('Mijn dag');
    await act('add-page', { name: 'Werk' });
    expect((await store.get()).screens).toHaveLength(2);
  });

  it('the filters: a block narrows to some of the page\'s circles, labels only where the type carries them, a relative date', async () => {
    const { store, act } = await world();
    const circles = [{ id: 'a', name: 'Thuis' }, { id: 'b', name: 'Werk' }];
    let m = customiseModel(await store.get(), { circles });
    expect(m.blocks.find((b) => b.type === 'calendar').controls.find((c) => c.kind === 'circleIds')?.options.map((o) => o.value)).toEqual(['a', 'b']);
    expect(m.blocks.some((b) => b.controls.some((c) => c.kind === 'labels')), 'no block on the first page carries labels').toBe(false);
    await act('add', { pageId: m.pageId, type: 'notes' });
    m = customiseModel(await store.get(), { circles });
    const notes = m.blocks.find((b) => b.type === 'notes');
    expect(notes.controls.map((c) => c.kind)).toEqual(['limit', 'circleIds', 'labels', 'withinDays']);
    await act('config', { pageId: m.pageId, blockId: notes.blockId, kind: 'labels', value: 'Werk, thuis ,werk' });
    await act('config', { pageId: m.pageId, blockId: notes.blockId, kind: 'circleIds', value: ['b'] });
    const cfg = getActiveScreen(await store.get()).blocks.find((b) => b.type === 'notes').config;
    expect(cfg.labels).toEqual(['werk', 'thuis']);
    expect(cfg.circleIds).toEqual(['b']);
    // one circle on the page: nothing to narrow to
    expect(customiseModel(await store.get(), { circles: [circles[0]] }).blocks[0].controls.some((c) => c.kind === 'circleIds')).toBe(false);
  });

  it('"meer" opens one block whole: that block only, its cap lifted', async () => {
    const { store } = await world();
    const page = getActiveScreen(await store.get());
    const whole = expandedPage(page, page.blocks[1].id);
    expect(whole.blocks).toHaveLength(1);
    expect(whole.blocks[0].config.limit).toBe(EXPANDED_LIMIT);
    expect(expandedPage(page, 'nope')).toBe(null);
  });

  it('the pages as tabs, the page\'s own circles, and each control\'s form: a short choice, a list row, a field', async () => {
    const { store, act } = await world();
    const circles = [{ id: 'a', name: 'Thuis' }, { id: 'b', name: 'Werk' }];
    let m = customiseModel(await store.get(), { circles });
    expect(m.pages).toEqual([{ id: m.pageId, name: expect.any(String), active: true }]);
    // the first page is the person's Today: all circles, no row for them
    expect(m.pageCircles).toBe(null);
    const cal = m.blocks.find((b) => b.type === 'calendar');
    expect(Object.fromEntries(cal.controls.map((c) => [c.kind, c.form]))).toEqual({ horizonDays: 'pick', limit: 'pick', circleIds: 'circles' });
    await act('add-page', { name: 'Werk' });
    let book = await store.get();
    const second = book.screens[1].id;
    await act('switch-page', { pageId: second });
    m = customiseModel(await store.get(), { circles });
    expect(m.pages.map((p) => p.active)).toEqual([false, true]);
    expect(m.pageCircles).toEqual({ value: [], options: [{ value: 'a', label: 'Thuis' }, { value: 'b', label: 'Werk' }] });
    await act('page-circles', { pageId: second, value: ['b'] });
    book = await store.get();
    expect(book.screens[1].circleFilter).toEqual(['b']);
    expect(circlesWords(['b'], m.pageCircles.options, t)).toBe('Werk');
    expect(circlesWords([], m.pageCircles.options, t)).toBe('circle.vandaag.circles_all');
  });
});

describe('the web window (web/v2/vandaagCustomise.js)', () => {
  const circles = [{ id: 'a', name: 'Thuis' }, { id: 'b', name: 'Werk' }];
  const paint = async ({ ui, model: change } = {}) => {
    const { store } = await world();
    const model = customiseModel(await store.get(), { circles });
    change?.(model);
    // a paint state may name a block of this very model
    if (typeof ui === 'function') ui = ui(model);
    const onAct = vi.fn();
    const onUi = vi.fn();
    const body = document.createElement('div');
    const foot = document.createElement('div');
    renderVandaagCustomise(body, { foot, model, t, onAct, onUi, ui: { ...CUSTOMISE_UI_START, ...ui } });
    return { body, foot, model, onAct, onUi };
  };

  it('the pages come first as tabs, "+ New page" last; the foot holds Undo and Remove page, off on the only page', async () => {
    const { body, foot, onAct } = await paint();
    const first = body.firstElementChild;
    expect(first.dataset.section).toBe('customise-page');
    const tabs = [...first.querySelectorAll('[role="tablist"] button')];
    expect(tabs.at(-1).textContent).toBe('circle.vandaag.new_page_tab');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].className).toMatch(/is-active/);
    tabs.at(-1).click();
    expect(onAct).toHaveBeenLastCalledWith('add-page', { name: 'circle.vandaag.new_page_name' });
    expect([...foot.querySelectorAll('button')].map((b) => b.dataset.act)).toEqual(['undo', 'remove-page']);
    expect(foot.querySelector('[data-act="remove-page"]').disabled).toBe(true);
    expect(foot.querySelector('[data-act="remove-page"]').className).toMatch(/cc-btn--danger/);
    foot.querySelector('[data-act="undo"]').click();
    expect(onAct).toHaveBeenLastCalledWith('undo', {});
    // no Done of its own: the window's ✕ closes it
    expect(body.querySelector('[data-act="done"]')).toBe(null);
  });

  it('a block is one line: its name, two arrows, and a mark that opens its choices under it', async () => {
    const { body, model, onAct, onUi } = await paint();
    const cal = model.blocks.find((b) => b.type === 'calendar');
    const line = body.querySelector(`.vandaag-customise__line[data-block-id="${cal.blockId}"]`);
    expect([...line.querySelectorAll('button')].map((b) => b.dataset.act)).toEqual(['up', 'down', 'open']);
    expect(body.querySelector('.vandaag-customise__choices'), 'every block starts closed').toBe(null);
    line.querySelector('[data-act="down"]').click();
    expect(onAct).toHaveBeenLastCalledWith('down', expect.objectContaining({ blockId: cal.blockId, index: cal.index }));
    line.querySelector('[data-act="open"]').click();
    expect(onUi).toHaveBeenLastCalledWith(expect.objectContaining({ open: cal.blockId }));
  });

  it('an open block: a short choice per few options, "Circles: all" as a row, and Remove as the danger shape', async () => {
    const calOf = (m) => m.blocks.find((b) => b.type === 'calendar');
    const { body, model, onAct, onUi } = await paint({ ui: (m) => ({ open: calOf(m).blockId }) });
    const cal = calOf(model);
    const choices = body.querySelector(`.vandaag-customise__choices[data-block-id="${cal.blockId}"]`);
    expect([...choices.querySelectorAll('.vandaag-customise__control-title')].map((h) => h.textContent))
      .toEqual(['circle.vandaag.control_horizon', 'circle.vandaag.control_limit']);
    const horizon = choices.querySelector('.cc-pick[data-control="horizonDays"]');
    expect(horizon.getAttribute('role')).toBe('radiogroup');
    expect(horizon.querySelectorAll('[aria-checked="true"]')).toHaveLength(1);
    horizon.querySelector('[data-value="30"]').click();
    expect(onAct).toHaveBeenLastCalledWith('config', expect.objectContaining({ kind: 'horizonDays', value: 30 }));
    const row = choices.querySelector('.cc-row[data-control="circleIds"]');
    expect(row.querySelector('.cc-row__sub').textContent).toBe('circle.vandaag.circles_all');
    row.click();
    expect(onUi).toHaveBeenLastCalledWith(expect.objectContaining({ list: { kind: 'block', blockId: cal.blockId, control: 'circleIds' } }));
    const remove = choices.querySelector('[data-act="remove"]');
    expect(remove.textContent).toBe('circle.vandaag.remove_from_page');
    // a shape with its word, never a text button, so a person's own colour beside it still differs by shape
    expect(remove.className).toMatch(/\bcc-btn--danger\b/);
    expect(remove.className).not.toMatch(/cc-btn--ghost/);
    remove.click();
    expect(onAct).toHaveBeenLastCalledWith('remove', expect.objectContaining({ blockId: cal.blockId }));
  });

  it('the list of circles opens in the window\'s place: "All circles" clears, a tick narrows, Back returns', async () => {
    const { body, onAct, onUi } = await paint({ ui: (m) => ({ list: { kind: 'block', blockId: m.blocks.find((b) => b.type === 'calendar').blockId, control: 'circleIds' } }) });
    expect(body.querySelector('[data-section]'), 'the list stands alone').toBe(null);
    const ticks = [...body.querySelectorAll('.vandaag-customise__tick input')];
    expect(ticks.map((c) => c.checked)).toEqual([true, false, false]);
    ticks[2].checked = true; ticks[2].dispatchEvent(new Event('change'));
    expect(onAct).toHaveBeenLastCalledWith('config', expect.objectContaining({ kind: 'circleIds', value: ['b'] }));
    body.querySelector('[data-act="back"]').click();
    expect(onUi).toHaveBeenLastCalledWith(expect.objectContaining({ list: null }));
  });

  it('a block just added opens, so its choices are in view at once', async () => {
    const { body, model, onUi } = await paint({ ui: (m) => ({ openAfter: m.blocks.length - 1 }) });
    const last = model.blocks.at(-1);
    expect(body.querySelectorAll('.vandaag-customise__choices')).toHaveLength(1);
    expect(body.querySelector('.vandaag-customise__choices').dataset.blockId).toBe(last.blockId);
    // Add remembers how many blocks there were
    body.querySelector('[data-section="customise-add"] [data-act="add"]').click();
    expect(onUi).toHaveBeenLastCalledWith(expect.objectContaining({ openAfter: model.blocks.length }));
  });

  it('labels stay a field; Rename turns the name into a field with Save', async () => {
    const { body, onAct } = await paint({
      ui: { open: 'n', renaming: true },
      model: (m) => m.blocks.push({ blockId: 'n', type: 'notes', labelKey: 'x', index: 4, canUp: true, canDown: false, controls: [{ kind: 'labels', text: true, form: 'text', value: '', titleKey: 'circle.vandaag.labels_title' }] }),
    });
    const labels = body.querySelector('input[data-control="labels"]');
    labels.value = 'werk'; labels.dispatchEvent(new Event('change'));
    expect(onAct).toHaveBeenLastCalledWith('config', expect.objectContaining({ kind: 'labels', value: 'werk' }));
    const name = body.querySelector('input[data-role="page-name"]');
    name.value = 'Mijn dag';
    body.querySelector('[data-act="rename-page"]').click();
    expect(onAct).toHaveBeenLastCalledWith('rename-page', expect.objectContaining({ name: 'Mijn dag' }));
  });
});
