/**
 * WHO A MEMBER ROW IS ABOUT, whichever of the roster's shapes the caller holds: the substrate's rows name the person
 * `webid` (or `addr`, `ref`), the display rows a screen holds (`normalizeCircleMembers`) name the same one `id`, and a
 * bare ref is itself. One reader: a notice that knew only `webid` found nobody in a screen's rows, so it named nobody
 * and took an admin for a member.
 * @param {object|string|null} row
 * @returns {string}  '' when the row names nobody
 */
export const memberRefOf = (row) => (typeof row === 'string' ? row : (row?.webid ?? row?.id ?? row?.addr ?? row?.ref ?? ''));
