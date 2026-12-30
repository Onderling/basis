/**
 * What a person brings when they join (whose phrase may speak for them, and their first person key) is theirs, signed by
 * their own member key, and is fixed by the first join that carries it.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signJoinPair, verifyJoinPair, foldRoster, foldPersonKeys, newFoundingNonce, circleIdOfFounding } from '../src/index.js';

const vault = () => {
  const m = new Map();
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, has: async (k) => m.has(k), list: async () => [...m.keys()] };
};
const person = () => AgentIdentity.generate(vault());
const C = 'circle-1';
const COMMIT = 'ab'.repeat(32);
const key = (n, version = 1) => ({ version, pubKey: `KEY-${n}` });

let n = 0;
const st = (kind, author, subject, joinPair, over = {}) => ({ kind, author, subject, circleId: C, hash: `h${String((n += 1)).padStart(4, '0')}`, parentHash: null, deps: [], payload: joinPair ? { joinPair } : {}, ...over });
const pairOf = (id, name, circleId = C) => signJoinPair(id, { circleId, commitment: COMMIT, personKey: key(name) });
/** A founder's real creation (foundingId.js): the circle's id is made from its facts, and only its pair is the founder's. */
const founding = (id, name) => {
  const nonce = newFoundingNonce();
  const circleId = circleIdOfFounding({ founder: id.pubKey, commitment: COMMIT, personKey: key(name), nonce });
  return { circleId, pair: signJoinPair(id, { circleId, commitment: COMMIT, personKey: key(name), nonce }) };
};

describe('the pair a joiner signs', () => {
  it('holds for the member who signed it, in that circle, with those contents, and for nothing else', async () => {
    const [bea, eve] = await Promise.all([person(), person()]);
    const pair = pairOf(bea, 'bea');
    const ok = (p, over = {}) => verifyJoinPair(p, { circleId: C, memberWebid: bea.pubKey, ...over });
    expect(ok(pair)).toEqual({ commitment: COMMIT, personKey: key('bea') });
    expect(ok(pair, { circleId: 'circle-2' }), 'another circle').toBe(null);
    expect(ok(pair, { memberWebid: eve.pubKey }), 'another member').toBe(null);
    expect(ok({ ...pair, personKey: key('eve') }), 'another key').toBe(null);
    expect(ok({ ...pair, personKey: key('bea', 2) }), 'another version').toBe(null);
    expect(ok({ ...pair, commitment: 'cd'.repeat(32) }), 'another phrase').toBe(null);
    expect(ok(pairOf(eve, 'bea')), 'signed by somebody else').toBe(null);
    for (const junk of [null, {}, 'x', { ...pair, sig: '' }, { ...pair, personKey: null }, { ...pair, commitment: '' }]) expect(ok(junk)).toBe(null);
  });
});

const pairsOf = (lane, founders) => new Map(Object.entries(foldRoster(lane, { founders }).joinPairs));
const keysOf = (lane, founders) => foldPersonKeys(lane, foldRoster(lane, { founders }).joinPairs);

describe('the fold takes a member\'s pair from their first join', () => {
  it('an admin\'s join gives the joiner\'s pair; a creation gives the founder\'s', async () => {
    const [anna, bea] = await Promise.all([person(), person()]);
    const f = founding(anna, 'anna');
    const lane = [st('create', anna.pubKey, anna.pubKey, f.pair, { circleId: f.circleId }), st('join', anna.pubKey, bea.pubKey, pairOf(bea, 'bea', f.circleId), { circleId: f.circleId })];
    expect(pairsOf(lane, [anna.pubKey]).get(anna.pubKey).personKey).toEqual(key('anna'));
    expect(pairsOf(lane, [anna.pubKey]).get(bea.pubKey).personKey).toEqual(key('bea'));
    expect(keysOf(lane, [anna.pubKey]).get(bea.pubKey)).toMatchObject(key('bea'));
  });
  it('a pair somebody else made for them sets nothing', async () => {
    const [anna, bea, eve] = await Promise.all([person(), person(), person()]);
    expect(pairsOf([st('join', anna.pubKey, bea.pubKey, pairOf(eve, 'eve'))], [anna.pubKey]).has(bea.pubKey)).toBe(false);
  });
  it('a join the member signed themselves sets nothing, whatever it carries', async () => {
    const [anna, bea] = await Promise.all([person(), person()]);
    expect(pairsOf([st('join', bea.pubKey, bea.pubKey, pairOf(bea, 'own device'))], [anna.pubKey]).size).toBe(0);
    expect(keysOf([st('join', bea.pubKey, bea.pubKey, pairOf(bea, 'own device'))], [anna.pubKey]).size).toBe(0);
  });
  it('a creation said by somebody else for them sets nothing', async () => {
    const [anna, bea] = await Promise.all([person(), person()]);
    expect(pairsOf([st('create', anna.pubKey, bea.pubKey, pairOf(bea, 'bea'))], [anna.pubKey]).size).toBe(0);
  });
  it('the first by descent stands, whatever the order of arrival or the hashes; a later join changes neither, at any version', async () => {
    const [anna, bea] = await Promise.all([person(), person()]);
    const first = st('join', anna.pubKey, bea.pubKey, pairOf(bea, 'first'), { hash: 'zzz' });
    const again = st('join', anna.pubKey, bea.pubKey, signJoinPair(bea, { circleId: C, commitment: 'cd'.repeat(32), personKey: key('again', 93) }), { hash: 'aaa', parentHash: 'zzz' });
    for (const lane of [[first, again], [again, first]]) {
      expect(pairsOf(lane, [anna.pubKey]).get(bea.pubKey)).toMatchObject({ commitment: COMMIT, personKey: key('first') });
      expect(keysOf(lane, [anna.pubKey]).get(bea.pubKey)).toMatchObject(key('first'));
    }
  });
  it('a bare person key on a join (no pair) sets nothing', async () => {
    const [anna, bea] = await Promise.all([person(), person()]);
    expect(keysOf([st('join', anna.pubKey, bea.pubKey, null, { payload: { personKey: key('bare') } })], [anna.pubKey]).size).toBe(0);
  });
  it('a later key comes only with the phrase: a root-revealed statement wins over the pair', async () => {
    const [anna, bea] = await Promise.all([person(), person()]);
    const lane = [st('join', anna.pubKey, bea.pubKey, pairOf(bea, 'first')), { kind: 'person-key', author: bea.pubKey, subject: bea.pubKey, hash: 'h9', payload: { version: 2, pubKey: 'K2' } }];
    expect(keysOf(lane, [anna.pubKey]).get(bea.pubKey)).toMatchObject({ version: 2, pubKey: 'K2' });
  });
  it('a creation signed by a member who founded nothing sets nothing: not at the start of the lane, not before the real join', async () => {
    const [anna, bea] = await Promise.all([person(), person()]);
    const lane = [st('create', anna.pubKey, anna.pubKey, pairOf(anna, 'anna')), st('join', anna.pubKey, bea.pubKey, pairOf(bea, 'real'), { hash: 'zz1' }),
      st('create', bea.pubKey, bea.pubKey, pairOf(bea, 'own device'), { hash: 'aa1' })];
    expect(pairsOf(lane, [anna.pubKey]).get(bea.pubKey).personKey).toEqual(key('real'));
  });
  it('a join the fold refuses (its author is no admin) sets nothing', async () => {
    const [anna, bea, cato] = await Promise.all([person(), person(), person()]);
    const lane = [st('join', anna.pubKey, cato.pubKey, pairOf(cato, 'cato'), { hash: 'mm1' }), st('join', cato.pubKey, bea.pubKey, pairOf(bea, 'own device'), { hash: 'aa2' }),
      st('join', anna.pubKey, bea.pubKey, pairOf(bea, 'real'), { hash: 'zz2', parentHash: 'mm1' })];
    expect(pairsOf(lane, [anna.pubKey]).get(bea.pubKey).personKey).toEqual(key('real'));
  });
  it('an admin whose chain forked still let in who they let in: the pair stands, and a join by somebody who was never an admin sets none', async () => {
    const [anna, bea, cato, dirk] = await Promise.all([person(), person(), person(), person()]);
    const made = st('create', anna.pubKey, anna.pubKey, pairOf(anna, 'anna'));
    const joined = st('join', anna.pubKey, bea.pubKey, pairOf(bea, 'real'), { parentHash: made.hash });
    const fork = st('role', anna.pubKey, bea.pubKey, null, { parentHash: made.hash, payload: { role: 'member' } });   // off the same parent
    // a member who was never an admin, forked too: what they signed lets nobody in, so it sets nothing either
    const plain = st('join', cato.pubKey, dirk.pubKey, pairOf(dirk, 'own device'));
    const plainFork = st('join', cato.pubKey, anna.pubKey, null);
    for (const lane of [[made, joined, fork, plain, plainFork], [plainFork, plain, fork, joined, made]]) {
      expect(pairsOf(lane, [anna.pubKey]).get(bea.pubKey)).toMatchObject({ commitment: COMMIT, personKey: key('real') });
      expect(pairsOf(lane, [anna.pubKey]).has(dirk.pubKey)).toBe(false);
    }
  });
  it('a second creation by the founder (a lost device signing with its own key) never puts its pair in place of the founder\'s', async () => {
    const anna = await person();
    const THIEF = 'cd'.repeat(32);
    const f = founding(anna, 'anna');
    const made = st('create', anna.pubKey, anna.pubKey, f.pair, { hash: 'mm3', authorKey: 'anna-phone', circleId: f.circleId });
    const stolen = (hash) => st('create', anna.pubKey, anna.pubKey, signJoinPair(anna, { circleId: f.circleId, commitment: THIEF, personKey: key('thief') }), { hash, authorKey: 'lost-laptop', circleId: f.circleId });
    // both parentless, both at depth 0, one author: no place in the lane says which came first, and no hash decides —
    // only the creation whose facts give the id does
    for (const second of [stolen('aa3'), stolen('zz3')]) {
      for (const lane of [[made, second], [second, made]]) {
        expect(pairsOf(lane, [anna.pubKey]).get(anna.pubKey)?.commitment, 'the second creation\'s commitment was taken').not.toBe(THIEF);
      }
    }
    // one creation: the founder's pair, as before
    expect(pairsOf([made], [anna.pubKey]).get(anna.pubKey)).toMatchObject({ commitment: COMMIT, personKey: key('anna') });
  });
  it('a join the host leaves out for its author\'s fork says what the member brought, and admits nobody', async () => {
    const [anna, bea, eve] = await Promise.all([person(), person(), person()]);
    const made = st('create', anna.pubKey, anna.pubKey, pairOf(anna, 'anna'));
    const left = (by, joiner, pair) => st('join', by.pubKey, joiner.pubKey, pair, { parentHash: made.hash });
    const fold = (unheardJoins) => foldRoster([made], { founders: [anna.pubKey], unheardJoins });
    const r = fold([left(anna, bea, pairOf(bea, 'real'))]);
    expect(r.joinPairs[bea.pubKey]).toMatchObject({ commitment: COMMIT, personKey: key('real') });
    expect(r.members).toEqual([anna.pubKey]);
    expect(fold([left(eve, bea, pairOf(bea, 'own device'))]).joinPairs[bea.pubKey], 'its author was never an admin').toBe(undefined);
    expect(fold([left(bea, bea, pairOf(bea, 'own device'))]).joinPairs[bea.pubKey], 'signed by the member themselves').toBe(undefined);
    const accepted = st('join', anna.pubKey, bea.pubKey, pairOf(bea, 'accepted'));
    expect(foldRoster([made, accepted], { founders: [anna.pubKey], unheardJoins: [left(anna, bea, pairOf(bea, 'other'))] }).joinPairs[bea.pubKey].personKey).toEqual(key('accepted'));
  });
});
