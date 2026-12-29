/**
 * DeliveryChip — how an OWN bubble says how far its message got, on mobile. ONE component for the circle bubble
 * and the contact thread's bubble (web: `buildDeliveryChip` in circleView.js, used by both renderers the same way).
 *
 * It paints nothing of its own: the glyph, tone, words and whether a tap can help all come from the SHARED
 * presentation table (`deliverySettings.js` → `deliveryPresentation`), the one web reads, so a DM and a circle
 * message can never shape or word the same fact differently. Null state, or a state that shows nothing → null.
 *
 * Its look is the grey line's under a circle bubble (CHAT_LINE_LOOK.foot, theme tokens only): its mark and words, and
 * a tap that can help is a text button, never a pill — the danger colour when it failed; the ticks stay in the grey of
 * the line, so nobody reads a colour as "read".
 */
import React, { useState } from 'react';
import { Pressable, Text, StyleSheet } from 'react-native';
import { deliveryPresentation, deliveryShownKey } from '../../../basis/src/v2/deliverySettings.js';
import { CHAT_LINE_LOOK } from '../../../basis/src/v2/uiParts.js';
import { t } from '../core/localisation.js';
import { useTheme } from '../screens/v2/themeContext.js';

// `inline`: a part of the grey line under a circle bubble (chatLineFoot), which spaces it; on its own (the contact
// thread) it keeps a little room above it
export default function DeliveryChip({ state, reason = null, waiting = null, relayGaveUp = null, rowId, onRetry = null, testIDPrefix = 'circle-delivery', inline = false }) {
  const theme = useTheme();
  // opened FOR what it says (the shared key: state, words, the count it waits for, the give-up hint): when that moves
  // on, the chip is closed again (web repaints a new one, the same)
  const [openedFor, setOpenedFor] = useState(null);
  const p = deliveryPresentation(state, { reason, waiting, relayGaveUp });
  const stateKey = deliveryShownKey(p);
  const opened = stateKey !== null && openedFor === stateKey;
  if (!p) return null;
  // the relay's give-up: its words BESIDE the rung's, and the chip a retry (the shared presentation decides; web the same)
  const label = p.hintKey ? `${t(p.labelKey, p.labelVars)} · ${t(p.hintKey)}` : t(p.labelKey, p.labelVars);
  // THE MARK, and the words only where the presentation keeps them in view (a failure, a wait on the person); else the
  // short words beside it ("2 of 5") or none. The words are always the screen reader's label, and a tap puts them in
  // the line; once they show, a tap that can help is the retry.
  const open = p.wordsInView || opened;
  const shortWords = p.shortKey ? t(p.shortKey, p.shortVars) : null;
  const line = open ? `${p.glyph} ${label}` : (shortWords ? `${p.glyph} ${shortWords}` : p.glyph);
  const styles = stylesFor(theme);
  const room = inline ? null : styles.room;
  const words = [styles.words, p.tone === 'warn' && styles.warn];
  const onPress = () => {
    if (!open) { setOpenedFor(stateKey); return; }
    if (p.retryable && onRetry) onRetry(rowId);
  };
  return (
    <Pressable
      style={room}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={`${testIDPrefix}-${p.state}-${rowId}`}
      onPress={onPress}
    >
      <Text style={words}>{line}</Text>
    </Pressable>
  );
}

const cache = new WeakMap();
function stylesFor(theme) {
  let s = cache.get(theme);
  if (!s) {
    const F = CHAT_LINE_LOOK.foot;
    s = StyleSheet.create({
      words:  { fontSize: theme.type[F.size], color: theme.color[F.fg] },
      warn:   { color: theme.color.danger },
      room:   { marginTop: theme.space[F.gap], alignSelf: 'flex-start' },
    });
    cache.set(theme, s);
  }
  return s;
}
