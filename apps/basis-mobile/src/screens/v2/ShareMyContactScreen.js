/**
 * basis-mobile v2 — Share my contact (a Mij sub-screen; web parity with `web/v2/shareMyContact.js`, 2026-09-19).
 *
 * This person's contact three ways: a QR for a camera in the room, the raw `onderling-contact://` code, and the
 * LINK — the hosted web app's URL with the card in the fragment, which adds the contact when opened (web's boot
 * and this app's link receiver both read it through the one `contactCardFromLink`). The phone's own way to hand
 * a link over is the share sheet, so that is the one button. Paint only: the shared `loadShareMyContact`
 * resolves the card and the link; a missing card is said, not guessed.
 *
 * The link needs to know where the web app lives — `EXPO_PUBLIC_WEB_APP_URL` (e.g. https://onderling.org/basis/).
 * Unset ⇒ no link row; the QR and the code still stand.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Share, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QrCodeView } from '@onderling/react-native/qr/view';
import { loadShareMyContact, sharedLinkState, sharedLinkWords, withdrawSharedLink, CONTACT_QR } from '../../../../basis/src/v2/contactCardLink.js';
import { flipCardRoute } from '../../../../basis/src/v2/cardRoutes.js';
import { t, lang } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import { FAB_CLEARANCE } from './fab.js';

export const WEB_APP_URL = process.env.EXPO_PUBLIC_WEB_APP_URL || null;

export default function ShareMyContactScreen({ callSkill, onBack, backLabel = null, appUrl = WEB_APP_URL }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar: a back link under it cannot be tapped
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const [state, setState] = useState({ loading: true, payload: null, link: null, qr: null, token: null, linkState: null });
  // every showing mints a NEW link (L806): a withdraw shows a fresh one, so it reloads like a new showing
  const [showing, setShowing] = useState(0);
  // the route ticks (cardRoutes.js): null = every route the card can name; a flip shows the card again
  const [routes, setRoutes] = useState(null);
  // A tap enlarges the QR to the screen's width, for a camera across the table; a second tap brings it back.
  const [large, setLarge] = useState(false);
  const { width: screenW } = useWindowDimensions();
  const qrSize = large ? Math.max(CONTACT_QR.size, Math.min(screenW - 48, 560)) : Math.min(CONTACT_QR.size, screenW - 48);

  useEffect(() => {
    let alive = true;
    (async () => {
      const r = typeof callSkill === 'function' ? await loadShareMyContact({ callSkill, appUrl, routes }) : { payload: null, link: null, qr: null, token: null, available: [], ticked: [] };
      const linkState = r.token ? sharedLinkWords(await sharedLinkState({ callSkill, token: r.token }), { t, lang: lang() }) : null;
      if (alive) setState({ loading: false, ...r, linkState });
    })();
    return () => { alive = false; };
  }, [callSkill, appUrl, showing, routes]);
  const flipRoute = (route) => setRoutes(flipCardRoute(state.available, state.ticked, route));

  const withdraw = async () => {
    if (!state.token) return;
    await withdrawSharedLink({ callSkill, token: state.token });
    setShowing((n) => n + 1);
  };

  const share = () => {
    const message = state.link ?? state.payload;
    if (message) Share.share({ message }).catch(() => { /* the sheet was dismissed */ });
  };

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={[styles.content, { paddingBottom: FAB_CLEARANCE }]} testID="share-my-contact-screen">
      <Pressable onPress={onBack} accessibilityRole="button" testID="share-contact-back">
        <Text style={styles.back}>{backLabel ?? t('circle.back_to', { place: t('circle.tab.vandaag') })}</Text>
      </Pressable>
      <Text style={styles.title}>{t('circle.shareContact.title')}</Text>
      {state.loading ? (
        <Text style={styles.muted}>{t('circle.loading')}</Text>
      ) : !state.payload ? (
        <Text style={styles.error} testID="share-contact-error">{t('circle.shareContact.error')}</Text>
      ) : (
        <View>
          <Text style={styles.note}>{t('circle.shareContact.hint')}</Text>
          {/* the QR is the LINK when there is one (a camera opens it), else the code — the shared loader decides */}
          {/* drawn with the shared contact-QR settings (level L, the standard quiet zone) — a phone camera is the test */}
          <Pressable style={styles.qrBox} onPress={() => setLarge((v) => !v)} accessibilityRole="imagebutton" testID="share-contact-qr">
            <QrCodeView value={state.qr ?? state.payload} size={qrSize} ecl={CONTACT_QR.errorCorrectionLevel} />
          </Pressable>
          <Text style={styles.label}>{t('circle.shareContact.code_label')}</Text>
          <Text style={styles.value} selectable numberOfLines={3} testID="share-contact-code">{state.payload}</Text>
          {state.link ? (
            <View>
              <Text style={styles.label}>{t('circle.shareContact.link_label')}</Text>
              <Text style={styles.value} selectable numberOfLines={3} testID="share-contact-link">{state.link}</Text>
              {/* the link's state and its withdraw: its first opener writes directly, anyone after is a request (L806) */}
              {state.linkState ? <Text style={styles.label} testID="share-contact-link-state">{state.linkState}</Text> : null}
              {state.token ? (
                <Pressable onPress={withdraw} accessibilityRole="button" testID="share-contact-withdraw">
                  <Text style={styles.withdraw}>{t('circle.shareContact.link_withdraw')}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {/* the route ticks: only when the card can name more than one route; the last one cannot go off */}
          {(state.available ?? []).length > 1 ? (
            <View testID="share-contact-routes">
              <Text style={styles.label}>{t('circle.shareContact.routes_label')}</Text>
              {state.available.map((route) => {
                const on = (state.ticked ?? state.available).includes(route);
                const last = on && (state.ticked ?? state.available).length === 1;
                return (
                  <Pressable key={route} onPress={() => flipRoute(route)} disabled={last} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: last }} testID={`share-contact-route-${route}`}>
                    <Text style={styles.route}>{`${on ? '☑' : '☐'} ${t(`circle.shareContact.route_${route}`)}`}</Text>
                  </Pressable>
                );
              })}
              <Text style={styles.label}>{t('circle.shareContact.routes_hint')}</Text>
            </View>
          ) : null}
          <Pressable style={styles.button} onPress={share} accessibilityRole="button" testID="share-contact-share">
            <Text style={styles.buttonText}>{t('circle.shareContact.share')}</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const makeStyles = (theme, insets) => StyleSheet.create({
  wrap:       { flex: 1, paddingTop: insets?.top ?? 0, backgroundColor: theme.color.paper },
  content:    { padding: 16, paddingBottom: 48 },
  back:       { fontSize: 15, color: theme.color.accent, marginBottom: 10 },
  title:      { fontSize: 20, fontWeight: '700', color: theme.color.ink, marginBottom: 6 },
  note:       { fontSize: 13, color: theme.color.inkSoft, marginBottom: 12 },
  muted:      { fontSize: 14, color: theme.color.inkSoft },
  error:      { fontSize: 14, color: theme.color.danger },
  qrBox:      { alignSelf: 'flex-start', padding: 8, backgroundColor: theme.color.white, borderRadius: 8, marginBottom: 12 },   // white behind the QR: scanner contrast
  label:      { fontSize: 12, color: theme.color.inkSoft, marginTop: 8 },
  value:      { fontFamily: 'monospace', fontSize: 12, color: theme.color.ink, marginTop: 2 },
  button:     { marginTop: 16, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: theme.color.accent },
  buttonText: { fontSize: 14, fontWeight: '600', color: theme.color.accentContrast },
  withdraw:   { fontSize: 14, color: theme.color.accent, marginTop: 8 },
  route:      { fontSize: 14, color: theme.color.ink, marginTop: 6 },
});
