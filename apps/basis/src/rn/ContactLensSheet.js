/**
 * **Platform: RN**. What a contact sees of you (L125) — mobile parity for `web/v2/contactLensPanel.js`: the ADD SHEET
 * before a scanned card is added, and the thread header's control to change it later. The logic is
 * `src/v2/contactLens.js`; this paints a model and hands back the choice.
 *
 * `useContactLensSheet` turns "ask the person" into a promise a flow can await, and renders the one sheet that
 * answers it — so a screen adds `{lens.sheet}` to its tree and calls `lens.addWithSheet(payload)` or
 * `lens.openLens(contactId, name)`. Closing the sheet any way but the primary button is a cancel.
 */
import { contactRowNamed } from '../v2/contactId.js';
import React, { useState, useCallback, useRef } from 'react';   // useRef: the ask counter
import { Modal, View, ScrollView, Pressable, Text, StyleSheet, Alert } from 'react-native';
import { RadioGroup, Actions, WizardTheme } from './wizards/_kit.js';
import { wizardPalette } from './wizards/_palette.js';
import {
  contactAddSheetModel, addContactAs, contactLensModel, changeContactLens, cardPointLine, takeUpCardPointOnSheet,
} from '../v2/contactLens.js';
import { DEFAULT_PERSONA } from '../v2/contactPersona.js';
import { personaLabel } from '../core/wizards/joinGroupState.js';   // the one persona label (wizards + this sheet)

/** The sheet itself: persona + level, prefilled, the honest hint, cancel / confirm. */
export function ContactLensSheet({ visible, mode = 'change', model, t, theme, onSubmit, onCancel }) {
  const p = wizardPalette(theme);
  const styles = sheetStyles(p);
  // Each ask mounts a fresh sheet (the hook keys it), so these start from that ask's prefills.
  const [persona, setPersona] = useState(model?.persona ?? DEFAULT_PERSONA);
  const [level, setLevel] = useState(model?.revealPreset ?? 'profile');
  // the card's point as it is now: her own tap on a left-out local point changes it (`takeUpCardPointOnSheet`)
  const [point, setPoint] = useState(model?.point ?? null);
  const [pointError, setPointError] = useState(null);
  const [taking, setTaking] = useState(false);
  if (!model) return null;
  const takePoint = async () => {
    setTaking(true);
    const r = await takeUpCardPointOnSheet({ ...model, point });
    setPoint(r.point); setPointError(r.errorKey); setTaking(false);
  };
  const personas = model.personas?.length ? model.personas : [{ id: DEFAULT_PERSONA, name: DEFAULT_PERSONA }];
  const pointLine = cardPointLine(point, model.name);   // where the first message will go, named before the add
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel}>
      <WizardTheme theme={theme}>
        <Pressable style={styles.backdrop} onPress={onCancel}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()} testID={mode === 'add' ? 'contact-add-sheet' : 'contact-lens'}>
            <ScrollView>
              <Text style={styles.title}>
                {mode === 'add' ? t('circle.contacts.add_sheet.title', { name: model.name }) : t('circle.contacts.lens.title', { name: model.name })}
              </Text>
              {mode === 'add' ? <Text style={styles.intro}>{t('circle.contacts.add_sheet.intro', { name: model.name })}</Text> : null}
              {mode === 'add' && pointLine ? <Text style={styles.intro} testID={`contact-add-point-${point.state}`}>{t(pointLine.key, pointLine.params)}</Text> : null}
              {mode === 'add' && point?.state === 'local' && model.takeUpPoint ? (
                <Pressable onPress={takePoint} disabled={taking} accessibilityRole="button" testID="contact-add-take-point">
                  <Text style={styles.takePoint}>{t('circle.contacts.add_sheet.point_take_up')}</Text>
                </Pressable>
              ) : null}
              {mode === 'add' && pointError ? <Text style={styles.hint}>{t(pointError)}</Text> : null}
              <RadioGroup
                label={t('circle.contacts.lens.persona')}
                value={persona}
                onChange={setPersona}
                options={personas.map((x) => ({
                  id: x.id,
                  label: personaLabel(x, t),
                }))}
              />
              <RadioGroup
                label={t('circle.contacts.lens.level')}
                value={level}
                onChange={setLevel}
                options={(model.presets ?? []).map((x) => ({ id: x, label: t(`circle.reveal.preset.${x}`) }))}
              />
              <Text style={styles.hint}>{t('circle.contacts.lens.hint')}</Text>
            </ScrollView>
            <Actions buttons={[
              { label: t('circle.contacts.lens.cancel'), onPress: onCancel, kind: 'secondary' },
              { label: t(mode === 'add' ? 'circle.contacts.add_sheet.add' : 'circle.contacts.lens.save'),
                onPress: () => onSubmit({ persona, revealPreset: level }), kind: 'primary', testID: 'contact-sheet-submit' },
            ]} />
          </Pressable>
        </Pressable>
      </WizardTheme>
    </Modal>
  );
}

/**
 * @param {object} a
 * @param {(app: string, op: string, args: object) => Promise<any>} a.callSkill
 * @param {(contactWebid: string) => Promise<string|null>} [a.pairCircleIdOf]   the pair roster's own `pairCircleIdFor` (a lookup)
 * @param {(circleId: string, personaId: string) => Promise<any>} [a.shareRelease]   the bundle's `shareCircleRelease`
 * @param {(contact: object) => Promise<{adopted: string|null, say: string|null}>} [a.adoptPoint]   the host's adoption of a card's point
 * @param {(points: string[]) => Promise<{point: object|null, answers: boolean|null}>} [a.checkPoint]   the host's try of the card's point after the add (`agent.cardPointAnswers`)
 * @param {Function} a.t
 * @param {object} [a.theme]
 */
export function useContactLensSheet({ callSkill, pairCircleIdOf = null, shareRelease = null, adoptPoint = null, cardPointOf = null, checkPoint = null, takeUpPoint = null, t, theme } = {}) {
  const [ask, setAsk] = useState(null);   // { id, mode, model, resolve }
  const seq = useRef(0);
  const answer = useCallback((choice) => {
    setAsk((cur) => { cur?.resolve?.(choice); return null; });
  }, []);
  const askPerson = useCallback((mode, model) => new Promise((resolve) => {
    seq.current += 1;
    setAsk({ id: seq.current, mode, model, resolve });
  }), []);

  /** Add a card AFTER the sheet: the pinboard reply, or `null` when the person closed it (nothing added). */
  const addWithSheet = useCallback(async (payload) => {
    const model = await contactAddSheetModel({ payload, callSkill, cardPointOf, takeUpPoint });
    if (!model) return callSkill('pinboard', 'addContactFromQr', { payload, persona: DEFAULT_PERSONA });
    const choice = await askPerson('add', model);
    if (!choice) return null;
    const r = await addContactAs({ callSkill, payload, ...choice, pairCircleIdOf, adoptPoint, checkPoint });
    // a device with no relay of its own now uses the card's point: said once
    if (r?.adoptedSay) Alert.alert('', r.adoptedSay);
    // the card's point was tried at the add: one that did not answer is said, once
    r?.pointChecked?.then((line) => { if (line) Alert.alert('', t(line.key, line.params)); });
    return r;
  }, [callSkill, pairCircleIdOf, askPerson, adoptPoint, cardPointOf, checkPoint, takeUpPoint, t]);

  /** The thread header's control: the row's lens, changed in place; `{ saved, contactId, personaName }` (`contactId`: the contact from here on) or `null` (closed). */
  const openLens = useCallback(async (contactId, name) => {
    let row = null;
    try { row = contactRowNamed((await callSkill('pinboard', 'listContacts', {}))?.contacts, contactId); } catch { row = null; }
    const model = await contactLensModel({ callSkill, row: row ?? { webid: contactId }, pairCircleIdOf });
    const choice = await askPerson('change', { ...model, name: name || row?.displayName || row?.handle || contactId });
    if (!choice) return null;
    const r = await changeContactLens({ callSkill, contactId, ...choice, shareRelease, pairCircleIdOf });
    return { saved: !r?.error, contactId: r?.contactId ?? contactId, personaName: model.personas.find((x) => x.id === choice.persona)?.name ?? choice.persona };
  }, [callSkill, pairCircleIdOf, shareRelease, askPerson]);

  const sheet = (
    <ContactLensSheet
      key={ask?.id ?? 0}
      visible={!!ask}
      mode={ask?.mode ?? 'change'}
      model={ask?.model ?? null}
      t={t}
      theme={theme}
      onSubmit={(c) => answer(c)}
      onCancel={() => answer(null)}
    />
  );
  return { sheet, addWithSheet, openLens };
}

function sheetStyles(p) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: p.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '85%' },
    title: { fontSize: 17, fontWeight: '700', color: p.ink, marginBottom: 8 },
    intro: { fontSize: 14, lineHeight: 20, color: p.inkStrong, marginBottom: 10 },
    hint:  { fontSize: 12, lineHeight: 17, color: p.inkSoft, marginTop: 6, marginBottom: 6 },
    takePoint: { fontSize: 14, fontWeight: '600', color: p.ink, textDecorationLine: 'underline', marginBottom: 10 },
  });
}
