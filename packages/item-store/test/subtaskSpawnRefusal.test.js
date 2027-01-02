/**
 * Who may add a subtask under a task, asked ONCE: the tasks app's `addSubtask` refuses by it, and a screen that offers
 * "+ add" under a task offers it only where this says yes. Two copies of the rule would drift, and a "+ add" that
 * refuses the person who tapped it is exactly what a screen must not offer.
 */
import { describe, it, expect } from 'vitest';
import { subtaskSpawnRefusal, hasOpenSubmission } from '../src/index.js';

const parent = (over = {}) => ({ id: 't1', type: 'task', text: 'Schuur', master: 'anne', ...over });

describe('subtaskSpawnRefusal', () => {
  it('the parent\'s master, its assignee and an admin may; another member may not', () => {
    expect(subtaskSpawnRefusal({ parent: parent(), actor: 'anne' })).toBe(null);
    expect(subtaskSpawnRefusal({ parent: parent({ assignee: 'bob' }), actor: 'bob' })).toBe(null);
    expect(subtaskSpawnRefusal({ parent: parent(), actor: 'cas', isAdminish: true })).toBe(null);
    expect(subtaskSpawnRefusal({ parent: parent(), actor: 'cas' })).toBe('not-allowed');
  });

  it('without a master the one who added it is the master', () => {
    expect(subtaskSpawnRefusal({ parent: parent({ master: undefined, addedBy: 'dirk' }), actor: 'dirk' })).toBe(null);
  });

  it('nobody known is nobody allowed', () => {
    expect(subtaskSpawnRefusal({ parent: parent(), actor: null })).toBe('not-allowed');
    expect(subtaskSpawnRefusal({ parent: parent({ master: undefined }), actor: undefined })).toBe('not-allowed');
  });

  it('a done parent takes none; a submitted one only from its assignee (the others propose)', () => {
    expect(subtaskSpawnRefusal({ parent: parent({ completedAt: 1 }), actor: 'anne' })).toBe('parent-complete');
    const submitted = parent({ assignee: 'bob', reviewLog: [{ decision: 'submit' }] });
    expect(hasOpenSubmission(submitted)).toBe(true);
    expect(subtaskSpawnRefusal({ parent: submitted, actor: 'anne' })).toBe('parent-submitted');
    expect(subtaskSpawnRefusal({ parent: submitted, actor: 'bob' })).toBe(null);
    expect(hasOpenSubmission(parent({ reviewLog: [{ decision: 'submit' }, { decision: 'reject' }] }))).toBe(false);
  });
});
