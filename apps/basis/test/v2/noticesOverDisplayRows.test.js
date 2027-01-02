/**
 * THE NOTICES READ THE ROWS A SCREEN HOLDS. Both shells hand `chatRows` the display rows of the one roster normaliser,
 * which name a person `id`; a notice that looks for `webid` finds nobody there: it names nobody, and takes an admin for
 * a member. So these tests hand it exactly those rows, never a row written by hand.
 */
import { describe, it, expect } from 'vitest';
import { normalizeCircleMembers } from '@onderling/kring-host/circleMembers';
import { chatRows } from '../../src/v2/circleStream.js';

const t = (key, args = {}) => `${key}${args.name ? `:${args.name}` : ''}`;
const rowsOf = (...members) => normalizeCircleMembers({ members });
const statement = (id, body) => ({ id, ts: 1, app: 'basis', type: 'membership', circleId: 'k1', payload: { body: { payload: {}, ...body }, sig: 'x' } });
// the line on what sharing is (it stands before a first share, shareNotice.js) is not what these tests are about
const said = (a) => chatRows({ circleId: 'k1', viewerId: 'me', t, ...a }).filter((r) => r.event.payload.notice !== 'sharing').map((r) => r.event.payload.text);

describe('membership notices over the rows a screen holds', () => {
  it('someone I admitted is named', () => {
    expect(said({ events: [statement('j1', { kind: 'join', subject: 'newbie-key', author: 'me' })], members: rowsOf({ webid: 'me', role: 'admin' }, { webid: 'newbie-key', handle: 'piet' }) }))
      .toEqual(['circle.membership.someone_joined:piet']);
  });

  it('a removal of mine is said while the list has others and not me; not while I am in, nor before the list is read', () => {
    const events = [statement('e1', { kind: 'evict', subject: 'me', author: 'anna' })];
    expect(said({ events, members: rowsOf({ webid: 'anna', role: 'admin' }) })).toEqual(['circle.membership.you_were_removed']);
    expect(said({ events, members: rowsOf({ webid: 'anna', role: 'admin' }, { webid: 'me' }) })).toEqual([]);
    expect(said({ events, members: null })).toEqual([]);
    expect(said({ events, members: [] })).toEqual([]);
  });

  it('an admin hears that a member\'s key forked', () => {
    const fork = (id, hash) => statement(id, { kind: 'member-props', subject: 'cas', author: 'cas-key', authorRef: 'cas', parentHash: 'p0', hash, payload: { authorRef: 'cas' } });
    const members = (role) => rowsOf({ webid: 'me', role }, { webid: 'cas', handle: 'cas' });
    const events = [fork('f1', 'h1'), fork('f2', 'h2')];
    expect(said({ events, members: members('admin') })).toEqual(['circle.membership.member_key_forked:cas']);
    expect(said({ events, members: members('member') })).toEqual([]);
  });
});
