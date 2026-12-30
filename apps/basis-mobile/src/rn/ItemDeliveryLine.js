/**
 * ItemDeliveryLine — the line under an item this device wrote and that has not left it (a list row, a task, a list
 * entry, a noticeboard post), on mobile. ONE component for every item surface (web: `itemDeliveryLine.js`). It paints
 * the presentation the shared follower gives (`followItemDelivery` → the chat bubble's `deliveryPresentation`): glyph
 * and words. Nothing to say → nothing painted.
 */
import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { t } from '../core/localisation.js';
import { useTheme } from '../screens/v2/themeContext.js';

export default function ItemDeliveryLine({ presentation, itemId = '', style = null }) {
  const theme = useTheme();
  if (!presentation?.labelKey) return null;
  const stopped = presentation.state === 'failed' || presentation.state === 'undeliverable';
  return (
    <Text
      accessibilityRole="text"
      testID={`item-delivery-${presentation.state}-${itemId}`}
      style={[styles.line, { color: stopped ? theme.color.danger : theme.color.inkSoft }, style]}
    >
      {`${presentation.glyph ?? ''} ${t(presentation.labelKey, presentation.labelVars)}`.trim()}
    </Text>
  );
}

const styles = StyleSheet.create({ line: { marginTop: 2, fontSize: 11 } });
