/**
 * Today's "Customise this page" window on the phone, painted from the shared model (`customiseModel` in
 * basis/src/v2/vandaag.js) in the kit's window (PartWindow: title left, ✕ right, closes by ✕, a touch outside, back and
 * a swipe down). Every control reports an act (`onAct(act, args)`); the host turns it into the screen op it is
 * (`customiseOp`) and repaints. Nothing here changes the book itself. Web twin: web/v2/vandaagCustomise.js.
 *
 * As drawn: the pages first, as tabs, "+ New page" last; the page's name with Rename, and on a page of one's own its
 * circles; then one line per block (its name, two small arrows, a mark that opens its choices under it, one block open
 * at a time); then what may be added. The foot holds Undo and Remove page. A list of circles opens in the window's
 * place, with a way back. What is open is this window's own paint state.
 */
import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useTheme } from './themeContext.js';
import Btn from './Btn.js';
import PartWindow from './PartWindow.js';
import { SectionLabel, OpenRow, ShortChoice } from './Parts.js';
import { t } from '../../core/localisation.js';
import { sectionsOf } from '../../../../basis/src/v2/screenSections.js';
import { circlesWords } from '../../../../basis/src/v2/vandaag.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

export default function VandaagCustomiseModal({ visible, model, onAct, onClose }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [open, setOpen] = useState(null);          // the block whose choices show
  const [list, setList] = useState(null);          // null | { kind: 'page' } | { kind: 'block', blockId, control }
  const [renaming, setRenaming] = useState(false);
  // the page's block count when Add was pressed: the block after it is the one just added, and it opens
  const [openAfter, setOpenAfter] = useState(null);
  const [name, setName] = useState(model?.pageName ?? '');
  useEffect(() => { setName(model?.pageName ?? ''); }, [model?.pageId, model?.pageName]);
  // another page: nothing of the last one stays open
  useEffect(() => { setOpen(null); setList(null); setRenaming(false); setOpenAfter(null); }, [model?.pageId]);
  // a closed window opens fresh
  useEffect(() => { if (!visible) { setOpen(null); setList(null); setRenaming(false); setOpenAfter(null); } }, [visible]);
  if (!visible || !model) return null;
  const pageName = (p) => p.name || t('circle.screens.untitled');
  const optionLabel = (o) => o.label ?? t(o.labelKey, o.params);
  const openId = openAfter != null && model.blocks.length > openAfter ? model.blocks[model.blocks.length - 1].blockId : open;

  // a list of circles in the window's place; a list whose block or page has gone is not shown
  const block = list?.kind === 'block' ? model.blocks.find((b) => b.blockId === list.blockId) : null;
  const control = block?.controls.find((c) => c.kind === list.control) ?? null;
  const src = list?.kind === 'page' ? model.pageCircles : control;
  const report = (value) => (list?.kind === 'page'
    ? onAct?.('page-circles', { pageId: model.pageId, value })
    : onAct?.('config', { pageId: model.pageId, blockId: block.blockId, index: block.index, kind: control.kind, value }));

  const listBody = () => {
    const ticks = list.kind === 'page' || control.form === 'circles';
    const picked = src.value ?? [];
    return (
      <View testID="customise-list">
        <Btn variant="ghost" label={`‹ ${t('circle.vandaag.pick_back')}`} onPress={() => setList(null)} testID="customise-list-back" />
        <SectionLabel>{t(list.kind === 'page' ? 'circle.vandaag.page_circles' : control.titleKey)}</SectionLabel>
        {ticks ? (<>
          {/* ticks: none ticked = all; "All circles" clears them (sets: op:screen-set-block-config or op:screen-set-circles) */}
          <TickRow styles={styles} label={t('circle.vandaag.circles_all')} on={picked.length === 0} role="checkbox"
            onPress={() => report([])} testID="customise-list-all" />
          {src.options.map((o) => {
            const on = picked.includes(o.value);
            return (
              <TickRow key={o.value} styles={styles} label={o.label} on={on} role="checkbox"
                onPress={() => report(on ? picked.filter((v) => v !== o.value) : [...picked, o.value])} testID={`customise-list-${o.value}`} />
            );
          })}
        </>) : src.options.map((o) => (
          // one circle: a tap picks it and goes back
          <TickRow key={String(o.value)} styles={styles} label={optionLabel(o)} on={o.value === src.value} role="radio"
            onPress={() => { report(o.value); setList(null); }} testID={`customise-list-${o.value}`} />
        ))}
      </View>
    );
  };

  const PAINT = {
    'customise-page': () => (<>
      {/* the pages as tabs, the same as on Today; "+ New page" last */}
      <View style={styles.tabs} accessibilityRole="tablist">
        {model.pages.map((p) => (
          <Btn key={p.id} variant={p.active ? 'primary' : 'quiet'} label={pageName(p)} testID={`customise-tab-${p.id}`}
            onPress={() => { if (!p.active) onAct?.('switch-page', { pageId: p.id }); }} />
        ))}
        <Btn variant="ghost" label={t('circle.vandaag.new_page_tab')} testID="customise-new-page"
          onPress={() => onAct?.('add-page', { name: t('circle.vandaag.new_page_name') })} />
      </View>
      {/* the page's name, with Rename: the line becomes a field and Save */}
      <View style={styles.line}>
        {renaming ? (<>
          <ThemedTextInput style={[styles.input, styles.grow]} value={name} onChangeText={setName} accessibilityLabel={t('circle.vandaag.page_name')}
            onSubmitEditing={() => { setRenaming(false); onAct?.('rename-page', { pageId: model.pageId, name }); }} testID="customise-page-name" />
          <Btn variant="quiet" label={t('circle.vandaag.page_name_save')} testID="customise-rename-save"
            onPress={() => { setRenaming(false); onAct?.('rename-page', { pageId: model.pageId, name }); }} />
        </>) : (<>
          <View style={styles.grow}>
            <Text style={styles.label}>{t('circle.vandaag.page_name')}</Text>
            <Text style={styles.sub}>{pageName({ name: model.pageName })}</Text>
          </View>
          <Btn variant="ghost" label={t('circle.vandaag.rename_page')} onPress={() => setRenaming(true)} testID="customise-rename" />
        </>)}
      </View>
      {model.pageCircles ? (
        <OpenRow label={t('circle.vandaag.page_circles')} sub={circlesWords(model.pageCircles.value, model.pageCircles.options, t)}
          onOpen={() => setList({ kind: 'page' })} testID="customise-page-circles" />
      ) : null}
    </>),
    'customise-blocks': () => (<>
      <SectionLabel>{t('circle.vandaag.blocks_title')}</SectionLabel>
      {model.blocks.map((b) => {
        const isOpen = openId === b.blockId;
        const base = { pageId: model.pageId, blockId: b.blockId, index: b.index };
        const label = t(b.labelKey);
        return (
          <View key={b.blockId} testID={`customise-block-${b.blockId}`}>
            {/* the block's TYPE, findable by a walk (block ids are random) */}
            <View style={[styles.line, isOpen && styles.lineOpen]} testID={`customise-type-${b.type}`}>
              <Text style={[styles.label, styles.grow]}>{label}</Text>
              <Btn variant="ghost" label="↑" accessibilityLabel={t('circle.vandaag.up')} disabled={!b.canUp} onPress={() => onAct?.('up', base)} testID={`customise-up-${b.blockId}`} />
              <Btn variant="ghost" label="↓" accessibilityLabel={t('circle.vandaag.down')} disabled={!b.canDown} onPress={() => onAct?.('down', base)} testID={`customise-down-${b.blockId}`} />
              <Btn variant="ghost" label={isOpen ? '⌃' : '⌄'} accessibilityLabel={t('circle.vandaag.block_open', { name: label })}
                onPress={() => { setOpenAfter(null); setOpen(isOpen ? null : b.blockId); }} testID={`customise-open-${b.blockId}`} />
            </View>
            {isOpen ? (
              <View style={styles.choices} testID={`customise-choices-${b.blockId}`}>
                {b.controls.map((c) => {
                  const title = t(c.titleKey);
                  if (c.form === 'pick') {
                    return (
                      <View key={c.kind}>
                        <Text style={styles.controlTitle}>{title}</Text>
                        <ShortChoice options={c.options.map((o) => ({ value: o.value, label: optionLabel(o) }))} value={c.value} label={title}
                          onPick={(value) => onAct?.('config', { ...base, kind: c.kind, value })} testID={`customise-${c.kind}-${b.blockId}`} />
                      </View>
                    );
                  }
                  if (c.form === 'text') {
                    return (
                      <View key={c.kind}>
                        <Text style={styles.controlTitle}>{title}</Text>
                        <LabelsField control={c} styles={styles} onApply={(value) => onAct?.('config', { ...base, kind: c.kind, value })} testID={`customise-labels-${b.blockId}`} />
                      </View>
                    );
                  }
                  // 'circles' (ticks) or 'list' (one): a row that opens the list in the window's place
                  const chosen = c.options.find((o) => o.value === c.value);
                  const sub = c.form === 'circles' ? circlesWords(c.value, c.options, t)
                    : (chosen ? optionLabel(chosen) : t(c.pickKey ?? 'circle.vandaag.circle_pick'));
                  return <OpenRow key={c.kind} label={title} sub={sub} onOpen={() => setList({ kind: 'block', blockId: b.blockId, control: c.kind })} testID={`customise-${b.type}-${c.kind}`} />;
                })}
                <View style={styles.start}>
                  <Btn variant="ghost" danger label={t('circle.vandaag.remove_from_page')} testID={`customise-remove-${b.blockId}`}
                    onPress={() => { setOpenAfter(null); setOpen(null); onAct?.('remove', base); }} />
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </>),
    'customise-add': () => (<>
      <SectionLabel>{t('circle.vandaag.add_block_title')}</SectionLabel>
      {model.addable.map((a) => (
        <View key={a.type} style={styles.line}>
          <View style={styles.grow}>
            <Text style={styles.label}>{t(a.labelKey)}</Text>
            <Text style={styles.sub}>{t(a.descriptionKey)}</Text>
          </View>
          <Btn variant="ghost" label={t('circle.vandaag.add')} onPress={() => { setOpenAfter(model.blocks.length); onAct?.('add', { pageId: model.pageId, type: a.type }); }} testID={`customise-add-${a.type}`} />
        </View>
      ))}
    </>),
  };

  // the foot: Undo (every change counts at once, so no Save), and Remove page, off while it is the only page
  const actions = (<>
    <View style={styles.grow}>
      <View style={styles.start}><Btn variant="ghost" label={t('circle.vandaag.undo')} onPress={() => onAct?.('undo', {})} testID="customise-undo" /></View>
    </View>
    <Btn variant="danger" label={t('circle.vandaag.remove_page')} disabled={!model.canRemovePage} testID="customise-remove-page"
      onPress={() => { setOpen(null); setRenaming(false); onAct?.('remove-page', { pageId: model.pageId }); }} />
  </>);

  return (
    <PartWindow visible title={t('circle.vandaag.customise_title')} onClose={onClose} actions={actions} testID="customise-card">
      {list && src ? listBody() : sectionsOf('vandaagCustomise').map((d) => {
        // the window's DECLARED sections (`screenSections.js`), in order, each by its id (= testID)
        const el = PAINT[d.id]?.();
        return el ? <View key={d.id} testID={d.id}>{el}</View> : null;
      })}
    </PartWindow>
  );
}

/** A line in a list of circles: its name, and ✓ when it is ticked (web: a checkbox). */
function TickRow({ styles, label, on, role, onPress, testID }) {
  return (
    <Pressable style={styles.line} onPress={onPress} accessibilityRole={role} accessibilityState={{ checked: on }} testID={testID}>
      <Text style={[styles.label, styles.grow]}>{label}</Text>
      <Text style={styles.tick} importantForAccessibility="no" accessibilityElementsHidden>{on ? '✓' : ''}</Text>
    </Pressable>
  );
}

function LabelsField({ control, styles, onApply, testID }) {
  const [text, setText] = useState(control.value);
  useEffect(() => { setText(control.value); }, [control.value]);
  return (
    <ThemedTextInput style={[styles.input, { marginTop: 6 }]} value={text} onChangeText={setText}
      placeholder={t('circle.vandaag.labels_placeholder')} accessibilityLabel={t('circle.vandaag.labels_title')}
      autoCapitalize="none" onEndEditing={() => { if (text !== control.value) onApply(text); }} testID={testID} />
  );
}

const makeStyles = (theme) => StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  lineOpen: { borderBottomWidth: 0, paddingBottom: 4 },
  grow: { flex: 1, minWidth: 0 },
  start: { alignSelf: 'flex-start' },
  label: { fontSize: 15, color: theme.color.ink },
  sub: { fontSize: 13, color: theme.color.inkSoft, marginTop: 2 },
  choices: { paddingLeft: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  controlTitle: { fontSize: 12, color: theme.color.inkSoft, marginTop: 8 },
  tick: { fontSize: 16, color: theme.color.ink, minWidth: 20, textAlign: 'right' },
  input: { borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, padding: 8, color: theme.color.ink },
});
