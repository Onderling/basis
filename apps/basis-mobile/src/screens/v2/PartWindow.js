/**
 * PartWindow — the phone's one window, the twin of web's paintWindow (web/v2/uiParts.js): it rises from the bottom
 * (the phone's idiom; a dialog on web), the title left, ✕ right, the body, then the foot with the primary button last.
 * It closes by its ✕, a touch outside it, the back key and a swipe down on its head (the swipe decided by the shared
 * `swipeCloses`, src/v2/uiParts.js); each calls `onClose`. Paint only: what the window is for is the caller's.
 *
 * `actions`: the foot's buttons (Btn), the primary last. A screen that opens a Modal of its own is what lint-ui-parts
 * counts.
 */
import React, { useMemo, useRef } from 'react';
import { Modal, View, Text, Pressable, ScrollView, PanResponder } from 'react-native';
import { useTheme } from './themeContext.js';
import { useSheetCap, SHEET_SCROLL } from './sheetCap.js';
import { partStyles } from './partStyles.js';
import { CLOSE_MARK, swipeCloses } from '../../../../basis/src/v2/uiParts.js';
import { t } from '../../core/localisation.js';

export default function PartWindow({ visible, title = '', children = null, actions = null, onClose, closeLabel = null, testID = 'part-window' }) {
  const theme = useTheme();
  const s = useMemo(() => partStyles(theme).window, [theme]);
  const sheetCap = useSheetCap(0.85);   // the cap in window pixels: a percentage does not bound a sheet on Android
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // the swipe is on the head (the grip and the title), so a scroll in the body stays a scroll. The head claims the
  // touch the moment it lands and keeps it: the sheet around it is a Pressable, and once that holds the touch a move is
  // never offered to the head inside it. The ✕ lies deeper, so a tap on it still goes to the ✕.
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => { if (swipeCloses({ dy: g.dy, vy: g.vy })) closeRef.current?.(); },
  })).current;
  const close = () => closeRef.current?.();
  return (
    <Modal transparent visible={!!visible} animationType="slide" onRequestClose={close}>
      <Pressable style={s.backdrop} onPress={close} testID={`${testID}-backdrop`}>
        <Pressable style={[s.sheet, sheetCap]} onPress={() => {}} testID={testID} accessibilityViewIsModal>
          <View {...pan.panHandlers}>
            <View style={s.grip} />
            <View style={s.head}>
              <Text style={s.title} accessibilityRole="header">{title}</Text>
              <Pressable style={s.close} onPress={close} hitSlop={8} accessibilityRole="button"
                accessibilityLabel={closeLabel || t('circle.window.close')} testID={`${testID}-close`}>
                <Text style={s.closeText}>{CLOSE_MARK}</Text>
              </Pressable>
            </View>
          </View>
          <ScrollView style={SHEET_SCROLL} keyboardShouldPersistTaps="handled" testID={`${testID}-scroll`}>{children}</ScrollView>
          {actions ? <View style={s.foot}>{actions}</View> : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
