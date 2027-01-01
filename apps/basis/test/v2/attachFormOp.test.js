// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE "+" ENTRY'S FORM IS THE ENTRY'S, NOT THE OP'S RAW PARAMS. A walk on the phone found "＋ Add task" opening a form
 * titled "tasks:addTask" with every param by its programme name ("text *", "dueAt", "claimConfirmation (auto |
 * explicit)") and the model's hint as its intro. The entry now says what the form asks (`surfaces.attach.fields`, each
 * with its label), its title is the entry's own label, and the model's hint stays with the model. One shared answer
 * (`attachFormOp`); both shells paint it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { attachEntriesFor, attachEntryForType, attachFormOp } from '../../src/v2/attachEntries.js';
import { tasksManifest } from '../../../tasks-v0/manifest.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const t = (k) => `T(${k})`;
const lookup = (bundle, key) => key.split('.').slice(1).reduce((o, s) => o?.[s], bundle)?.text;

describe('the "+ → Task" form', () => {
  const entry = attachEntryForType(attachEntriesFor({ manifestsByOrigin: { tasks: tasksManifest } }), 'task');
  const declared = tasksManifest.operations.find((o) => o.id === 'addTask');
  const op = attachFormOp(entry, declared, t);

  it('asks only what the entry declares, each with a label a person reads', () => {
    expect(op.params.map((p) => p.name)).toEqual(['text', 'notes']);
    for (const p of op.params) {
      expect(typeof p.labelKey).toBe('string');
      expect(lookup(en, p.labelKey)).toBeTruthy();
      expect(lookup(nl, p.labelKey)).toBeTruthy();
    }
    expect(op.params.find((p) => p.name === 'text').required).toBe(true);
  });

  it('is titled by the entry, and carries no model hint', () => {
    expect(op.surfaces.page.title).toBe('T(circle.attach.task)');
    expect(op.surfaces.chat).toBeUndefined();
    expect(op.id).toBe('addTask');
  });

  it('an entry without declared fields keeps the op\'s params (nothing silently dropped)', () => {
    const bare = attachFormOp({ opId: 'x', label: 'circle.attach.task' }, { id: 'x', params: [{ name: 'a', kind: 'string', required: true }] }, t);
    expect(bare.params.map((p) => p.name)).toEqual(['a']);
  });

  it('both shells open the entry\'s form through it, and the phone form shows the label', () => {
    const web = read('../../web/v2/circleApp.js');
    const mobile = (read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js') + '\n' + read('../../../basis-mobile/src/screens/v2/CircleDetailScreen.js'));
    const modal = read('../../../basis-mobile/src/screens/v2/OpPageModal.js');
    expect(/attachFormOp\(/.test(web)).toBe(true);
    expect(/attachFormOp\(/.test(mobile)).toBe(true);
    // the editable field's label: its labelKey when it has one, never only the programme name
    expect(modal.includes('{f.name}{f.required')).toBe(false);
  });
});
