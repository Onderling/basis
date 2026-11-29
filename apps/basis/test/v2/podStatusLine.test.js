/**
 * My data's pod line, one choice both shells paint: signed in · the sign-in has expired · signed out. Found on a phone:
 * the screen said "Signed in" from the STORED webid while the session could no longer reach the pod, and the history
 * mirror said "Turning on…" for ever. The answer comes from `whoami` (the session's one answer, canAuthenticate on the
 * phone), never from a webid alone; the history line says the same sentence while the sign-in has expired.
 */
import { describe, it, expect } from 'vitest';
import { podStatusLine } from '../../src/v2/podStatusLine.js';
import { historyStatusLine } from '../../src/v2/historyMirror.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const WEBID = 'https://pod.test/me#me';

describe('podStatusLine', () => {
  it('signed in: the webid is shown, the sign-out is offered', () => {
    const l = podStatusLine({ signedIn: true, webid: WEBID });
    expect(l).toMatchObject({ state: 'signed-in', key: 'circle.mydata.pod_signed_in', vars: { webid: WEBID } });
  });
  it('a webid without a live session: the sign-in has EXPIRED, with a sign-in-again button', () => {
    const l = podStatusLine({ signedIn: false, webid: WEBID });
    expect(l).toMatchObject({ state: 'expired', key: 'circle.mydata.pod_expired', action: 'circle.mydata.pod_sign_in_again' });
  });
  it('nothing held: signed out', () => {
    expect(podStatusLine({ signedIn: false, webid: null })).toMatchObject({ state: 'signed-out', key: 'circle.mydata.pod_local' });
    expect(podStatusLine()).toMatchObject({ state: 'signed-out' });
  });
});

describe('the history line while the sign-in has expired', () => {
  it('says the same sentence, not "Turning on…"', () => {
    expect(historyStatusLine({ enabled: true, status: null, needsSignIn: true })).toEqual({ key: 'circle.mydata.pod_expired' });
  });
  it('a switch that is off stays off', () => {
    expect(historyStatusLine({ enabled: false, status: null, needsSignIn: true })).toEqual({ key: 'circle.mydata.history_off' });
  });
});

describe('the words', () => {
  it('en and nl as ruled', () => {
    expect(en.mydata.pod_expired.text).toBe('Your pod sign-in has expired. Sign in again to keep your copy up to date.');
    expect(nl.mydata.pod_expired.text).toBe('Je aanmelding bij je pod is verlopen. Meld je opnieuw aan om je kopie bij te houden.');
    expect(en.mydata.pod_sign_in_again.text).toBe('Sign in again');
    expect(nl.mydata.pod_sign_in_again.text).toBe('Opnieuw aanmelden');
  });
});
