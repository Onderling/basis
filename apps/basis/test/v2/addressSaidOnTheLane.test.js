/**
 * AN ADDRESS A MEMBER SAID ON THE LANE BINDS IN THE VERIFIERS' READ TOO. A re-key says the next address on the membership
 * lane (`membership.address`) beside the live announce. The roster shows it from that statement; the binding verifiers
 * read the plain trail (the spineless read), which knew the address only from the live announce. A member who missed the
 * announce showed the address and refused everything signed with it (a leave never landed: "the owner sees M gone").
 * The two reads have to agree, and the verifiers' read is never the looser one.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import {
  AgentIdentity, signJoinPair, newFoundingNonce, circleIdOfFounding, deriveCircleAddress, signCircleLinkFromSeed,
  signMemberProof, personKeyPubKeyB64,
} from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { projectCircleRoster } from '../../../pinboard/src/skills/index.js';

const PERSON_SEED = new Uint8Array(32).fill(5);
let CIRCLE = null; let FOUNDER = null; let create = null;
beforeAll(async () => {
  // a founding whose person key is a real one, so the member's word on an address can be checked
  const id = await AgentIdentity.generate(new VaultMemory());
  const nonce = newFoundingNonce();
  const facts = { founder: id.pubKey, commitment: `founding-commitment-${nonce.slice(0, 8)}`, personKey: { version: 1, pubKey: personKeyPubKeyB64(PERSON_SEED) }, nonce };
  CIRCLE = circleIdOfFounding(facts);
  FOUNDER = id.pubKey;
  const joinPair = signJoinPair(id, { circleId: CIRCLE, commitment: facts.commitment, personKey: facts.personKey, nonce });
  create = { hash: 'c0', kind: 'create', author: FOUNDER, authorKey: 'key-create', subject: FOUNDER, parentHash: null, deps: [], payload: { joinPair, authorRef: FOUNDER }, circleId: CIRCLE };
});
const store = () => ({ async listOpen({ type } = {}) { return type === 'group-rules' ? [{ id: 'r', type, addedBy: FOUNDER, addedAt: 1, source: { groupId: CIRCLE, rules: { name: CIRCLE }, version: 1 } }] : []; } });
const next = () => { const seed = new Uint8Array(32).fill(9); const address = deriveCircleAddress(seed, CIRCLE); return { address, proof: signCircleLinkFromSeed(seed, CIRCLE, CIRCLE, address, FOUNDER) }; };
/** The member's word for an address, by the person key at version 1 (`seed`: another key's word does not verify). */
const word = (address, seed = PERSON_SEED) => signMemberProof({ version: 1, seed }, CIRCLE, address, FOUNDER);
/** `by`: who signed it, as the member ref the lane hands (the founder's own, or somebody else's). */
const said = ({ address, proof }, { by = null, memberProof = word(address) } = {}) => ({
  hash: 'a1', kind: 'address', author: by ?? FOUNDER, authorKey: 'key-create', subject: FOUNDER, parentHash: 'c0', deps: [],
  payload: { address, proof, primary: true, ...(memberProof ? { memberProof } : {}), authorRef: by ?? FOUNDER }, circleId: CIRCLE,
});

/** The founder's addresses as the roster shows them, and as the binding verifiers read them, from the same lane. */
async function bothReads(stored, revokes = []) {   // `revokes`: what the ceremony read hands (retirements, person keys)
  const membershipRead = async () => ({ bodies: [create, ...stored, ...revokes], disputed: new Set(), forkedKeys: new Map() });
  membershipRead.ceremony = async () => ({ bodies: revokes });
  membershipRead.landed = () => [{ ...create, payload: { ...create.payload, circleAddress: create.authorKey } }, ...stored];
  const read = async (spineless) => {
    const rows = await projectCircleRoster({ store: store(), groupId: CIRCLE, memberMapList: [{ webid: FOUNDER, role: 'admin' }], membershipRead, ...(spineless ? { skipSpine: true, withRetirements: true } : {}) });
    const row = rows.find((m) => m.webid === FOUNDER);
    return [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);
  };
  return { roster: await read(false), verifiers: await read(true) };
}

describe('an address said on the membership lane', () => {
  it('binds in the verifiers\' read wherever the roster shows it, with no live announce', async () => {
    const n = next();
    const { roster, verifiers } = await bothReads([said(n)]);
    expect(roster, 'the roster shows the address the member said').toContain(n.address);
    expect(verifiers, 'the verifiers\' read does not know it: what it signs is refused').toContain(n.address);
  });

  it('…not when somebody else said it for the member', async () => {
    const n = next();
    const { roster, verifiers } = await bothReads([said(n, { by: 'someone-else' })]);
    expect(roster).not.toContain(n.address);
    expect(verifiers).not.toContain(n.address);
  });

  it('…not in the verifiers\' read without the member\'s word, or with a word the current person key did not give', async () => {
    // the person key moved on to version 2 (a re-key); a device the re-key cut off holds version 1 only
    const NEXT_SEED = new Uint8Array(32).fill(7);
    const moved = { hash: 'p2', kind: 'person-key', author: FOUNDER, authorKey: 'key-create', subject: FOUNDER, parentHash: 'c0', deps: [], payload: { version: 2, pubKey: personKeyPubKeyB64(NEXT_SEED), authorRef: FOUNDER }, circleId: CIRCLE };
    const n = next();
    const v2 = signMemberProof({ version: 2, seed: NEXT_SEED }, CIRCLE, n.address, FOUNDER);
    expect((await bothReads([said(n, { memberProof: v2 })], [moved])).verifiers, 'the word of the current key').toContain(n.address);
    expect((await bothReads([said(n)], [moved])).verifiers, 'a word of the key before').not.toContain(n.address);
    expect((await bothReads([said(n, { memberProof: null })], [moved])).verifiers, 'no word').not.toContain(n.address);
  });

  // a word that is no word: none of these parses as the member's, so none may vouch (they were once taken as strings)
  const JUNK = ['', 'x', '0:AAAA', 'v2:AAAA', ' 2:AAAA'];
  const NEXT_SEED = new Uint8Array(32).fill(7);
  // (a function: the founder is made in beforeAll)
  const movedTo2 = () => ({ hash: 'p2', kind: 'person-key', author: FOUNDER, authorKey: 'key-create', subject: FOUNDER, parentHash: 'c0', deps: [], payload: { version: 2, pubKey: personKeyPubKeyB64(NEXT_SEED), authorRef: FOUNDER }, circleId: CIRCLE });

  it('…not on a word that is no word, with the person key moved on or not', async () => {
    for (const memberProof of JUNK) {
      const n = next();
      for (const revokes of [[], [movedTo2()]]) {
        const st = said(n); st.payload.memberProof = memberProof;
        const { verifiers } = await bothReads([st], revokes);
        expect(verifiers, `the word ${JSON.stringify(memberProof)} ${revokes.length ? 'after' : 'before'} the re-key`).not.toContain(n.address);
      }
    }
  });

  it('…not on a word of another key, though the person key never moved', async () => {
    const n = next();
    expect((await bothReads([said(n, { memberProof: word(n.address, new Uint8Array(32).fill(3)) })])).verifiers).not.toContain(n.address);
  });

  it('…not an address a lost device said for itself before the re-key: after it, the address does not bind', async () => {
    // the lost device holds the address being left and the person key before; it says an address of its own making
    const left = 'key-left';
    const mine = next();
    const planted = { ...said(mine), authorKey: left };
    const retire = { hash: 'r0', kind: 'address-revoke', author: FOUNDER, authorKey: 'key-create', subject: left, parentHash: 'c0', deps: [], payload: { authorRef: FOUNDER }, circleId: CIRCLE };
    const moved = movedTo2();
    for (const memberProof of [word(mine.address), ...JUNK]) {
      planted.payload = { ...planted.payload, memberProof };
      expect((await bothReads([planted], [moved, retire])).verifiers, `with the word ${JSON.stringify(memberProof).slice(0, 12)}`).not.toContain(mine.address);
    }
    // …nor with a word of the current key, from the address the retirement names
    planted.payload = { ...planted.payload, memberProof: signMemberProof({ version: 2, seed: NEXT_SEED }, CIRCLE, mine.address, FOUNDER) };
    expect((await bothReads([planted], [moved, retire])).verifiers).not.toContain(mine.address);
    expect((await bothReads([{ ...planted, authorKey: 'key-create' }], [moved, retire])).verifiers, 'the control: the member\'s own device').toContain(mine.address);
  });

  it('…and not once it is retired: deny-wins, in both reads', async () => {
    const n = next();
    const revoke = { hash: 'r1', kind: 'address-revoke', author: FOUNDER, authorKey: n.address, subject: n.address, parentHash: 'a1', deps: [], payload: { authorRef: FOUNDER }, circleId: CIRCLE };
    const before = await bothReads([said(n)]);
    expect(before.verifiers).toContain(n.address);
    const { roster, verifiers } = await bothReads([said(n)], [revoke]);
    expect(roster).not.toContain(n.address);
    expect(verifiers).not.toContain(n.address);
  });
});
