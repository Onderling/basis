// A block names a person. On NKN the sender's address does not say who they are, so the key that signed is asked too.
import { describe, it, expect } from 'vitest';
import { blockedFirst } from '../../src/v2/directDoors.js';

describe('a blocked person at a direct door', () => {
  const door = (blocked) => {
    const got = [];
    return { got, handle: blockedFirst(async (a) => blocked.includes(a), async (from) => { got.push(from); return 'taken'; }) };
  };

  it('is refused by the key that signed, whatever address they write from', async () => {
    const { got, handle } = door(['their-key']);
    expect((await handle('nkn-address', {}, { signer: 'their-key', via: 'nkn' }))?.refused).toBe(true);
    expect((await handle('their-key', {}, {}))?.refused).toBe(true);
    expect(got).toEqual([]);
  });

  it('anyone else is let in', async () => {
    const { got, handle } = door(['their-key']);
    expect(await handle('nkn-address', {}, { signer: 'another-key', via: 'nkn' })).toBe('taken');
    expect(got).toEqual(['nkn-address']);
  });
});
