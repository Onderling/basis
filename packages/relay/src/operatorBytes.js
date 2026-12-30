/**
 * An operator's byte limit, as `bin/relay.js` reads it from the environment (QUEUE_BYTES_PER_ADDRESS,
 * QUEUE_BYTES_TOTAL): unset or empty = the relay's default (`undefined`), `none` = uncapped (`null`), else a whole
 * number of bytes, optionally with a unit (`5MB`, `256 MiB`, `512k`: powers of 1024). Anything else stops the start:
 * a limit the operator meant to set must never be silently the default.
 *
 * @param {string|undefined} raw
 * @param {string} name   the variable, for the error
 * @returns {number|null|undefined}
 */
export function operatorBytes(raw, name) {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  if (/^none$/i.test(s)) return null;
  const m = /^(\d+)\s*(b|k|kb|kib|m|mb|mib|g|gb|gib)?$/i.exec(s);
  if (!m) throw new Error(`${name}=${s} is not a size: a whole number of bytes, or with k / MB / GB, or "none"`);
  const unit = (m[2] ?? 'b').toLowerCase()[0];
  const n = Number(m[1]) * ({ b: 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 })[unit];
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`${name}=${s} must be more than zero bytes (or "none")`);
  return n;
}

/**
 * An operator's positive number, as `bin/relay.js` reads it (MSG_RATE_PER_SEC, MSG_RATE_BURST): unset or empty = the
 * relay's default (`undefined`), else a number above zero. Anything else stops the start, naming the variable.
 *
 * @param {string|undefined} raw
 * @param {string} name
 * @returns {number|undefined}
 */
export function operatorNumber(raw, name) {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const n = Number(s);
  if (!/^\d+(\.\d+)?$/.test(s) || !Number.isFinite(n) || n <= 0) throw new Error(`${name}=${s} is not a number above zero`);
  return n;
}
