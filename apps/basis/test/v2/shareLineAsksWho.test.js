/**
 * "DEEL MIJN NOTITIE" IN A CIRCLE ASKS WITH WHOM; IT NEVER RUNS THE SHARE WITHOUT A RECIPIENT.
 *
 * The circle's gate reads the line as folio's share with the folder bound from the words; the recipient is a required
 * param that a one-line command cannot carry. The route both circle shells receive is therefore `needsForm` naming
 * the recipient, which the web (`circleApp.js`, the route handler) and the phone (`runCircleCommandResolved`) turn
 * into a question in the circle. A walk on a phone once saw the share run without it and fail on the missing param.
 * The own "+" does not offer the share at all.
 */
import { describe, it, expect } from 'vitest';
import { renderGate } from '@onderling/app-manifest';
import { mergeManifests } from '../../src/manifestMerge.js';
import { catalogueManifests } from '../../src/v2/manifestSources.js';
import { resolveDispatch } from '../../src/router.js';
import { ownPlaceApps } from '../../src/assistant/plusDoor.js';

const manifests = catalogueManifests().filter((m) => m?.app);
const catalogue = mergeManifests(manifests.map((m) => ({ manifest: m })));
const readInCircle = (line) => {
  for (const r of renderGate(manifests, { place: 'circle' })) {
    let c = null;
    try { c = r.command(line); } catch { c = null; }
    if (c) return c;
  }
  return null;
};

describe('a share line in a circle', () => {
  it('reads as the share with the folder from the words, and routes to a question for the recipient', () => {
    const c = readInCircle('deel mijn notitie');
    expect(c).toMatchObject({ opId: 'shareFolder', appOrigin: 'folio', args: { folder: 'mijn notitie' } });
    expect(c.args.with).toBeUndefined();
    const route = resolveDispatch({ kind: 'slash', opId: c.opId, args: c.args, appOrigin: c.appOrigin, command: '(bot)', body: '' }, catalogue);
    expect(route.kind).toBe('needsForm');
    expect(route.missing).toEqual(['with']);
  });

  it('the own "+" does not offer the share', () => {
    expect(ownPlaceApps()).not.toContain('folio');
  });
});
