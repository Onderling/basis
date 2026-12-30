/**
 * The Ask button with its field (RN), the twin of web's `offeringAskForm.js` over the same shared
 * `src/v2/offeringAskForm.js`: under a match below my own ask, and on a member's card per offering.
 */
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useTheme } from './themeContext.js';
import Btn from './Btn.js';
import ThemedTextInput from './ThemedTextInput.js';
import { askButtonKey } from '../../../../basis/src/v2/offeringAskForm.js';
import { t } from '../../core/localisation.js';

/** `onSend(text)` answers with the line to show; `onOpen` opens the conversation, offered once the question is sent. */
export default function OfferingAskForm({ id, startText = '', away = false, onSend, onOpen = null, beside = null }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(startText);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);

  const send = async () => {
    const words = text.trim();
    if (!words || busy) return;
    setBusy(true);
    const r = await onSend(words);
    setBusy(false);
    setSaid(r);
    if (r.sent) { setOpen(false); setText(''); }
  };

  return (
    <View style={{ gap: 6 }}>
      {open ? (
        <ThemedTextInput
          style={{ borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, padding: 8, fontSize: 14, color: theme.color.ink }}
          value={text} onChangeText={setText} multiline autoFocus
          placeholder={t('circle.offerings.ask.field')} placeholderTextColor={theme.color.inkSoft}
          accessibilityLabel={t('circle.offerings.ask.field')} testID={`${id}-field`} />
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {open
          ? <Btn variant="primary" label={t('circle.contacts.send')} onPress={send} disabled={busy} testID={`${id}-send`} />
          : <Btn variant="primary" label={t(askButtonKey({ away }))} onPress={() => { setSaid(null); setOpen(true); }} testID={id} />}
        {said?.sent && typeof onOpen === 'function'
          ? <Btn label={t('circle.offerings.ask.open')} onPress={onOpen} testID={`${id}-open`} /> : null}
        {beside}
      </View>
      {said ? <Text style={{ fontSize: 13, color: theme.color.inkSoft }} accessibilityLiveRegion="polite" testID={`${id}-said`}>{t(said.key)}</Text> : null}
    </View>
  );
}
