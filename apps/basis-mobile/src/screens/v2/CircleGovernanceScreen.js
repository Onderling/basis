/**
 * basis-mobile v2 — governance surface (RN, Wave C §5 L4).
 *
 * RN mirror of web's circleGovernancePanel over the SAME shared model
 * (buildGovernanceView via the shared bindCircleGovernance host; web ≡ mobile by
 * construction). Renders the circle's open decisions with the live tally + deadline and —
 * for this viewer — vote buttons (member-vote), the admin override (past deadline), or a
 * read-only status; settled proposals fall to a compact history; and, admin-only, the
 * "who decides" decision-class settings per governed action.
 *
 * Thin shell: all logic (fold, resolver, enact-gate, roster assembly) lives in shared src;
 * this file resolves my webid, takes the launcher's one binding, renders the model, and re-reads after each
 * action (persisted state, not the tap). RN screens are excluded from vitest — see
 * REMAINING-WORK.md for the on-device verification checklist.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../core/localisation.js';
import { sectionsOf } from '../../../../basis/src/v2/screenSections.js';
import { useTheme } from './themeContext.js';
import Btn from './Btn.js';
import { changeSettingsDoor } from '../../../../basis/src/v2/governanceDoors.js';
import { buildSubjectLabeler, subjectLabelerFor, deadlineLine, joinedSinceLine, voteFailedLine, enactOutcomeLine, reportTargetText } from '../../../../basis/src/v2/governanceView.js';
import { dateLocaleOf } from '../../../../basis/src/v2/whenWords.js';
import { followCircleChanges } from '../../../../basis/src/v2/followCircleChanges.js';
import { GOVERNANCE_ACTIONS, OFFERED_GOVERNANCE_CLASSES, GOVERNANCE_CLASS_KEYS as CLASS_KEY, decisionClassFor } from '../../../../basis/src/v2/circlePolicy.js';
const trOr = (key, fallback, params) => { const v = t(key, params); return v === key ? fallback : v; };

// `governance`: the launcher's ONE binding (governanceOneBindingPerShell) — this screen decides with the same options as
// every other screen on the phone (its own binding lacked the settings enactor, so approving a settings proposal here
// closed it rejected).
export default function CircleGovernanceScreen({ callSkill, governance, circleId, onBack, backLabel = '', selfIn = null, onCircleChanged = null }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const insets = useSafeAreaInsets();   // clear the status bar: the back link sat under it and could not be tapped
  const [model, setModel] = useState({ view: { open: [], closed: [] }, isAdmin: false, policy: null });
  // the line a failed vote leaves on the screen (voteFailedLine, web twin), until the next vote
  const [errorKey, setErrorKey] = useState(null);
  const [noticeKey, setNoticeKey] = useState(null);   // what an admin's Enact did (enactOutcomeLine, web twin)
  const ctxRef = useRef({ gov: null, myWebid: '' });

  const load = useCallback(async () => {
    let myWebid = '';
    try { const r = await callSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* */ }
    const gov = governance ?? null;
    if (!gov) return;
    ctxRef.current = { gov, myWebid };
    let ctx = { policy: {}, members: [] };
    try { ctx = await gov.getContext(circleId); } catch { /* */ }
    const me = (ctx.members || []).find((m) => m.ref === myWebid) || null;
    // Resolve subject refs to member NAMES from the real roster — the governance
    // context carries only {ref, role} (no names), so read handle/displayName from
    // listGroupMembers; unresolved falls back to the raw ref.
    let roster = [];
    try { roster = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { /* */ }
    const nameOf = buildSubjectLabeler(roster);
    // a person is named from this roster or 'a member who has left', never the key (subjectLabelerFor, shared; web twin)
    const labelForSubject = subjectLabelerFor(roster, t);
    let view = { open: [], closed: [] };
    try { view = await gov.view(circleId, { labelForSubject }); } catch { /* */ }
    const isAdmin = me?.role === 'admin';
    let reports = [];
    if (isAdmin) { try { reports = (await gov.reports.list(circleId)).open; } catch { /* */ } }
    setModel({ view, isAdmin, policy: ctx.policy, reports, nameOf });
  }, [callSkill, governance, circleId]);

  useEffect(() => { load(); }, [load]);
  // an OPEN screen follows its circle: a proposal or a vote from another device paints without leaving and coming back
  // (the agent says a governance statement in its log is a change to the circle; the effect's return is the stop)
  const feedRef = useRef(onCircleChanged);
  feedRef.current = onCircleChanged;
  const hasFeed = typeof onCircleChanged === 'function';
  useEffect(() => {
    if (!hasFeed) return undefined;
    return followCircleChanges({ onCircleChanged: (fn) => feedRef.current?.(fn) ?? (() => {}), circleId, onChange: () => { load(); } });
  }, [hasFeed, circleId, load]);

  const onVote = useCallback(async (proposalId, choice) => {
    const { gov, myWebid } = ctxRef.current;
    let r = null;
    try { r = await gov?.vote({ circleId, proposalId, voter: myWebid, choice }); } catch (err) { r = err; }
    setErrorKey(voteFailedLine(r)); setNoticeKey(null);   // a vote that did not go through says so: it must not look cast
    await load();
  }, [circleId, load]);

  // the admin's Enact (L893): the way vote travels, through the circle's governance handle; it says what it did, or why not
  const onEnact = useCallback(async (proposalId) => {
    const { gov } = ctxRef.current;
    let r = null;
    try { r = await gov?.tally({ circleId, proposalId }); } catch (err) { r = err; }
    const line = enactOutcomeLine(r);
    setErrorKey(line.failed ? line.key : null); setNoticeKey(line.failed ? null : line.key);
    await load();
  }, [circleId, load]);

  const onOverride = useCallback(async (proposalId) => {
    const { gov, myWebid } = ctxRef.current;
    try { await gov?.override({ circleId, proposalId, actor: { ref: myWebid } }); } catch { /* */ }
    await load();
  }, [circleId, load]);

  // who decides an action is a SETTING: through the circle's settings rule (a proposal where the admins or the circle
  // decide settings together), and stated on the lane like every other setting
  const onSetClass = useCallback(async (action, cls) => {
    const { gov, myWebid } = ctxRef.current;
    try { await changeSettingsDoor({ governance: gov, circleId, patch: { governance: { [action]: cls } }, actorRef: (typeof selfIn === 'function' ? selfIn(circleId) : null) ?? (myWebid || null) }); } catch { /* */ }
    await load();
  }, [circleId, selfIn, load]);

  const onReviewDisputed = useCallback(async (ref) => {
    const { gov, myWebid } = ctxRef.current;
    try { await gov?.propose({ circleId, action: 'removeMember', subject: ref, actor: { ref: myWebid } }); } catch { /* */ }
    await load();
  }, [circleId, load]);

  const onDismissReport = useCallback(async (reportId) => {
    try { await ctxRef.current.gov?.reports.dismiss({ circleId, reportId }); } catch { /* */ }
    await load();
  }, [circleId, load]);
  const onActReport = useCallback(async (reportId) => {
    try { await ctxRef.current.gov?.reports.act({ circleId, reportId }); } catch { /* */ }
    await load();
  }, [circleId, load]);

  const statusKey = (row) => (row.approved ? 'approved' : row.rejected ? 'rejected' : 'pending');

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={[styles.root, { paddingTop: theme.space.md + insets.top }]} testID="circle-governance">
      <Pressable onPress={onBack} accessibilityRole="button" style={styles.back} testID="circle-governance-back">
        <Text style={styles.backText}>{backLabel}</Text>
      </Pressable>
      {errorKey ? <Text style={{ color: theme.color.danger, marginBottom: 8 }} accessibilityRole="alert" testID="circle-governance-error">{t(errorKey)}</Text> : null}
      {noticeKey ? <Text style={{ marginBottom: 8 }} accessibilityRole="text" testID="circle-governance-notice">{t(noticeKey)}</Text> : null}
      <Text style={styles.title}>{t('circle.governance.title')}</Text>

      {/* changes made WITHOUT the vote this circle requires: every device refused them (the receiver gate); shown so the
          members see that it happened (kept and shown, never applied) — web parity: circleGovernancePanel */}
      {(model.view.refused ?? []).map((r) => (
        <View key={r.hash ?? `${r.action}-${r.version}`} style={styles.disputed} testID={`gov-refused-${r.action}`}>
          <Text style={styles.disputedLine}>{t(`circle.governance.refused_${r.action}`, { who: r.label || r.by })}</Text>
        </View>
      ))}

      {(model.view.disputed ?? []).map((d) => (
        <View key={d.ref} style={styles.disputed} testID={`gov-disputed-${d.ref}`}>
          <Text style={styles.disputedLine}>{t('circle.governance.disputed_line', { who: d.label || d.ref })}</Text>
          <Pressable onPress={() => onReviewDisputed(d.ref)} accessibilityRole="button" style={styles.disputedBtn}>
            <Text style={styles.disputedBtnText}>{t('circle.governance.review_remove')}</Text>
          </Pressable>
        </View>
      ))}

      {!model.view.open.length ? (
        <Text style={styles.empty}>{t('circle.governance.none')}</Text>
      ) : null}

      {model.view.open.map((row) => (
        <View key={row.proposalId} style={styles.card} testID={`gov-proposal-${row.proposalId}`}>
          {/* the proposal's DECLARED sections (`screenSections.js`), in order, each by its id; the meta ones share one row */}
          {(() => {
            const PAINT = {
              'proposal-head': () => (
                <View style={styles.head}>
                  <Text style={styles.action}>
                    {t(`circle.governance.action.${row.action}`)}{row.subjectLabel ? `: ${row.subjectLabel}` : ''}
                  </Text>
                  <Text style={styles.klass}>{t(`circle.governance.class.${CLASS_KEY[row.decisionClass] ?? 'any_admin'}`)}</Text>
                </View>
              ),
              'proposal-status': () => <Text style={[styles.status, styles[`status_${statusKey(row)}`]]}>{t(`circle.governance.status.${statusKey(row)}`)}</Text>,
              // the count's line for this state, decided by the shared view (tallyLineOf)
              'proposal-tally': () => (row.tallyLine ? (
                <Text style={styles.tally}>{t(row.tallyLine.key, row.tallyLine.params)}</Text>
              ) : null),
              'proposal-deadline': () => (row.deadline != null ? (
                <Text style={styles.tally} testID={`governance-deadline-${row.id ?? ''}`}>{deadlineLine(row.deadline, { t, locale: dateLocaleOf(t) })}</Text>
              ) : null),
              'proposal-joined-since': () => {
                const line = joinedSinceLine(row.joinedSince, { t });
                return line ? <Text style={styles.tally} testID={`governance-joined-since-${row.proposalId}`}>{line}</Text> : null;
              },
              'proposal-awaiting': () => (row.approved && row.awaitingEnactment ? (
                <View>
                  <Text style={styles.awaiting}>{t('circle.governance.awaiting_enactment')}</Text>
                  {/* the admin's act (L893): who sees it is one shared decision (row.canEnact) */}
                  {row.canEnact ? (
                    <Btn variant="primary" onPress={() => onEnact(row.proposalId)} label={t('circle.governance.enact')} testID={`governance-enact-${row.proposalId}`} />
                  ) : null}
                </View>
              ) : null),
              'proposal-vote': () => (row.canVote ? (
                <View style={styles.actions}>
                  {['yes', 'no'].map((choice) => (
                    <Pressable
                      key={choice}
                      onPress={() => onVote(row.proposalId, choice)}
                      accessibilityRole="button"
                      style={[styles.voteBtn, row.myVote === choice && styles.voteBtnMine]}
                      testID={`gov-vote-${row.proposalId}-${choice}`}
                    >
                      <Text style={[styles.voteText, row.myVote === choice && styles.voteTextMine]}>{t(`circle.governance.vote_${choice}`)}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null),
              'proposal-override': () => (row.canOverride ? (
                <Pressable onPress={() => onOverride(row.proposalId)} accessibilityRole="button" style={styles.override} testID={`gov-override-${row.proposalId}`}>
                  <Text style={styles.overrideText}>{t('circle.governance.override')}</Text>
                </Pressable>
              ) : null),
            };
            const META = new Set(['proposal-status', 'proposal-tally', 'proposal-deadline', 'proposal-joined-since', 'proposal-awaiting']);
            const declared = sectionsOf('governanceProposal');
            const metaRow = declared.filter((d) => META.has(d.id)).map((d) => <React.Fragment key={d.id}>{PAINT[d.id]?.()}</React.Fragment>);
            let metaPlaced = false;
            return declared.map((d) => {
              if (META.has(d.id)) {
                if (metaPlaced) return null;
                metaPlaced = true;
                return <View key="meta" style={styles.meta}>{metaRow}</View>;
              }
              const node = PAINT[d.id]?.();
              return node ? <React.Fragment key={d.id}>{node}</React.Fragment> : null;
            });
          })()}
        </View>
      ))}

      {model.view.closed.length ? (
        <View style={styles.history}>
          <Text style={styles.historyTitle}>{t('circle.governance.history')}</Text>
          {model.view.closed.map((row) => (
            <View key={row.proposalId} style={styles.closed}>
              <Text style={styles.closedWhat}>
                {t(`circle.governance.action.${row.action}`)}{row.subjectLabel ? `: ${row.subjectLabel}` : ''}
              </Text>
              <Text style={[styles.status, styles[`status_${statusKey(row)}`]]}>{t(`circle.governance.status.${statusKey(row)}`)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {model.isAdmin && (model.reports ?? []).length ? (
        <View style={styles.settings}>
          <Text style={styles.settingsTitle}>{t('circle.governance.reports_title')}</Text>
          {model.reports.map((r) => (
            <View key={r.reportId} style={styles.card} testID={`gov-report-${r.reportId}`}>
              <Text style={styles.action}>
                {/* named from this admin's own roster, never by the key (reportTargetText, shared; web twin) */}
                {reportTargetText(r, { nameOf: model.nameOf, t })}
              </Text>
              {r.reason ? <Text style={styles.tally}>{r.reason}</Text> : null}
              <View style={styles.actions}>
                <Pressable onPress={() => onDismissReport(r.reportId)} accessibilityRole="button" style={styles.voteBtn}>
                  <Text style={styles.voteText}>{t('circle.governance.report_dismiss')}</Text>
                </Pressable>
                <Pressable onPress={() => onActReport(r.reportId)} accessibilityRole="button" style={styles.override}>
                  <Text style={styles.overrideText}>{t('circle.governance.report_act')}</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {model.isAdmin ? (
        <View style={styles.settings}>
          <Text style={styles.settingsTitle}>{t('circle.governance.settings_title')}</Text>
          {GOVERNANCE_ACTIONS.map((action) => {
            const current = decisionClassFor(model.policy, action);
            return (
              <View key={action} style={styles.setting} testID={`gov-setting-${action}`}>
                <Text style={styles.settingAction}>{t(`circle.governance.action.${action}`)}</Text>
                <View style={styles.classRow}>
                  {OFFERED_GOVERNANCE_CLASSES.map((cls) => (
                    <Pressable
                      key={cls}
                      onPress={() => onSetClass(action, cls)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: cls === current }}
                      testID={`gov-setting-${action}-${cls}`}
                      style={[styles.classBtn, cls === current && styles.classBtnActive]}
                    >
                      <Text style={[styles.classText, cls === current && styles.classTextActive]}>{t(`circle.governance.class.${CLASS_KEY[cls]}`)}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (theme) => {
  const c = theme.color;
  return StyleSheet.create({
    // the screen's own ground, in the theme (a dark app showed this screen light, its pale labels on white)
    wrap: { flex: 1, backgroundColor: c.paper },
    root: { gap: theme.space.md, padding: theme.space.md, paddingBottom: theme.space.xl * 2 },
    back: { alignSelf: 'flex-start', paddingVertical: 8 },
    backText: { fontSize: 14, color: c.ink },
    title: { fontFamily: theme.font.mono, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.2, color: c.accentInk, borderTopWidth: 3, borderTopColor: c.ink, paddingTop: 6 },
    empty: { fontSize: 13, color: c.inkSoft, fontStyle: 'italic' },

    disputed: { borderWidth: 2, borderColor: c.accentInk, backgroundColor: c.paper, padding: theme.space.sm + 2, gap: 6 },
    disputedLine: { fontSize: 12.5, fontWeight: '700', color: c.accentInk },
    disputedBtn: { alignSelf: 'flex-start', paddingVertical: 5, paddingHorizontal: theme.space.md, borderWidth: 1, borderColor: c.accentInk },
    disputedBtnText: { fontSize: 12, fontWeight: '700', color: c.accentInk },

    card: { backgroundColor: c.card, borderWidth: 2, borderColor: c.ink, padding: theme.space.md, gap: 6 },
    head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: theme.space.sm, flexWrap: 'wrap' },
    action: { fontSize: 14, fontWeight: '800', color: c.ink, flexShrink: 1 },
    klass: { fontFamily: theme.font.mono, fontSize: 10, color: c.inkSoft, textTransform: 'uppercase', letterSpacing: 0.6 },
    meta: { flexDirection: 'row', alignItems: 'center', gap: theme.space.sm, flexWrap: 'wrap' },
    status: { fontFamily: theme.font.mono, fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, paddingVertical: 2, paddingHorizontal: 6, overflow: 'hidden' },
    status_approved: { color: c.accentContrast, backgroundColor: c.accentInk },
    status_rejected: { color: c.card, backgroundColor: c.inkSoft },
    status_pending: { color: c.accentInk, borderWidth: 1, borderColor: c.accentInk },
    tally: { fontSize: 12, color: c.ink },
    awaiting: { fontSize: 11, fontStyle: 'italic', color: c.inkSoft },

    actions: { flexDirection: 'row', gap: 6 },
    voteBtn: { paddingVertical: 6, paddingHorizontal: theme.space.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper },
    voteBtnMine: { borderColor: c.accent, backgroundColor: c.accent },
    voteText: { fontSize: 13, fontWeight: '700', color: c.ink },
    voteTextMine: { color: c.accentContrast },
    override: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: theme.space.md, borderWidth: 1, borderColor: c.accentInk },
    overrideText: { fontSize: 12, fontWeight: '700', color: c.accentInk },

    history: { gap: 4, marginTop: theme.space.sm },
    historyTitle: { fontFamily: theme.font.mono, fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, color: c.inkSoft },
    closed: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space.sm, paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: c.line },
    closedWhat: { fontSize: 12.5, color: c.ink, flexShrink: 1 },

    settings: { gap: 8, marginTop: theme.space.md, borderTopWidth: 1, borderTopColor: c.line, paddingTop: theme.space.md },
    settingsTitle: { fontFamily: theme.font.mono, fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8, color: c.accentInk },
    setting: { gap: 4 },
    settingAction: { fontSize: 12.5, fontWeight: '700', color: c.ink },
    classRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    classBtn: { paddingVertical: 4, paddingHorizontal: 8, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper },
    classBtnActive: { borderColor: c.accent, backgroundColor: c.accent },
    classText: { fontSize: 11, color: c.ink },
    classTextActive: { color: c.accentContrast, fontWeight: '700' },
  });
};
