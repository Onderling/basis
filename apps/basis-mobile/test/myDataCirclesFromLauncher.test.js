/**
 * MY DATA LISTS THE LAUNCHER'S CIRCLES, AND FOLLOWS THEM. The circles a connection can see (and the sync choice per
 * circle) are the circles the launcher shows. On the phone My data used to load its own list once, when it opened and
 * after a sign-in: a circle that arrived while it was open (a recovery file loaded, the pod's circles landing) never
 * showed there, and the help circle the launcher lists was missing. Now the launcher hands its own list down (it
 * re-reads on every circles change), and both shells shape it with the one shared `connectionCircles`.
 */
// @reads-source
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { connectionCircles, connectionSectionChoices } from '../../basis/src/v2/connections.js';

const src = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const MYDATA = src('../src/screens/v2/CircleMyDataScreen.js');
const LAUNCHER = src('../src/screens/v2/CircleLauncherScreen.js');
const WEB = src('../../basis/web/v2/circleApp.js');

describe('My data lists the launcher\'s circles', () => {
  it('the phone screen loads no circle list of its own', () => {
    expect(MYDATA, 'My data reads circles itself: a second source that does not follow a change').not.toMatch(/\bloadCircles\(/);
    expect(MYDATA).not.toMatch(/\bcircleSourcesFromAgent\(/);
  });

  it('the launcher hands its circles to My data, and My data shapes them with the shared connectionCircles', () => {
    expect(LAUNCHER, 'the launcher does not hand its list to My data').toMatch(/<CircleMyDataScreen[^\n]*\bcircles=\{circles\}/);   // one JSX line; its arrows hold a '>'
    expect(MYDATA).toMatch(/connectionCircles\(circles\)/);
  });

  it('the web shapes the launcher\'s list with the same function', () => {
    expect(WEB).toMatch(/connectionCircles\(circlesCache\)/);
  });

  it('connectionCircles: {id, name} from what a launcher holds, nothing without an id', () => {
    expect(connectionCircles([{ id: 'a', name: 'Huis' }, { id: 'b', label: 'Straat' }, { groupId: 'c' }, { id: '' }, null, { name: 'x' }]))
      .toEqual([{ id: 'a', name: 'Huis' }, { id: 'b', name: 'Straat' }, { id: 'c', name: 'c' }]);
    expect(connectionCircles(undefined)).toEqual([]);
    expect(connectionSectionChoices({ circles: [{ id: 'a', name: 'Huis' }] })[0]).toEqual({ id: 'a', kind: 'circle', label: 'Huis' });
  });
});
