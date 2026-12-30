/**
 * The line under an item this device wrote and that has not left it: ONE builder for every web item surface (a list
 * row, a task, a list entry, a noticeboard post), painting the presentation the shared follower gives
 * (`followItemDelivery`): the chat bubble's glyph and words. Paint only: what to say is decided in shared code.
 *
 * A row painted here is marked with its item (`data-delivery-for`), so a change repaints that row's line alone
 * (`repaintItemLines`): the web circle view rebuilds its whole DOM on a full render, composer included, and a line
 * that moves must not cost what someone was typing (the bubble chips' rule, `paintDelivery`).
 */

/**
 * @param {{state: string, glyph: string, tone?: string, labelKey: string, labelVars?: object}|null} presentation
 * @param {(key: string, vars?: object) => string} tr
 * @returns {HTMLElement|null}
 */
export function buildItemDeliveryLine(presentation, tr) {
  if (!presentation?.labelKey) return null;
  const el = document.createElement('p');
  el.className = `item-delivery-line item-delivery-line--${presentation.state}`;
  el.dataset.deliveryState = presentation.state;
  if (presentation.tone) el.dataset.tone = presentation.tone;
  el.setAttribute('role', 'status');
  el.textContent = `${presentation.glyph ?? ''} ${tr(presentation.labelKey, presentation.labelVars)}`.trim();
  return el;
}

/** Mark a row as the item's and paint its line, if it has one. */
export function paintItemLine(row, item, deliveryOf, tr) {
  if (!row || typeof deliveryOf !== 'function' || typeof item?.id !== 'string' || !item.id) return;
  row.dataset.deliveryFor = item.id;
  const line = buildItemDeliveryLine(deliveryOf(item), tr);
  if (line) row.appendChild(line);
}

/**
 * An item's line moved: every row on screen marked as that item gets its new line (or loses the old one).
 * @returns {number} the rows repainted
 */
export function repaintItemLines(root, itemId, presentation, tr) {
  if (!root?.querySelectorAll || typeof itemId !== 'string' || !itemId) return 0;
  const rows = [...root.querySelectorAll('[data-delivery-for]')].filter((r) => r.dataset.deliveryFor === itemId);
  for (const row of rows) {
    for (const old of [...row.children].filter((c) => c.classList?.contains('item-delivery-line'))) old.remove();
    const line = buildItemDeliveryLine(presentation, tr);
    if (line) row.appendChild(line);
  }
  return rows.length;
}
