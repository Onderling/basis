/**
 * An envelope is signed as the self it names, or not at all. With two personas on one device, an address with no
 * identity behind it used to be signed and sealed with the device's main key: the peer learned that key.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { SecurityLayer, SEC } from '../../src/security/SecurityLayer.js';
import { AgentIdentity } from '../../src/identity/AgentIdentity.js';
import { SENDER_KEY_FIELD } from '../../src/security/senderKey.js';
import { InternalBus, InternalTransport } from '../../src/transport/InternalTransport.js';
import { mkEnvelope, P } from '../../src/Envelope.js';

const identity = () => AgentIdentity.generate(new VaultMemory());
async function device() {
  const [main, persona, peer] = await Promise.all([identity(), identity(), identity()]);
  const sec = new SecurityLayer({ identity: main });
  sec.registerPeer(peer.pubKey, peer.pubKey);
  return { main, persona, peer, sec };
}
const refused = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };

describe('who an outbound envelope is signed as', () => {
  it('the main key for its own address, a persona for the persona\'s', async () => {
    const { main, persona, peer, sec } = await device();
    sec.addSelfIdentity('persona-addr', persona);
    expect(sec.encrypt(mkEnvelope(P.HI, main.pubKey, peer.pubKey, {}))[SENDER_KEY_FIELD]).toBe(main.pubKey);
    expect(sec.encrypt(mkEnvelope(P.HI, 'persona-addr', peer.pubKey, {}))[SENDER_KEY_FIELD]).toBe(persona.pubKey);
  });

  it('a persona whose identity is not registered (or no longer) is refused, hello and message', async () => {
    const { persona, peer, sec } = await device();
    for (const kind of [P.HI, P.OW]) {
      expect(refused(() => sec.encrypt(mkEnvelope(kind, persona.pubKey, peer.pubKey, {})))).toBe('UNKNOWN_SPEAKER');
    }
    sec.addSelfIdentity('persona-addr', persona);
    sec.removeSelfIdentity('persona-addr');
    expect(refused(() => sec.encrypt(mkEnvelope(P.OW, 'persona-addr', peer.pubKey, {})))).toBe('UNKNOWN_SPEAKER');
    expect(SEC.UNKNOWN_SPEAKER).toBe('UNKNOWN_SPEAKER');
  });

  it('a transport\'s own address speaks as the main key only when the transport was opened for it', async () => {
    const { main, persona, peer, sec } = await device();
    const hello = async (opts) => {
      const bus = new InternalBus();
      const tx = new InternalTransport(bus, 'network-addr', opts);
      const there = new InternalTransport(bus, peer.pubKey);
      const heard = []; there.setReceiveHandler((e) => heard.push(e));
      tx.useSecurityLayer(sec);
      await tx.connect(); await there.connect();
      const error = await tx.sendHello(peer.pubKey, {}).then(() => null, (e) => e.code);
      await new Promise((r) => setTimeout(r, 5));
      return { error, signedBy: heard.map((e) => e[SENDER_KEY_FIELD]) };
    };
    expect(await hello({ identity: main })).toEqual({ error: null, signedBy: [main.pubKey] });
    expect(await hello({ identity: persona })).toEqual({ error: 'UNKNOWN_SPEAKER', signedBy: [] });
    expect(await hello({}), 'a transport that does not say whose it is speaks as nobody').toEqual({ error: 'UNKNOWN_SPEAKER', signedBy: [] });
    expect(refused(() => sec.encrypt(mkEnvelope(P.OW, 'network-addr', peer.pubKey, {}), { address: 'network-addr', pubKey: null }))).toBe('UNKNOWN_SPEAKER');
  });

  it('after the main identity is replaced, its earlier address speaks as the new one', async () => {
    const { main, peer, sec } = await device();
    const next = await identity();
    sec.swapIdentity(next);
    expect(sec.encrypt(mkEnvelope(P.HI, main.pubKey, peer.pubKey, {}))[SENDER_KEY_FIELD]).toBe(next.pubKey);
  });
});
