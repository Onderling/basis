/**
 * The moment in a saved file's name, by the person's own clock: `2026-11-28T09-28-05`. Sortable, and free of the
 * characters a folder refuses (no colons). Local time on purpose: a name in UTC reads as another hour in the folder
 * (a file made at 09:28 in Amsterdam was named 08-28). Shared by every shell that names a file it saves.
 * @param {Date|number} [now]
 */
export function localFileStamp(now = new Date()) {
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
