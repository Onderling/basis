/**
 * ADD A DEVICE WITH MANY CIRCLES DRAWS A CODE, SEALED PART AND ALL. The offer's circles fit a QR once packed, but its
 * two sealed parts (the personas, the offering device's record) were each JSON padded to 512 bytes: at 23 circles the
 * real offer was again too big for any QR (the phone walk, 2026-12-24). They are now ONE box, packed, padded to 256.
 */
import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import { randomBytes } from 'node:crypto';
import { Bootstrap, signDeviceDelegation, deviceDelegationPubKey, deriveDeviceSeed } from '@onderling/core';
import { encodeEnrollOffer, sealOfferPart, openOfferDevices, openOfferPersonas, openOfferEpochs } from '../../src/v2/enrollOffer.js';

const circles = (n) => Array.from({ length: n }, () => ({ id: `cc-${randomBytes(4).toString('hex')}`, address: randomBytes(32).toString('base64url') }));

describe('the add-a-device offer with its sealed part', () => {
  it('23 circles, the personas and this device\'s record sealed: a code that can be drawn', () => {
    const root = Bootstrap.create().bootstrap;
    const seed = deriveDeviceSeed(root.deriveAgentSeed('default'), 'wire-1');
    const rec = signDeviceDelegation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId: 'wire-1', pubKey: deviceDelegationPubKey(seed) });
    const uri = encodeEnrollOffer({
      relays: [], circles: circles(23),
      sealed: sealOfferPart(root.deriveAgentSeed('recovery-seal'), { personas: [], records: { default: rec }, epochs: { default: 0 } }),
    });
    expect(() => QRCode.create(uri, { errorCorrectionLevel: 'M' }), `${uri.length} characters`).not.toThrow();
  });

  it('one phrase opens both halves; the box\'s length says only how many steps of 256, not what is in it', () => {
    const { bootstrap: root, mnemonic } = Bootstrap.create();
    const seed = root.deriveAgentSeed('recovery-seal');
    const rec = { profileId: 'default', deviceId: 'w', pubKey: 'DEVICE-PUBKEY', by: 'a', sig: 's' };
    const personas = [{ id: 'p-aaaaaaaaaaaa', name: 'Werk', circles: [{ id: 'c9', handle: 'fw', address: 'addr-9' }] }];
    const uri = encodeEnrollOffer({ circles: circles(1), sealed: sealOfferPart(seed, { personas, records: { default: rec }, epochs: { default: 2 } }) });
    expect(openOfferDevices(uri, mnemonic)).toEqual({ default: rec });
    expect(openOfferEpochs(uri, mnemonic)).toEqual({ default: 2 });
    expect(openOfferPersonas(uri, mnemonic)).toEqual([{ id: 'p-aaaaaaaaaaaa', name: 'Werk', circles: [{ id: 'c9', handle: 'fw', address: 'addr-9' }] }]);
    const other = Bootstrap.create().mnemonic;
    expect(openOfferDevices(uri, other)).toEqual({});
    expect(openOfferPersonas(uri, other)).toEqual([]);
    const none = sealOfferPart(seed, { personas: null, records: { default: rec } });
    const some = sealOfferPart(seed, { personas, records: { default: rec } });
    expect(none.length, 'no personas and one persona look alike').toBe(some.length);
    expect(openOfferPersonas(encodeEnrollOffer({ circles: circles(1), sealed: none }), mnemonic), 'a device without the root seals no personas').toEqual([]);
  });
});
