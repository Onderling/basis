/**
 * Noticeboard posts live in their circle's store, and its lane is their only carry. Both shells announce a landed post
 * through `setNoticeboardLandedHook`, neither registers the retired `circle-post` envelope, and the agent neither
 * copies a post into the circle store nor bridges one back: pinboard is handed the circles' stores (`hostCircles`)
 * and writes posts there itself. Shell files have no runtime coverage, so this reads the source.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { phoneWiringSource, readPhoneScreen } from '../support/phoneWiringSource.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(HERE, rel), 'utf8');
// The phone sets the hook through the shared inbound wiring (src/v2/inboundWiring.js), asked with `noticeboardLanded: true`
// — read through the phone's whole composition (screen → src/core → the shared map).
const phone = phoneWiringSource();
const viaWiring = /buildInboundWiring\(/.test(phone) && /noticeboardLanded: true/.test(phone);
// …and the web the same way: its call of the shared wiring, then the shared map
const web = read('../../web/v2/circleApp.js');
const webViaWiring = /buildInboundWiring\(/.test(web) && /noticeboardLanded: true/.test(web);
const SHELLS = { web: webViaWiring ? `${web}\n${read('../../src/v2/inboundWiring.js')}` : web, mobile: viaWiring ? phone : readPhoneScreen() };

describe('one carry for noticeboard posts', () => {
  for (const [shell, src] of Object.entries(SHELLS)) {
    it(`${shell}: bridges a landed post through the agent hook and registers no circle-post envelope`, () => {
      expect(src).toMatch(/setNoticeboardLandedHook\?\.\(landedNoticeboardHandler\(/);
      expect(src).not.toMatch(/'circle-post'\s*:/);
    });
  }
  it('the agent no longer fans a circle-post envelope by hand, nor copies a post into the circle store', () => {
    const ra = read('../../src/core/agent/realAgent.js');
    expect(ra).not.toMatch(/subtype:\s*'circle-post'/);
    expect(ra).not.toMatch(/fanNoticeboardItem|toCircleStorePost/);
    expect(ra).toMatch(/hostCircles:\s*\{/);
  });
});
