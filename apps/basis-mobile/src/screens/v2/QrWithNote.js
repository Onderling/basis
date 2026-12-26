/**
 * A QR CODE ON THE PHONE, WITH THE NOTE WHEN A CAMERA MAY MISS IT — the one way a phone screen shows a code. It asks
 * the shared `qrFit` (the web's `paintQr` asks the same): above version 15 the code is drawn with a note under it
 * (send the link, show it larger, the screen brighter); a code too big to draw shows the note IN PLACE of the code,
 * where react-native-qrcode-svg would otherwise throw or leave the square empty.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import QRCode from 'qrcode';
import { QrCodeView } from '@onderling/react-native/qr/view';
import { qrFit } from '@onderling-app/basis';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';

/** The same props as QrCodeView. */
export default function QrWithNote({ value, size, ecl = 'M', ...rest }) {
  const theme = useTheme();
  const fit = React.useMemo(() => qrFit(QRCode, value, ecl), [value, ecl]);
  const note = fit.noteKey ? (
    <Text style={[styles.note, { color: theme.color.inkSoft }]}>{t(fit.noteKey)}</Text>
  ) : null;
  if (!fit.drawable) return note;
  return (
    <View style={styles.wrap}>
      <QrCodeView value={value} size={size} ecl={ecl} {...rest} />
      {note}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  note: { fontSize: 13, marginTop: 6, textAlign: 'center' },
});
