/**
 * QrScannerModal — full-screen camera + barcode-scan path for
 * basis-mobile (2026-05-27).
 *
 * Reuses the proven shape from apps/pinboard-mobile's OnboardScanScreen:
 *   - useCameraPermissions for runtime grant
 *   - CameraView with barcodeScannerSettings:{barcodeTypes:['qr']}
 *   - scanLock so one barcode = one onResult call
 *   - "Paste a code or link instead", a quiet button, when the camera isn't a fit
 *     (permission denied, blurry QR, simulator)
 *
 * It opens in the shared window (PartWindow: its title, ✕, a touch outside, the back key, a swipe down) and paints
 * its buttons with the shared Btn, the colours from the theme in force (useTheme), so its title is never dark on dark.
 *
 * Every code goes through the ONE scan router (`routeScan`, shared): `onResult({kind, payload})` is called for a code
 * that opens something; one that opens nothing (unreadable, made for the bot's chat, or not the kind this scanner was
 * opened FOR) is said here in words and the scanner stays open. `forKind`: the scanner was called for one purpose
 * (connecting a screen, pairing a device), so it routes only that kind.
 */

import React, { useState, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { routeScan, scanSayKey } from '../../../basis/src/v2/scanRoute.js';   // the one router (lint-scan-schemes)
import { useTheme } from '../screens/v2/themeContext.js';
import PartWindow from '../screens/v2/PartWindow.js';
import Btn from '../screens/v2/Btn.js';
import ThemedTextInput from '../screens/v2/ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

// `forKind`: the one kind this scanner was opened for (null: Me → Scan, every kind the router routes)
export default function QrScannerModal({ visible, onClose, onResult, t, forKind = null }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [permission, requestPermission] = useCameraPermissions();
  const [scanLock, setScanLock]   = useState(false);
  const [hint, setHint]           = useState(null);
  const [pasted, setPasted]       = useState('');
  const [showPaste, setShowPaste] = useState(false);

  const dispatch = useCallback((text) => {
    const r = routeScan(text, { for: forKind });
    const say = scanSayKey(r);
    if (say) { setHint(t(say)); return; }
    setScanLock(true);
    onResult?.({ kind: r.kind, payload: r.payload });
    onClose?.();
  }, [onResult, onClose, t, forKind]);

  const onBarcode = useCallback(({ data }) => {
    if (scanLock) return;
    dispatch(String(data));
  }, [scanLock, dispatch]);

  const submitPasted = useCallback(() => {
    dispatch(pasted.trim());
  }, [pasted, dispatch]);

  // Reset lock when the modal is shown again.
  React.useEffect(() => {
    if (visible) {
      setScanLock(false);
      setHint(null);
      setPasted('');
      setShowPaste(false);
    }
  }, [visible]);

  const paste = (
    <PasteToggle visible={showPaste} value={pasted} onChange={setPasted} onShow={() => setShowPaste(true)}
      onSubmit={submitPasted} t={t} styles={styles} />
  );
  return (
    <PartWindow visible={visible} title={t('chat.scan_heading')} onClose={onClose} testID="qr-scanner">
      {permission == null ? (
        <View style={styles.body}><Text style={styles.bodyText}>…</Text></View>
      ) : !permission.granted ? (
        <View style={styles.body}>
          <Text style={styles.bodyText}>{t('chat.scan_perm_rationale')}</Text>
          <Btn variant="primary" label={t('chat.scan_grant_perm')} onPress={requestPermission} style={styles.wide} testID="qr-scanner-allow" />
          {paste}
        </View>
      ) : (
        <>
          <CameraView
            style={styles.cameraSurface}
            facing="back"
            onBarcodeScanned={onBarcode}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          />
          <View style={styles.body}>
            <Text style={styles.bodyText}>{t('chat.scan_subheading')}</Text>
            {hint ? <Text style={styles.hintText}>{hint}</Text> : null}
            {paste}
          </View>
        </>
      )}
    </PartWindow>
  );
}

function PasteToggle({ visible, value, onChange, onShow, onSubmit, t, styles }) {
  if (!visible) {
    return <Btn variant="quiet" label={t('chat.scan_paste_link')} onPress={onShow} style={styles.wide} testID="qr-scanner-paste" />;
  }
  return (
    <View style={styles.pasteBlock}>
      <ThemedTextInput
        value={value} onChangeText={onChange}
        multiline placeholder={t('circle.scan.paste_placeholder')}
        style={styles.pasteInput}
        autoCapitalize="none" autoCorrect={false}
        accessibilityLabel="scan-paste-input"
      />
      <Btn variant="primary" label={t('chat.scan_paste_submit')} onPress={onSubmit} style={styles.wide} testID="qr-scanner-paste-submit" />
    </View>
  );
}

function makeStyles(theme) {
  const c = theme.color;
  return StyleSheet.create({
    body:          { paddingVertical: 12 },
    bodyText:      { fontSize: 14, color: c.inkSoft, lineHeight: 20, marginBottom: 12 },
    hintText:      { color: c.amber, fontSize: 13, marginBottom: 12 },
    cameraSurface: { aspectRatio: 1, backgroundColor: '#000' }, // hex-ok: QR scanner contrast (camera backdrop)
    wide:          { alignSelf: 'stretch', alignItems: 'center', marginTop: 8 },
    pasteBlock:    { marginTop: 12 },
    pasteInput:    { color: c.ink, minHeight: 80, borderWidth: 1, borderColor: c.line, borderRadius: 4, padding: 12, fontSize: 13, textAlignVertical: 'top' },
  });
}
