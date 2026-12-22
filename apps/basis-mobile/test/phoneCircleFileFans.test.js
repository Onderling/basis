/**
 * A FILE POSTED IN A CIRCLE ON THE PHONE IS FANNED TO THE MEMBERS (files in a circle, web parity). The phone's circle
 * media composition (src/core/circleMedia.js) used to hand mediaEmbed a session bucket in memory: the post's pointer
 * reached the members, the bytes never did. Now it hands the fan bucket, which sends the sealed bytes once through the
 * pinboard op `broadcastCircleMedia`, over the skill dispatch the bundle hands in at boot (App.js, with the key-event
 * wiring). The circle's seal is a stand-in here; the crossing with real agents is basis's
 * circleFileReachesMembers.relay.test.js.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { uploadBlob } from '@onderling/blob-gateway';
import { groupKeyStrategy } from '@onderling/pod-client';
import { setShellContentSeal } from '../../basis/src/v2/localStoreSeal.js';

const strategy = {
  seal: (text) => `fp1:${Buffer.from(text).toString('base64')}`,
  open: (sealed) => Buffer.from(sealed.slice(4), 'base64').toString(),
};
vi.mock('../src/core/circlePods.js', () => ({
  getCircleSealStrategy: async () => strategy,
  getCircleActorWebId: () => 'me',
  onCircleKeyVersionRaised: () => {},
}));
vi.mock('../src/core/mijHost.js', () => ({ resolveSealedThumbUri: async () => null }));

describe("the phone's circle media composition", () => {
  // the device store seals at rest and waits for the shell's key, as the phone's boot provides it
  beforeEach(() => { setShellContentSeal(groupKeyStrategy({ groupKey: 'A'.repeat(43) })); });
  afterEach(() => setShellContentSeal(null));
  it("fans a posted file's sealed bytes through broadcastCircleMedia, once", async () => {
    const { getCircleMediaComposition, setCircleMediaCallSkill } = await import('../src/core/circleMedia.js');
    const calls = [];
    setCircleMediaCallSkill(async (app, op, args) => { calls.push({ app, op, args }); return { sent: 1 }; });
    const comp = await getCircleMediaComposition('c1', null);
    const up = await uploadBlob({ bytes: new Uint8Array([1, 2, 3]), bucket: comp.mediaGateway.bucket, sealer: strategy.seal });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ app: 'pinboard', op: 'broadcastCircleMedia', args: { groupId: 'c1', key: up.key } });
    expect(calls[0].args.sealed.startsWith('fp1:')).toBe(true);
  });
});

// THE PHONE ENCODES A CIRCLE FILE FOR THE FAN'S CAP: two places hold the number, so the test holds them to one.
describe("the phone's picture for a circle", () => {
  it("the chat picker's preset aims at the fan bucket's cap", async () => {
    const { MEDIA_PRESET } = await import('../src/core/mediaPicker.js');
    const { FAN_FILE_MAX_BYTES } = await import('../../basis/src/v2/circleMediaFan.js');
    expect(MEDIA_PRESET.maxBytes).toBe(FAN_FILE_MAX_BYTES);
  });
});
