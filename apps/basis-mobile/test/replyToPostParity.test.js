/**
 * Reply-to-post parity (web ≡ mobile) — a reply to a noticeboard post has ONE home on both v2 shells:
 * the contact thread. Both peer routers register the SAME shared handler for the reply's wire subtype,
 * both reply doors go through the SAME shared helper (send + persist our side + open the thread), and
 * both thread renderers paint the same "reply to a post" marker. A shell that drops any of the three is
 * the drift this test exists for (decided 2026-09-03; before it, web dropped the reply and mobile
 * painted it into a thread v2 hides).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { phoneWiringSource } from '../../basis/test/support/phoneWiringSource.js';

const here = (p) => resolve(__dirname, p);
const read = (p) => readFileSync(here(p), 'utf8');

describe('reply-to-post surface parity', () => {
  const webApp    = read('../../basis/web/v2/circleApp.js');
  // …and the web's router the same way: the shell, then the shared map it composes (src/v2/inboundWiring.js)
  const webRouter = /buildInboundWiring\(/.test(webApp) ? `${webApp}\n${read('../../basis/src/v2/inboundWiring.js')}` : webApp;
  // The phone's router is read through its whole composition: screen → src/core/phoneInboundWiring.js → the shared map.
  const mobileApp = phoneWiringSource();
  const webThread    = read('../../basis/web/v2/contactThread.js');
  const mobileThread = read('../src/screens/v2/ContactThreadScreen.js');
  const mobileBoard  = read('../src/screens/v2/CircleNoticeboard.js');

  it('both peer routers route chat-message through the shared threaded-chat handler', () => {
    for (const src of [webRouter, mobileApp]) {
      expect(src).toMatch(/'chat-message':\s+(blockedFirst\([^\n]{0,80}?,\s*)?makeHandleThreadedChat\(/);   // through the block check first (a block refuses direct contact)
      expect(src).toMatch(/core\/handlers\/threadedChat\.js/);
    }
  });

  it('both reply doors go through the shared replyToPost helper (no raw respondToItem call)', () => {
    // Matched piecewise, not as one line: the call spans lines on web and reformatting it is not drift.
    expect(webApp).toMatch(/replyToPost\(\{[\s\S]{0,240}callSkill: pinboardCall[\s\S]{0,240}contactChannel: circleContactChannel/);
    expect(mobileBoard).toMatch(/replyToPost\(\{[\s\S]{0,120}callSkill, contactChannel[\s\S]{0,120}itemId: post\.id, body/);
    expect(webApp).not.toMatch(/pinboardCall\('pinboard', 'respondToItem'/);
    expect(mobileBoard).not.toMatch(/callSkill\('pinboard', 'respondToItem'/);
  });

  it('both shells key an inbound turn on the PERSON, not the address it arrived at', () => {
    // Frits 2026-09-03. A shell that stops passing the resolver silently goes back to one thread per
    // route — which is what the phone walk found, and what looks like two people who are one.
    for (const src of [webRouter, mobileApp]) {
      expect(src).toMatch(/'chat-message':[\s\S]{0,900}identityOf:/);
      expect(src).toMatch(/'file-share':[\s\S]{0,900}identityOf:/);
      expect(src).toMatch(/identityOfAddress/);
    }
  });

  it('both reply doors make the poster a contact row (the first-DM rule)', () => {
    // Walked on a phone: without this the thread a reply starts is unreachable once you navigate away.
    expect(webApp).toMatch(/replyToPost\(\{[\s\S]{0,320}notePeer:/);
    expect(mobileBoard).toMatch(/replyToPost\(\{[\s\S]{0,160}notePeer/);
  });

  it('both boards name the poster through the shared roster resolution', () => {
    // The tab showed a shortened raw address (web) or nothing at all (mobile) while the screen-mode
    // noticeboard block beside it stamped the roster label. Same resolution on both now.
    expect(webApp).toMatch(/addedByLabel: memberLabelFor\(/);
    expect(mobileBoard).toMatch(/addedByLabel: memberLabelFor\(/);
    expect(mobileBoard).toMatch(/nb-author-/);   // …and mobile actually paints it
  });

  it('both thread renderers paint the reply-to-post marker from the one locale key', () => {
    expect(webThread).toMatch(/circle\.contacts\.reply_to_post/);
    expect(mobileThread).toMatch(/circle\.contacts\.reply_to_post/);
  });
});
