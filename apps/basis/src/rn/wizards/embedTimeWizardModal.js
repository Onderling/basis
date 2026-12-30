/**
 * **Platform: RN**.  EmbedTime wizard for basis-mobile
 * (2026-05-26).
 *
 * Single-step form for /embed-time.  Title + when (free text, parsed
 * by chrono-node in localBuiltins.createTimeEmbed — handles ISO +
 * natural-language like "tomorrow 3pm") + optional duration,
 * location, attendees.
 *
 * Why no native DateTimePicker?  Per the basis unifier
 * principle: chrono-node is already in deps; text-input + chrono
 * works the same way on web + mobile, no platform-specific deps.
 * If a future UX pass adds @react-native-community/datetimepicker,
 * it'll go at the substrate level so all apps benefit, not just
 * basis.
 *
 * Shares src/core/wizards/embedTimeState.js with web (web wizard
 * portion lands later — today web uses slash flags).
 */
import React, { useState, useCallback, useMemo } from 'react';
import { Modal, ScrollView, StyleSheet, Pressable } from 'react-native';

import {
  initialState, canSubmit, submitEmbedTime,
} from '../../core/wizards/embedTimeState.js';

import {
  Body, Field, Actions, ErrorBanner, Submitting, WizardTheme, themeColors,
} from './_kit.js';

export default function EmbedTimeWizardModal({
  visible, theme = null, args, callSkill, onClose, onDispatched, t,
}) {
  const styles = useMemo(() => sheetStyles(themeColors(theme)), [theme]);
  const [state, setState] = useState(() => initialState(args ?? {}));

  const onCreate = useCallback(async () => {
    let next = { ...state, submitting: true, submitError: null };
    setState(next);
    const { result, state: after } = await submitEmbedTime({ state: next, callSkill });
    setState({ ...after });
    if (result && typeof onDispatched === 'function') {
      try {
        onDispatched({
          ok: true,
          message: result.message ?? `✓ Time embed created: ${after.title}`,
          ...result,
        });
      } catch { /* defensive */ }
    }
    if (result) onClose?.();
  }, [state, callSkill, onDispatched, onClose]);

  return (
    <WizardTheme theme={theme}>
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: themeColors(theme).card }]}
          onPress={(e) => e.stopPropagation()}
          testID="embed-time-wizard"
        >
          <ScrollView style={styles.scroll}>
            <Body
              title={t('circle.wizard.embed_time.title')}
              intro={t('circle.wizard.embed_time.intro')}
            >
              <Field
                label={t('circle.wizard.embed_time.title_label')}
                value={state.title}
                onChangeText={(v) => setState((s) => ({ ...s, title: v }))}
                placeholder={t('circle.wizard.embed_time.title_placeholder')}
              />
              <Field
                label={t('circle.wizard.embed_time.when_label')}
                value={state.when}
                onChangeText={(v) => setState((s) => ({ ...s, when: v }))}
                placeholder={t('circle.wizard.embed_time.when_placeholder')}
              />
              <Field
                label={t('circle.wizard.embed.duration')}
                value={state.duration}
                onChangeText={(v) => setState((s) => ({ ...s, duration: v }))}
                placeholder="1h"
              />
              <Field
                label={t('circle.wizard.embed.location')}
                value={state.location}
                onChangeText={(v) => setState((s) => ({ ...s, location: v }))}
                placeholder={t('circle.wizard.embed_time.location_placeholder')}
              />
              <Field
                label={t('circle.wizard.embed.share_with')}
                value={state.share}
                onChangeText={(v) => setState((s) => ({ ...s, share: v }))}
                placeholder={t('circle.wizard.embed_time.share_placeholder')}
                monospace
              />
              <ErrorBanner message={state.submitError} />
              <Submitting visible={state.submitting} label={t('circle.wizard.embed.creating')} />
            </Body>
          </ScrollView>
          <Actions
            buttons={[
              { label: t('common.cancel'), onPress: onClose, kind: 'secondary',
                disabled: state.submitting },
              { label: t('circle.wizard.embed_time.create_button'),           onPress: onCreate, kind: 'primary',
                disabled: !canSubmit(state) },
            ]}
          />
        </Pressable>
      </Pressable>
    </Modal>
    </WizardTheme>
  );
}

/** The sheet's styles, from the theme's colours in force (`themeColors`): no colour of its own. */
function sheetStyles(c) {
  return StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: c.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.card, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    maxHeight: '88%', minHeight: '60%',
  },
  scroll: { flexGrow: 1 },
});
}
