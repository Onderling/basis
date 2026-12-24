/**
 * ConfirmWindowHost — paints the confirm gate's question (src/core/confirmDispatch.js `confirmWindow`) in the shared
 * window, in the app's own colours: the question as the title, the message, the accept as the one button (danger
 * when the op destroys). Every way the window closes is a cancel. Mounted once, in App.js; the twin of web's confirm
 * in its window (web/v2/confirmDialog.js).
 */
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import PartWindow from './PartWindow.js';
import Btn from './Btn.js';
import { useTheme } from './themeContext.js';
import { partStyles } from './partStyles.js';
import { confirmWindow } from '../../core/confirmDispatch.js';

export default function ConfirmWindowHost({ store = confirmWindow }) {
  const [open, setOpen] = useState(null);
  useEffect(() => store.subscribe(setOpen), [store]);
  const theme = useTheme();
  const r = open?.request ?? {};
  return (
    <PartWindow visible={!!open} title={r.title ?? ''} closeLabel={r.cancelLabel ?? null} onClose={() => open?.settle(false)}
      testID="confirm-window"
      actions={<Btn variant={r.severity === 'danger' ? 'danger' : 'primary'} label={r.acceptLabel ?? ''} onPress={() => open?.settle(true)} testID="confirm-window-accept" />}>
      <Text style={partStyles(theme).window.message}>{r.message ?? ''}</Text>
    </PartWindow>
  );
}
