/**
 * **Platform: RN.** Mobile parity for src/web/wizards/recoveryFileWizard.js — the two recovery-file
 * doors in one modal, `mode: 'export' | 'import'`. Picking and saving the file are handed in
 * by the screen (`onPickFile`, `onSaveFile`) so this module stays free of expo modules.
 * Shares src/core/wizards/recoveryFileState.js with web.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Modal, ScrollView, StyleSheet, Pressable, Text } from 'react-native';
import {
  initialExportState, initialImportState, submitExport, submitImport, canImport, importErrorKey, exportErrorKey,
  loadExportChoices, toggleRosterChoice,
} from '../../core/wizards/recoveryFileState.js';
import {
  Body, Actions, ErrorBanner, Submitting, Checkbox, WizardTheme, themeColors,
} from './_kit.js';

export default function RecoveryFileWizardModal({ visible, theme = null, mode = 'export', callSkill, onClose, onDispatched, onPickFile, onSaveFile, t }) {
  const styles = useMemo(() => sheetStyles(themeColors(theme)), [theme]);
  const [state, setState] = useState(() => (mode === 'import' ? initialImportState() : initialExportState()));

  // The per-circle choice (the member list, default on) is listed before the file is made — web parity.
  useEffect(() => {
    if (mode !== 'export' || !visible) return;
    let live = true;
    loadExportChoices({ state: { ...state }, callSkill }).then((after) => { if (live) setState((s) => ({ ...s, choices: after.choices })); });
    return () => { live = false; };
  }, [mode, visible]);   // eslint-disable-line react-hooks/exhaustive-deps

  const doExport = useCallback(async () => {
    const next = { ...state, submitting: true, submitError: null }; setState(next);
    const after = await submitExport({ state: next, callSkill, t }); setState({ ...after });
    if (after.file && typeof onDispatched === 'function') { try { onDispatched({ ok: true }); } catch {} }
  }, [state, callSkill, onDispatched, t]);

  const doSave = useCallback(async () => {
    // the screen saves (where the person chooses) and answers the line to show: where it went, or why not
    try { const line = await onSaveFile?.(state.file, state.filename); setState((s) => ({ ...s, saveLine: typeof line === 'string' && line ? line : null })); }
    catch (err) { setState((s) => ({ ...s, submitError: err?.message ?? String(err) })); }
  }, [state, onSaveFile]);

  const doPick = useCallback(async () => {
    try {
      const picked = await onPickFile?.();
      if (picked && typeof picked.text === 'string') setState((s) => ({ ...s, fileText: picked.text, filename: picked.name ?? null, submitError: null }));
    } catch (err) { setState((s) => ({ ...s, submitError: err?.message ?? String(err) })); }
  }, [onPickFile]);

  const doImport = useCallback(async () => {
    const next = { ...state, submitting: true, submitError: null }; setState(next);
    const after = await submitImport({ state: next, callSkill }); setState({ ...after });
    if (after.result && typeof onDispatched === 'function') { try { onDispatched({ ok: true, ...after.result }); } catch {} }
  }, [state, callSkill, onDispatched]);

  const buttons = (() => {
    if (mode === 'export') {
      return state.file
        ? [{ label: t('circle.wizard.recovery.download'), onPress: doSave, kind: 'primary' }, { label: t('common.done'), onPress: onClose, kind: 'secondary' }]
        : [{ label: t('common.cancel'), onPress: onClose, kind: 'secondary', disabled: state.submitting },
           { label: t('circle.wizard.recovery.make'), onPress: doExport, kind: 'primary', disabled: state.submitting }];
    }
    if (state.result) return [{ label: t('common.done'), onPress: onClose, kind: 'primary' }];
    return [
      { label: t('common.cancel'), onPress: onClose, kind: 'secondary', disabled: state.submitting },
      { label: t('circle.wizard.recovery.pick'), onPress: doPick, kind: 'secondary', disabled: state.submitting },
      { label: t('circle.wizard.recovery.load'), onPress: doImport, kind: 'primary', disabled: !canImport(state) },
    ];
  })();

  return (
    <WizardTheme theme={theme}>
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { backgroundColor: themeColors(theme).card }]} onPress={(e) => e.stopPropagation()} testID={`recovery-file-wizard-${mode}`}>
          <ScrollView style={styles.scroll}>
            {mode === 'export' && (
              <Body title={t('circle.wizard.recovery.export_title')} intro={t('circle.wizard.recovery.export_intro')}>
                {!state.file && Array.isArray(state.choices) && state.choices.length > 0 && (
                  <>
                    {state.choices.map((c) => (
                      <Checkbox
                        key={c.id}
                        label={t('circle.wizard.recovery.roster_choice', { name: c.name ?? c.id })}
                        checked={c.roster}
                        onToggle={() => setState((s) => ({ ...toggleRosterChoice({ ...s, choices: s.choices.map((x) => ({ ...x })) }, c.id) }))}
                        testID={`recovery-roster-${c.id}`}
                      />
                    ))}
                    <Text style={styles.note}>{t('circle.wizard.recovery.roster_note')}</Text>
                  </>
                )}
                {state.file && <Text style={styles.note}>{t('circle.wizard.recovery.export_ready')} {state.circles} · {state.filename}</Text>}
                {state.file && state.saveLine ? <Text style={styles.note} testID="recovery-save-line">{state.saveLine}</Text> : null}
                {state.file && (state.choices ?? []).filter((c) => c.roster && state.rosters && !state.rosters[c.id]).map((c) => (
                  <Text key={c.id} style={styles.note}>{c.name ?? c.id}: {t('circle.wizard.recovery.roster_none')}</Text>
                ))}
                <ErrorBanner message={state.submitError ? t(exportErrorKey(state.submitError)) : null} />
                <Submitting visible={state.submitting} label={t('circle.wizard.recovery.sealing')} />
              </Body>
            )}
            {mode === 'import' && !state.result && (
              <Body title={t('circle.wizard.recovery.import_title')} intro={t('circle.wizard.recovery.import_intro')}>
                {state.filename && <Text style={styles.note}>{state.filename}</Text>}
                <ErrorBanner message={state.submitError ? t(importErrorKey(state.submitError)) : null} />
                <Submitting visible={state.submitting} label={t('circle.wizard.recovery.loading')} />
              </Body>
            )}
            {mode === 'import' && state.result && (
              <Body title={t('circle.wizard.recovery.import_done_title')} intro={`${t('circle.wizard.recovery.import_done')} ${state.result.circles.length}`}>
                {state.result.circles.map((c) => <Text key={c} style={styles.note}>{c}</Text>)}
              </Body>
            )}
          </ScrollView>
          <Actions buttons={buttons} />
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
  sheet: { backgroundColor: c.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '88%', minHeight: '45%' },
  scroll: { flexGrow: 1 },
  note: { fontSize: 13, color: c.inkSoft, marginTop: 6 },
});
}
