import { hashHex } from '@onderling/core';

/**
 * WHOSE CONTACT A RE-FILED ROW WAS, as a mark only a device that holds that self can read: the row rides the new self's
 * lane, and a device that holds only the new self must not learn of the other. A reader tries each self it holds.
 * @param {string|null} persona  the self it was filed under (none: the general persona)
 * @param {string} webid  @param {number} at  the row's `personaAt`
 */
export const movedFromMark = (persona, webid, at) => hashHex(`contact-moved-from\n${persona || 'default'}\n${webid}\n${at}`).slice(0, 32);
