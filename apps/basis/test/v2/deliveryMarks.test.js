/**
 * HOW FAR A LINE GOT, AS A SMALL MARK (Frits 2026-12-28/29). Under my own line the delivery is a mark: a clock while
 * it is still here, one tick once it left, two ticks once their app has it, all in the grey of the line (never a
 * colour, so nobody reads "blue = read" into it). The words stay the screen reader's label and come back in the line
 * after a tap. A mark alone only where nothing is asked of the person: a failure, a line that cannot be delivered, a
 * wait that needs them and a relay's give-up keep their words in view.
 */
import { describe, it, expect } from 'vitest';
import { deliveryPresentation, DELIVERY_MARKS } from '../../src/v2/deliverySettings.js';
import { HELD_FOR_RETIRE, HELD_FOR_HISTORY } from '../../src/v2/deliveryState.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const at = (o, key) => key.replace(/^circle\./, '').split('.').reduce((v, k) => v?.[k], o);

describe('the mark under my own line', () => {
  it('sending is a clock, sent one tick, their app has it two ticks, words behind a tap', () => {
    expect(deliveryPresentation('pending')).toMatchObject({ glyph: DELIVERY_MARKS.clock, wordsInView: false });
    expect(deliveryPresentation('maybe-received')).toMatchObject({ glyph: DELIVERY_MARKS.tick, wordsInView: false });
    expect(deliveryPresentation('stored')).toMatchObject({ glyph: DELIVERY_MARKS.ticks, wordsInView: false });
  });

  it('the ticks never take a colour', () => {
    for (const s of ['pending', 'maybe-received', 'stored']) expect(deliveryPresentation(s).tone, s).toBe('muted');
  });

  it('a wait that goes by itself is a clock; one that needs the person keeps its words', () => {
    expect(deliveryPresentation('pending', { reason: HELD_FOR_HISTORY })).toMatchObject({ glyph: DELIVERY_MARKS.clock, wordsInView: false });
    expect(deliveryPresentation('pending', { reason: HELD_FOR_RETIRE })).toMatchObject({ glyph: DELIVERY_MARKS.clock, wordsInView: true });
    expect(deliveryPresentation('maybe-received', { reason: 'waiting-for-connection' })).toMatchObject({ glyph: DELIVERY_MARKS.clock, wordsInView: false });
  });

  it('a failure, a line that cannot be delivered and a relay\'s give-up keep their words in view', () => {
    expect(deliveryPresentation('failed')).toMatchObject({ glyph: DELIVERY_MARKS.warn, wordsInView: true, tone: 'warn' });
    expect(deliveryPresentation('undeliverable')).toMatchObject({ glyph: DELIVERY_MARKS.no, wordsInView: true });
    expect(deliveryPresentation('maybe-received', { relayGaveUp: true })).toMatchObject({ wordsInView: true, retryable: true });
  });

  it('sent to some members: one tick and the count in the line, the whole sentence behind the tap', () => {
    const p = deliveryPresentation('maybe-received', { waiting: { sent: 2, of: 5 } });
    expect(p).toMatchObject({ glyph: DELIVERY_MARKS.tick, wordsInView: false, shortKey: 'circle.chat.delivery.on_its_way_short', shortVars: { reached: 2, of: 5 } });
    expect(at(en, p.shortKey)?.text).toBe('{{reached}} of {{of}}');
    expect(at(nl, p.shortKey)?.text).toBe('{{reached}} van {{of}}');
  });

  it('the marks are text marks, never an emoji', () => {
    for (const m of Object.values(DELIVERY_MARKS)) expect(/\p{Extended_Pictographic}(?!\uFE0E)/u.test(m), m).toBe(false);
  });
});
