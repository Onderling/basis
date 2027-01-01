/**
 * basis-mobile v2 — the persona button (web twin: personaButton.js): top right on every tab, the persona's picture or
 * initials; a tap opens the persona panel over the tab. It is ringed in the colour of the person's presence (the shared
 * `availabilityRing`: availability and connection, four states, each an existing theme token), and its label names that state
 * (`personaButtonLabel`), so the colour is never the only signal.
 */
import React from 'react';
import { View, Text, Pressable, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import { PERSONA_BUTTON } from './fab.js';
import { availabilityRing, personaButtonLabel } from '../../../../basis/src/v2/mijWords.js';
import { NO_PERSONA_INITIALS } from '../../../../basis/src/v2/personaAvatar.js';

const RING = 2;

export default function PersonaButton({ avatar, availability = null, connected = false, onPress }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const ring = availabilityRing(availability, { connected });
  const size = PERSONA_BUTTON.size;
  // the avatar's own colour (looks.js personColour, its first form): the same colour as the screen's accent
  const own = theme.personColour ?? null;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={personaButtonLabel(availability, { connected, t })} testID="persona-button"
      style={{ position: 'absolute', top: (insets?.top ?? 0) + PERSONA_BUTTON.top - RING, right: PERSONA_BUTTON.right - RING, width: size + 2 * RING, height: size + 2 * RING,
        borderRadius: size / 2 + RING, borderWidth: RING, borderColor: theme.color[ring.token], alignItems: 'center', justifyContent: 'center' }}>
      <View testID={`persona-button-ring-${ring.state}`} style={{ width: size - 2, height: size - 2, borderRadius: (size - 2) / 2, overflow: 'hidden', backgroundColor: own ? own.avatar : theme.color.accent, alignItems: 'center', justifyContent: 'center' }}>
        {avatar.uri
          ? <Image source={{ uri: avatar.uri }} style={{ width: size - 2, height: size - 2 }} accessibilityLabel={avatar.name ?? ''} />
          : <Text style={{ color: own ? theme.color.onTint : theme.color.white, fontWeight: '700', fontSize: 13 }}>{avatar.initials ?? NO_PERSONA_INITIALS}</Text>}
      </View>
    </Pressable>
  );
}
