/**
 * WHICH ADDRESSES A REMOVAL TAKES THE KEY FROM (decision 2026-12-18, "A removal takes the key from every device of the
 * removed member"): every address the member's row named — current, vouched, dropped and retired — and, apart, the
 * current addresses of everybody who stays, so that none of theirs is taken out. Read from the circle's roster rows
 * (`listGroupMembers`). One reading for every path a removal takes: the admin's own removal and the act the point
 * (the device that holds the circle's key) carries out for another device of the person.
 */

const named = (list) => [...new Set(list.filter((x) => typeof x === 'string' && x))];
const current = (r) => [r?.circleAddress, ...(r?.circleAddresses ?? []), ...(r?.vouchedAddresses ?? [])];
const all = (r) => [...current(r), ...(r?.droppedAddresses ?? []), ...(r?.retiredAddresses ?? []).map((x) => x?.address ?? x)];

/**
 * @param {Array<object>} rows  the circle's roster rows
 * @param {string} webid  the member being removed
 * @param {{carried?: unknown}} [o]  addresses another device read for that member before its removal (the act it hands
 *        the point): added to theirs; the key side still never takes one that somebody who stays stands under
 * @returns {{addresses: string[], othersAddresses: string[]}}
 */
export function removalAddressesOf(rows, webid, { carried = [] } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  return {
    addresses: named([...list.filter((r) => r?.webid === webid).flatMap(all), ...(Array.isArray(carried) ? carried : [])]),
    othersAddresses: named(list.filter((r) => r?.webid !== webid).flatMap(current)),
  };
}
