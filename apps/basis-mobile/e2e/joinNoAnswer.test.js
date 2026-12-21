/* global device, element, by, waitFor */
// A JOIN THAT GETS NO ANSWER SAYS SO, ON THE PHONE. The joiner taps Join, reads "Joining…", and when no device of the
// circle answers the redeem the wizard says it, in words, where it is seen: "No admin is online right now — try again
// later. The invitation stays valid." (On two phones, 2026-12-21, the joiner was back at Join with no word: the line sat at the foot of the
// scrolling step.) Bram (e2e/support/relayPeer.mjs) makes a circle and its invite; the walk names an admin address in
// the invite that nobody holds, so the phone reaches the relay, sends its redeem, and hears nothing back.
// Deletes the app; Samsung or emulator only.

const { launch, isVisible, soon, tapSoon, firstOf, firstBoot, emulatorOnly } = require('./support/ui');
const { startPeer } = require('./support/peer');

let peer = null;

/** The invite with its admin address replaced by one nobody holds (base64url JSON after the scheme). */
function unansweredInvite(uri) {
  const PREFIX = 'onderling-invite://';
  const body = uri.slice(PREFIX.length);
  const inv = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  inv.adminPeerAddr = `nobody-${Date.now().toString(36)}`;
  return PREFIX + Buffer.from(JSON.stringify(inv), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('a join whose redeem gets no answer', () => {
  beforeAll(async () => {
    emulatorOnly('joinNoAnswer');
    peer = await startPeer(['--handle', 'bram']);
    await launch({ fresh: true });
    await firstBoot();
  });
  afterAll(async () => { peer?.stop(); });

  it('says no admin is online, beside the Join button', async () => {
    await device.openURL({ url: unansweredInvite(peer.ready.invite) });
    const step = async (box, nextId) => {
      await soon(by.id(box), 60_000);
      for (let i = 0; i < 3; i += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        await element(by.id(box)).tap();
        await tapSoon(by.id('join-next'));
        if (await firstOf([by.id(nextId)], 6_000) === 0) return;
      }
      throw new Error(`the join wizard did not move past ${box}`);
    };
    await step('join-rules-accept', 'join-privacy-accept');
    await step('join-privacy-accept', 'wizard-handle');
    if (await isVisible(by.id('wizard-handle'))) await element(by.id('wizard-handle')).replaceText('anna');
    await tapSoon(by.id('join-submit'));
    // the redeem waits for an answer that never comes; then the line, on screen without scrolling
    await waitFor(element(by.text('No admin is online right now — try again later. The invitation stays valid.'))).toBeVisible().withTimeout(120_000);
    await device.takeScreenshot('noanswer-01-said');
    if (!(await isVisible(by.id('join-submit')))) throw new Error('the Join button is gone: the wizard did not keep the invite for a retry');
    // The act line above the wizard once said this failure as a code ("That did not work: admin-unreachable"). This walk
    // cannot ask for it: the line is painted in the app's window under the wizard's modal, which Detox does not search
    // (a check for it passed while it showed). It is held by test/v2/actState.test.js over the real join composition.
  });
});
