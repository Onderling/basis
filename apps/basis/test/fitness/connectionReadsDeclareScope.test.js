/**
 * @guard connection-reads-declare-scope — every read a connection can be granted says what it ranges over
 *
 * A connection is held to the circles ticked for it at the person's own A2A door (`connectionCircleHold.js`). A read
 * that ranges over several circles is refused there unless every circle is ticked, and a read that declares nothing
 * counts as one (fail closed). So a read without `reads.scope` is not a leak, but it is an act the form greys out for
 * no reason anyone wrote down: each read on the pairing form declares `circle`, `circles`, `person` or `device`, read
 * off its handler, in its manifest.
 */
import { describe, it, expect } from 'vitest';
import { READ_SCOPES, verbKind } from '@onderling/app-manifest';
import { connectionManifests } from '../../src/v2/connectionManifests.js';
import { connectionOpChoices } from '../../src/v2/connections.js';

describe('the reads on the pairing form declare what they range over', () => {
  it('every read a connection can be granted has a reads.scope from the one list', () => {
    const manifests = connectionManifests();
    const missing = [];
    for (const row of connectionOpChoices({ manifests })) {
      const m = manifests.find((x) => (x.appId ?? x.app) === row.app);
      const op = m?.operations?.find((o) => o.id === row.op);
      if (!op || op.writes !== undefined || verbKind(m, op.verb) !== 'read') continue;
      if (!READ_SCOPES.includes(op.reads?.scope)) missing.push(`${row.id} (${JSON.stringify(op.reads?.scope ?? null)})`);
    }
    expect(missing, `declare reads: { scope } (${READ_SCOPES.join(' | ')}) on: ${missing.join(', ')}`).toEqual([]);
  });

  it('no op declares a reads.scope outside the list, on the form or off it', () => {
    const wrong = [];
    for (const m of connectionManifests()) {
      for (const op of m.operations ?? []) {
        if (op.reads !== undefined && !READ_SCOPES.includes(op.reads?.scope)) wrong.push(`${m.appId ?? m.app}.${op.id}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
