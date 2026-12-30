/**
 * @vitest-environment happy-dom
 * renderContainerCard (container UI) — the nested container card from a projectContainer tree.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderContainerCard } from '../web/v2/containerCard.js';
import { listNodeItem } from '../src/v2/itemDelivery.js';

const tree = {
  id: 'L1', type: 'list', label: 'groceries', canAdd: true,
  children: [
    { id: 'T1', type: 'list-item', label: 'milk',  rowActions: ['markComplete', 'removeItem'], children: [] },
    { id: 'T2', type: 'list-item', label: 'bread', rowActions: ['markComplete', 'removeItem'], children: [] },
  ],
};

describe('renderContainerCard', () => {
  it('an entry added here that has not left says so under its row, asked by the entry\'s own id in its circle', () => {
    const asked = [];
    const deliveryOf = (item) => { asked.push([item?.circleId, item?.id]); return item?.id === 'T1' ? { state: 'pending', labelKey: 'circle.delivery.pending', glyph: '⏳' } : null; };
    const card = renderContainerCard(tree, { t: (k) => k, deliveryOf, itemOf: (node) => listNodeItem(node, 'huis') });
    const row = card.querySelector('[data-item-id="T1"].circle-container-card__row');
    expect(row.querySelector('.item-delivery-line')?.dataset.deliveryState).toBe('pending');
    expect(row.dataset.deliveryFor, 'the live repaint finds the row by the entry id').toBe('T1');
    expect(card.querySelector('[data-item-id="T2"].circle-container-card__row .item-delivery-line'), 'an entry that left has no line').toBeNull();
    expect(asked).toContainEqual(['huis', 'T2']);
  });

  it('renders the container + nested children as rows, with labels + depth', () => {
    const card = renderContainerCard(tree);
    expect(card.dataset.itemId).toBe('L1');
    const rows = card.querySelectorAll('.circle-container-card__row');
    expect(rows.length).toBe(3);                               // list + 2 items
    expect(card.textContent).toContain('groceries');
    expect(card.textContent).toContain('milk');
    expect(card.textContent).toContain('bread');
    // children are indented one level
    const childRows = [...rows].filter((r) => r.dataset.type === 'list-item');
    expect(childRows.every((r) => r.dataset.depth === '1')).toBe(true);
  });

  it('"+ add" appears only on can-add nodes; tapping fires onAdd with that node', () => {
    const onAdd = vi.fn();
    const card = renderContainerCard(tree, { onAdd });
    const adds = card.querySelectorAll('.circle-container-card__add');
    expect(adds.length).toBe(1);                               // only the list (canAdd); leaves have no canAdd
    expect(adds[0].dataset.addTo).toBe('L1');
    adds[0].click();
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 'L1' }));
  });

  it('row-action buttons fire onRowAction(op, node)', () => {
    const onRowAction = vi.fn();
    const card = renderContainerCard(tree, { onRowAction });
    const milkComplete = card.querySelector('.circle-container-card__row[data-item-id="T1"] [data-op="markComplete"]');
    expect(milkComplete).toBeTruthy();
    milkComplete.click();
    expect(onRowAction).toHaveBeenCalledWith('markComplete', expect.objectContaining({ id: 'T1' }));
  });

  it('uses the injected translator for the add + action labels', () => {
    const t = (key, _p, fallback) => ({ 'circle.container.add': '+ Toevoegen' }[key] ?? fallback);
    const card = renderContainerCard(tree, { t });
    expect(card.querySelector('.circle-container-card__add').textContent).toBe('+ Toevoegen');
  });

  it('renders a deep nest (offer→list→task) recursively', () => {
    const deep = { id: 'O', type: 'offer', label: 'help', canAdd: true, children: [
      { id: 'L', type: 'list', label: 'tasks', canAdd: true, children: [
        { id: 'T', type: 'task', label: 'pack', rowActions: ['claim'], children: [] },
      ] },
    ] };
    const card = renderContainerCard(deep);
    expect(card.querySelectorAll('.circle-container-card__row').length).toBe(3);
    expect(card.querySelector('[data-item-id="T"]').dataset.depth).toBe('2');
  });
});
