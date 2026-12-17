import { describe, it, expect } from 'vitest';
import { deriveCircleRoot, deriveCircleAddress } from '@onderling/core';
import { DEFAULT_MAX_ADDRESSES_PER_CONNECTION } from '@onderling/relay';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';
import { KEY_CATCHUP_SUBTYPES } from '../src/v2/keyRail.js';
import { createOtherEpochs, RELAY_ADDRESSES_PER_CONNECTION } from '../src/core/agent/otherEpochs.js';

const profileSeed = new Uint8Array(32).fill(7);
const at = (epoch, circleId) => deriveCircleAddress(deriveCircleRoot(profileSeed, epoch), circleId);
const round = (circles, epochs) => epochs.flatMap((epoch) => circles.map((circleId) => ({ circleId, epoch })));
const make = ({ ours = [], onSocket = 0, takenOff = 0, tell = async () => {}, send = async () => {} } = {}) => {
  const held = new Set(ours); const told = []; const sent = []; const renewed = [];
  const port = { addresses: Array.from({ length: onSocket }, (_, i) => `on-${i}`), registrations: { taken: ['on-0', ...Array.from({ length: takenOff }, (_, i) => `off-${i}`)] }, renew: async () => { renewed.push([...held]); } };
  const other = createOtherEpochs({
    relaysFor: () => null,
    secure: { relays: { list: () => [{ url: 'ws://relay.test', port }] }, agent: { security: { selfIdentityFor: (a) => (held.has(a) ? {} : null) } }, forgetSelfIdentity: (a) => held.delete(a) },
    register: (a) => { held.add(a); return true; },
    rootMove: { tell: async (x) => { told.push(other.addressesFor('c').map((y) => y.address)); await tell(x); } },
    send: async (to, payload, o) => { sent.push({ to, payload, o }); return send(); },
  });
  return { other, held, told, sent, renewed };
};

describe('asking from the other epochs\' addresses, without moving', () => {
  it('listens at each, told to the shells once they are all there, and puts one question to each member from each', async () => {
    const { other, held, told, sent, renewed } = make({ send: async () => { throw new Error('refused'); } });
    const places = await other.listenAt({ profileSeed, at: round(['c'], [1, 2]) });
    expect(told).toEqual([[at(1, 'c'), at(2, 'c')]]);
    expect([...held]).toEqual([at(1, 'c'), at(2, 'c')]);
    expect(places.epochOf('c', at(2, 'c'))).toBe(2);
    expect(places.epochOf('c', 'elsewhere')).toBeNull();
    expect(places.epochOf('d', at(2, 'c'))).toBeNull();
    places.ask(new Map([['c', new Set(['bea'])]]), 's-1');
    const lanes = [MEMBERSHIP_CATCHUP_SUBTYPES.request, KEY_CATCHUP_SUBTYPES.request];   // both lanes a retire signs in
    expect(sent.map((s) => [s.to, s.payload.subtype, s.o.sendAs, s.o.requireSendAs, s.o.guarantee])).toEqual([1, 2].flatMap((e) => lanes.map((lane) => ['bea', lane, at(e, 'c'), true, 'now'])));
    expect(sent.map((s) => s.payload.asker), 'each question names its search').toEqual(['s-1', 's-1', 's-1', 's-1']);
    await places.close();
    expect([...held]).toEqual([]);
    expect(renewed, 'the connection is renewed once the addresses are gone, so their places come free').toEqual([[]]);
    expect(other.addressesFor('c')).toEqual([]);
  });

  it('says one thing to one member, only as the address of that epoch, and throws when it did not leave', async () => {
    const { other, sent } = make();
    const places = await other.listenAt({ profileSeed, at: round(['c'], [1, 2]) });
    await places.say({ circleId: 'c', epoch: 1, to: 'cas', payload: { subtype: 'x' } });
    expect(sent).toEqual([{ to: 'cas', payload: { subtype: 'x' }, o: { circleId: 'c', sendAs: at(1, 'c'), requireSendAs: true, guarantee: 'now' } }]);
    await expect(places.say({ circleId: 'c', epoch: 3, to: 'cas', payload: {} })).rejects.toThrow('not listened at');
    const refused = make({ send: async () => ({ delivered: false, reason: 'no-eligible-route' }) });
    const there = await refused.other.listenAt({ profileSeed, at: round(['c'], [1]) });
    await expect(there.say({ circleId: 'c', epoch: 1, to: 'cas', payload: {} })).rejects.toThrow('no-eligible-route');
  });

  it('an address this device had already stays when the search closes', async () => {
    const former = at(1, 'c');
    const { other, held } = make({ ours: [former] });
    const places = await other.listenAt({ profileSeed, at: round(['c'], [1, 2]) });
    await places.close();
    expect([...held]).toEqual([former]);
  });

  it('says how many more addresses fit on the connection, and goes on a few at a time where it looks full', () => {
    expect(make({ onSocket: 10 }).other.room(['c'])).toBe(RELAY_ADDRESSES_PER_CONNECTION - 10);
    expect(make({ onSocket: 10, takenOff: 5 }).other.room(['c']), 'taken off here, still counted at the relay').toBe(RELAY_ADDRESSES_PER_CONNECTION - 15);
    expect(make({ onSocket: 64 }).other.room(['c'])).toBe(8);
  });

  it('counts with the number the relay itself allows one connection', () => {
    expect(RELAY_ADDRESSES_PER_CONNECTION).toBe(DEFAULT_MAX_ADDRESSES_PER_CONNECTION);
  });

  it('a start that fails leaves no address open', async () => {
    const { other, held } = make({ tell: async () => { throw new Error('no relay'); } });
    await expect(other.listenAt({ profileSeed, at: round(['c', 'd'], [1, 2]) })).rejects.toThrow('no relay');
    expect([...held]).toEqual([]);
    expect([...other.addressesFor('c'), ...other.addressesFor('d')]).toEqual([]);
  });
});
