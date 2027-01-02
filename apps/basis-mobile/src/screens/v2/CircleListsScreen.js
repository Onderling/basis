/**
 * basis-mobile v2 — circle Lists (RN mirror of web's openListsPanel, container UI).
 *
 * The composable model on mobile: a circle's CONTAINERS (lists + heterogeneous boards) + their children,
 * rendered nested via the SAME shared data layer (`makeCircleLists` → `projectContainer`) the web uses —
 * web≡mobile by construction (shared logic, per-platform renderer). "+ add" creates a CONTAINED child; on an
 * AMBIGUOUS container (a board: item OR sub-list, no default) it first shows the type PICKER. Row-actions
 * complete/remove. PERSISTENT via an AsyncStorage-backed DataSource (in-memory fallback).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { t } from '../../core/localisation.js';
import { useTheme } from './themeContext.js';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { followCircleChanges } from '../../../../basis/src/v2/followCircleChanges.js';
import { submitListAdd, createListsViewer } from '../../../../basis/src/v2/listsOps.js';
import { actStateLine } from '../../../../basis/src/v2/actState.js';
import { listNodeItem } from '../../../../basis/src/v2/itemDelivery.js';
import { useItemDeliveryOf } from '../../core/itemDelivery.js';   // the line under an item written here that has not left
import ItemDeliveryLine from '../../rn/ItemDeliveryLine.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

const typeLabel = (type) => t(`circle.container.type.${type}`);

// `embedded`: painted inside the circle's Lists tab — no back row on its index (the tab bar is the way out)
export default function CircleListsScreen({ circleId, storeFor, callSkill, onBack, embedded = false, onRefusal = null, onCircleChanged = null, selfIn = null }) {
  // an entry added here that has not left this device says so (shared: followItemDelivery), asked by the entry's own id
  // (`listNodeItem`); a new function when a line moves, so the tab repaints
  const deliveryOf = useItemDeliveryOf(circleId ?? null);
  // a tap the circle refused (its capability set, asked at the waist: L1042) is told by the launcher, as a typed line's
  const told = (r) => { if (r?.refusal?.layer === 'availability') onRefusal?.(r.refusal); return r; };
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const svcRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [containers, setContainers] = useState([]);   // lists + boards
  const [openList, setOpenList] = useState(null);      // the opened container, or null = index
  const [tree, setTree] = useState(null);
  const [newName, setNewName] = useState('');
  const [pendingAdd, setPendingAdd] = useState(null);  // container node id awaiting an inline add
  const [pendingHint, setPendingHint] = useState(null);// the chosen child type for the pending add (from the picker)
  const [pendingPick, setPendingPick] = useState(null);// { node, kinds } — a container awaiting a TYPE choice
  const [addText, setAddText] = useState('');
  const [addLine, setAddLine] = useState(null);   // why the last add did not go (the shared act line), under the kept text

  useEffect(() => {
    let alive = true;
    (async () => {
      // THE CIRCLE'S OWN STORE — the same one the waist ops write to and the rail carries. This screen
      // used to build a service over a DataSource of its own (`basis.circle-lists-cache`), so a list made in
      // the conversation was invisible here and one made here reached nobody: two stores for one circle,
      // which the architecture names as a defect outright.
      if (!alive) return;
      svcRef.current = makeCircleLists({ storeFor });
      setReady(true);
    })();
    return () => { alive = false; };
  }, []);

  // the screen READS through the shared look (`lookContainers` / `lookTree` over `circleStorePeek`), as web's lists panel
  // does: before the circle's store is built they show nothing, and the agent says the circle changed when it opens one,
  // which the follow below hears. Its writes go through the waist (`callSkill`), which opens the circle.
  const reloadContainers = useCallback(async () => {
    if (svcRef.current) { try { setContainers(await svcRef.current.lookContainers(circleId)); } catch { setContainers([]); } }
  }, [circleId]);
  // who is looking (shared `createListsViewer`, the web's too): a row's "+ add" under a task follows the subtask op's own
  // rule for them; kept per circle once known (the screen stays mounted when the person moves to another circle)
  const askRef = useRef({ callSkill, selfIn });   // the host's latest props, read at each ask (not the first render's)
  askRef.current = { callSkill, selfIn };
  const viewersRef = useRef(null);
  if (!viewersRef.current) {
    viewersRef.current = createListsViewer({
      callSkill: (...a) => askRef.current.callSkill?.(...a),
      selfIn: (cid) => (typeof askRef.current.selfIn === 'function' ? askRef.current.selfIn(cid) : null),
    });
  }
  const viewerNow = useCallback(() => viewersRef.current.now(circleId), [circleId]);
  const reloadTree = useCallback(async (listId) => {
    if (svcRef.current) { try { setTree(await svcRef.current.lookTree(circleId, listId, { viewer: await viewerNow() })); } catch { setTree(null); } }
  }, [circleId, viewerNow]);

  useEffect(() => { if (ready) reloadContainers(); }, [ready, reloadContainers]);
  // A list or entry a member made LANDS here without leaving the tab (the agent's change feed; web follows the same one
  // through the same follower). Not while the person is typing: a re-read never takes a half-typed name away.
  const typingRef = useRef(false);
  typingRef.current = !!(newName || addText);
  const openListRef = useRef(null);
  openListRef.current = openList;
  // the host hands a fresh arrow each render: kept in a ref so the follow is made once per circle, not per render
  // (the effect's return is the stop, so a follower never outlives the screen or its circle)
  const feedRef = useRef(onCircleChanged);
  feedRef.current = onCircleChanged;
  const hasFeed = typeof onCircleChanged === 'function';
  useEffect(() => {
    if (!ready || !hasFeed) return undefined;
    return followCircleChanges({
      onCircleChanged: (fn) => feedRef.current?.(fn) ?? (() => {}), circleId,
      onChange: () => {
        if (typingRef.current) return;
        reloadContainers();
        if (openListRef.current?.id) reloadTree(openListRef.current.id);
      },
    });
  }, [ready, hasFeed, circleId, reloadContainers, reloadTree]);

  const createContainer = useCallback(async (kind) => {
    const v = newName.trim();
    if (!v || !svcRef.current) return;
    // THROUGH THE WAIST — the same op the "+" and a typed command dispatch (web parity). Reads stay on
    // the service: they are this screen's own projection. Writes are the contract's.
    if (kind === 'board') await svcRef.current.createBoard(circleId, v);
    else told(await callSkill?.('lists', 'createList', { circleId, text: v }, { door: 'tap' }));
    setNewName('');
    reloadContainers();
  }, [newName, circleId, reloadContainers]);

  const openOne = useCallback(async (c) => {
    setOpenList(c); setPendingAdd(null); setPendingPick(null); await reloadTree(c.id);
  }, [reloadTree]);
  const backToIndex = useCallback(() => {
    setOpenList(null); setPendingAdd(null); setPendingPick(null); setTree(null); reloadContainers();
  }, [reloadContainers]);

  // "+ add": an AMBIGUOUS container picks the type first; a defaulted one goes straight to the input.
  const onAdd = useCallback((node) => {
    if (!svcRef.current) return;
    const { ambiguous, kinds } = svcRef.current.addKinds(node.type);
    if (ambiguous) { setPendingPick({ node, kinds }); setPendingAdd(null); }
    else { setPendingAdd(node.id); setPendingHint(null); setPendingPick(null); }
    setAddText(''); setAddLine(null);
  }, []);

  const submitAdd = useCallback(async () => {
    if (!svcRef.current || !openList) return;
    // the add through the one op; the typed text goes only when it answered ok (submitListAdd, the web's too)
    const { result, keepText } = await submitListAdd({ callSkill, circleId, target: pendingAdd, text: addText, hint: pendingHint });
    if (result) told(result);
    setAddText(keepText);
    // a refusal says so in the one act line (an availability refusal is said by `told` already)
    setAddLine(result && result.ok === false && result.refusal?.layer !== 'availability' ? (actStateLine({ state: 'failed', result }, { t })?.text ?? null) : null);
    if (!keepText) { setPendingAdd(null); setPendingHint(null); }
    reloadTree(openList.id);
  }, [addText, pendingAdd, pendingHint, circleId, openList, reloadTree, callSkill]);

  const onRowAction = useCallback(async (op, node) => {
    if (!svcRef.current || !openList) return;
    // a person's tap names its door, so the circle is asked at the waist (L1042); remove goes through the op (web parity)
    if (op === 'markComplete') told(await callSkill?.('lists', 'markListItemDone', { circleId, item: node.id }, { door: 'tap' }));
    else if (op === 'removeItem') told(await callSkill?.('lists', 'removeFromList', { circleId, item: node.id }, { door: 'tap' }));
    reloadTree(openList.id);
  }, [circleId, openList, reloadTree]);

  function renderNode(node, depth) {
    return (
      <View key={node.id}>
        <View style={[styles.node, { marginLeft: depth * 16 }]} testID={`list-node-${node.id}`}>
          <Text style={styles.nodeLabel}>{node.label}</Text>
          {(node.rowActions || []).map((op) => (
            <Chip key={op} label={t(`circle.container.action.${op}`)} onPress={() => onRowAction(op, node)} />
          ))}
          {node.canAdd ? <Chip accent label={t('circle.container.add')} onPress={() => onAdd(node)} /> : null}
        </View>
        <ItemDeliveryLine presentation={deliveryOf(listNodeItem(node, circleId))} itemId={node.id ?? ''} />
        {(node.children || []).map((c) => renderNode(c, depth + 1))}
      </View>
    );
  }

  return (
    <View style={styles.wrap} testID="circle-lists">
      {(!embedded || openList) ? (
        <View style={styles.header}>
          <Pressable onPress={openList ? backToIndex : onBack} testID="lists-back"><Text style={styles.back}>‹ {t('circle.lists.title')}</Text></Pressable>
        </View>
      ) : null}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {!openList ? (
          <>
            {containers.length === 0 ? <Text style={styles.empty}>{t('circle.lists.empty')}</Text> : null}
            {containers.map((c) => (
              <Pressable key={c.id} style={styles.listRow} onPress={() => openOne(c)} testID={`list-row-${c.id}`}>
                <Text style={styles.badge}>{typeLabel(c.type)}</Text>
                <Text style={styles.listRowText}>{c.text}</Text>
              </Pressable>
            ))}
            <View style={styles.newRow}>
              <ThemedTextInput
                style={styles.newInput} value={newName} onChangeText={setNewName}
                placeholder={t('circle.lists.new')} placeholderTextColor={theme.color.inkSoft}
                onSubmitEditing={() => createContainer('list')} testID="lists-new-input"
              />
              <Pressable style={styles.create} onPress={() => createContainer('list')} testID="lists-create-list"><Text style={styles.createText}>{typeLabel('list')}</Text></Pressable>
              <Pressable style={[styles.create, styles.createAlt]} onPress={() => createContainer('board')} testID="lists-create-board"><Text style={styles.createTextAlt}>{typeLabel('board')}</Text></Pressable>
            </View>
          </>
        ) : (
          <>
            {tree ? renderNode(tree, 0) : null}
            {pendingPick ? (
              <View style={styles.pick} testID="lists-pick">
                <Text style={styles.pickLabel}>{t('circle.lists.pick_type')}</Text>
                {pendingPick.kinds.map((k) => (
                  <Chip
                    key={k.type} accent label={typeLabel(k.type)} testID={`lists-pick-${k.type}`}
                    onPress={() => { setPendingAdd(pendingPick.node.id); setPendingHint(k.type); setPendingPick(null); setAddText(''); }}
                  />
                ))}
              </View>
            ) : null}
            {pendingAdd ? (
              <View style={styles.newRow}>
                <ThemedTextInput
                  style={styles.newInput} value={addText} onChangeText={setAddText} autoFocus
                  placeholder={pendingHint ? typeLabel(pendingHint) : t('circle.lists.add_prompt')} placeholderTextColor={theme.color.inkSoft}
                  onSubmitEditing={submitAdd} testID="lists-add-input"
                />
                <Pressable style={styles.create} onPress={submitAdd} testID="lists-add-submit"><Text style={styles.createText}>{t('circle.lists.create')}</Text></Pressable>
              </View>
            ) : null}
            {pendingAdd && addLine ? <Text style={styles.empty} accessibilityLiveRegion="polite" testID="lists-add-line">{addLine}</Text> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Chip({ label, onPress, accent, testID }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <Pressable style={[styles.chip, accent && styles.chipAccent]} onPress={onPress} testID={testID}>
      <Text style={[styles.chipText, accent && styles.chipTextAccent]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = (theme) => StyleSheet.create({
  wrap: { flex: 1, backgroundColor: theme.color.paper },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  back: { fontSize: 16, color: theme.color.accent, fontWeight: '600' },
  body: { paddingHorizontal: 16, paddingBottom: 32, gap: 8 },
  empty: { fontSize: 14, color: theme.color.inkSoft, fontStyle: 'italic', paddingVertical: 12 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, backgroundColor: theme.color.white },
  badge: { fontSize: 10, letterSpacing: 0.4, color: theme.color.accent, borderWidth: 1, borderColor: theme.color.line, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1, textTransform: 'uppercase', overflow: 'hidden' },
  listRowText: { fontSize: 15, color: theme.color.ink },
  node: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingVertical: 6 },
  nodeLabel: { flex: 1, fontSize: 15, color: theme.color.ink, minWidth: 120 },
  newRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  newInput: { flex: 1, fontSize: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white },
  create: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.accent, justifyContent: 'center' },
  createText: { fontSize: 14, fontWeight: '600', color: theme.color.white },
  createAlt: { backgroundColor: theme.color.white, borderWidth: 1, borderColor: theme.color.accent },
  createTextAlt: { fontSize: 14, fontWeight: '600', color: theme.color.accent },
  pick: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 },
  pickLabel: { fontSize: 13, color: theme.color.inkSoft },
  chip: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.color.line },
  chipAccent: { borderColor: theme.color.accent },
  chipText: { fontSize: 12, fontWeight: '600', color: theme.color.inkSoft },
  chipTextAccent: { color: theme.color.accent },
});
