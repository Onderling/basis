/**
 * An act that names no persona is about the general persona's contact, or nobody's. A person only another persona has is
 * not found by it, not changed by it, and added by it as the general persona's own, beside the other.
 */
import { describe, it, expect } from 'vitest';
import { createContactBook } from '../src/lib/ContactBook.js';

const selfFor = (p) => ({ id: p || 'default', writer: `key-${p || 'default'}` });

describe('a contact only one other persona has, named without a persona', () => {
  it('is nobody to a read and to an act; the other persona\'s row stays as it was', async () => {
    const book = createContactBook({ selfFor });
    await book.addContact({ webid: 'cor', displayName: 'Cor', persona: 'p-club' });
    const before = JSON.stringify(await book.get('cor', { persona: 'p-club' }));
    expect(await book.get('cor')).toBeNull();
    for (const act of [() => book.setTrustLevel('cor', 'bekend'), () => book.setTags('cor', ['x']), () => book.setFlag('cor', 'shareLocation', true), () => book.setPersona('cor', 'p-buurt')]) {
      await expect(act()).rejects.toThrow('contact not found');
    }
    await book.setHidden('cor', true);
    await book.addContact({ webid: 'cor', displayName: 'Cor V.' });
    expect(JSON.stringify(await book.get('cor', { persona: 'p-club' })), 'Club\'s Cor').toBe(before);
    expect((await book.listContacts()).length, 'the general persona has its own').toBe(2);
    expect((await book.get('cor')).displayName).toBe('Cor V.');
  });
});
