/**
 * basis-mobile v2 — circle admin panel (RN, S3 parity).
 *
 * RN mirror of web's circleAdminPanel: member roster (+ remove, + the role, how it was come by, and
 * the control that changes it), announcements,
 * and muted peers (+ unmute). Self-contained: loads listGroupMembers/listMutedPeers
 * + dispatches the admin-gated pinboard ops via the injected `callSkill` (a refusal
 * surfaces a notice).
 *
 * Reports are NOT here: moderation reports live on the ONE §8 surface — the
 * governance "Decisions" panel's Reports section (file · dismiss · act→remove),
 * which supersedes the old read-only `listReports` view this screen used to carry.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t, lang } from '../../core/localisation.js';
import { removeMemberDoor, doorNoticeKey, afterRemovalNotice, changeRoleDoor } from '../../../../basis/src/v2/governanceDoors.js';
import { stopShareWords, memberRevokeWords } from '../../../../basis/src/v2/circleShare.js';
// The rows here are RAW `listGroupMembers` rows, so the admin provenance is read off the row
// through the SAME shared compute web's panel and both members tabs paint — one answer to "how is
// this person an admin", never a second one per surface.
import { memberAdminStatus } from '@onderling/kring-host/circleMembers';
// …and whether THIS viewer may change that role, which way, and what taking it would do. One shared
// decision (web ≡ mobile); the screen paints it and works nothing out for itself.
import { roleControlFor, roleChangeConfirm, removeMemberConfirm, roleChangeNoticeWords, ownSpineOutboxLine, removeControlFor, announceControlFor } from '../../../../basis/src/v2/circleRoleControl.js';
// The confirm the op declares, run through the SAME gate the chat path uses — Alert.alert is only
// this platform's presenter.
import { runConfirmGate, alertConfirmPresenter } from '../../core/confirmDispatch.js';
import { useTheme } from './themeContext.js';
import { buildBlockedList } from '../../../../basis/src/v2/blockedList.js';
import { blockedRowWords } from '../../../../basis/src/v2/blockedWords.js';
import { sectionsOf } from '../../../../basis/src/v2/screenSections.js';
import FaceView from './FaceView.js';
import { rosterRowShown } from '../../../../basis/src/v2/circleViewAs.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

export default function CircleAdminPanelScreen({ callSkill, agent = null, governance = null, groupId, onBack, onLeave = null, resolvePicture = null, revealPolicyOf = null,
  // what this circle shared out, and taking it back (the host binds them to this device's resolvers — `circlePods.js`):
  // `outboundFor()` → {shares, revocable} · `stopShare(share)` → reply · `revokeForRemoved(webid)` → the revoke tally
  outboundFor = null, stopShare = null, revokeForRemoved = null }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar: the back link under it could not be tapped
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const [members, setMembers] = useState([]);
  // until the roster is read, the panel says it is loading — not "no members" and not "only an admin can": painting the
  // empty first state told a circle's founder they were not its admin (walked on the emulator 2026-10-22)
  const [loaded, setLoaded] = useState(false);
  const [muted, setMuted] = useState([]);
  const [mutedEntries, setMutedEntries] = useState([]);   // the same set with the name and day each block was made under
  // the circle's reveal ladder (the strict one until read): a member's real name shows only when it lets the admin see it
  const [revealPolicy, setRevealPolicy] = useState('pairwise');
  const [myWebid, setMyWebid] = useState('');   // whose row is mine — the role control is offered to an admin only
  const [announce, setAnnounce] = useState('');
  const [notice, setNotice] = useState(null);
  const [outboxLine, setOutboxLine] = useState(null);   // changes handed to the main device: over a day, or not sent
  const [outbound, setOutbound] = useState({ shares: [], revocable: false });

  const load = useCallback(async () => {
    if (typeof callSkill !== 'function') return;
    const [mem, mut, who, outbox] = await Promise.all([
      callSkill('pinboard', 'listGroupMembers', { groupId }).catch(() => null),
      // The ONE block set — the same list the stream filters by and the transport refuses on.
      callSkill('basis', 'muted', {}).catch(() => null),
      callSkill('pinboard', 'whoAmI', {}).catch(() => null),
      callSkill('household', 'ownSpineOutbox', {}).catch(() => null),
    ]);
    setOutboxLine(ownSpineOutboxLine(outbox));
    if (typeof revealPolicyOf === 'function') setRevealPolicy(await Promise.resolve(revealPolicyOf()).catch(() => 'pairwise'));
    // whose row is mine IN THIS CIRCLE: a persona's circle is the persona's
    setMyWebid((() => { try { return agent?.circleSelf?.(groupId)?.webid ?? null; } catch { return null; } })() ?? who?.webid ?? who?.webId ?? '');
    setMembers(Array.isArray(mem?.members) ? mem.members : []);
    setLoaded(true);
    setMuted(Array.isArray(mut?.peers) ? mut.peers : []);   // reports moved to §8 governance Reports
    setMutedEntries(Array.isArray(mut?.entries) ? mut.entries : []);
    if (typeof outboundFor === 'function') setOutbound(await Promise.resolve(outboundFor()).catch(() => ({ shares: [], revocable: false })));
  }, [callSkill, groupId, outboundFor]);   // revealPolicyOf is an inline arrow: in the deps it would re-run the load every render

  useEffect(() => { load(); }, [load]);

  // B4 — the SAME shared op web uses (`removeCircleMember`): remove from THIS circle only, unbind
  // that member's per-circle address, then re-record the authorize snapshot from a fresh roster read.
  // Mobile previously called the raw skill and did neither of the last two, so a member removed on a
  // phone could still speak into the circle — the drift invariant 2 exists to catch.
  const removeConfirmed = useCallback(async (m) => {
    setNotice(null);
    try {
      // THE DOOR (governanceDoors.js): a removal goes through this circle's rule for removing. Where any admin may, it
      // is done at once (governance enacts the whole removal and leaves its trail); where the circle decides together,
      // a proposal opens and nobody is removed yet.
      const name = rosterRowShown(m, { viewerId: myWebid, policy: revealPolicy, t });
      const r = await removeMemberDoor({ governance, circleId: groupId, memberWebid: m.webid, actorRef: myWebid || null });
      const said = t(doorNoticeKey(r, { done: 'circle.admin.removed', proposed: 'circle.admin.remove_proposed' }), { name });
      setNotice(said);
      // a removed member loses what this circle shared out (best-effort: the removal already stands)
      if (r.outcome === 'done' && m.webid && typeof revokeForRemoved === 'function') {
        const w = memberRevokeWords(await Promise.resolve(revokeForRemoved(m.webid)).catch(() => null));
        setNotice(afterRemovalNotice(r, said, w ? t(w.key, w.params) : null));
      }
    } catch { setNotice(t('circle.admin.refused')); }
    load();
  }, [governance, myWebid, groupId, load, revokeForRemoved]);
  // a confirm first, as making someone an admin has (the op's own `ui.confirm`): a removal is one tap from a list
  const remove = useCallback((m) => runConfirmGate({
    request: removeMemberConfirm({ name: rosterRowShown(m, { viewerId: myWebid, policy: revealPolicy, t }), t }),
    present: alertConfirmPresenter(Alert.alert),
    execute: () => removeConfirmed(m),
  }), [removeConfirmed]);
  // "Stop sharing": take ONE share back in place (a canonical circle only — the shared decision says which)
  const stop = useCallback(async (s) => {
    setNotice(null);
    const r = await Promise.resolve(stopShare?.(s)).catch((cause) => ({ ok: false, error: cause?.message ?? 'unknown' }));
    const w = stopShareWords(r, s);
    setNotice(t(w.key, w.params));
    load();
  }, [stopShare, load]);
  // Make a member an admin, or step an admin back down (your own row included — that is how someone
  // stops running a circle). The op's `ui.confirm` declaration is what puts a confirmation in front of
  // it, carrying the consequence THIS change has: an ordinary demotion, a handover of the whole circle,
  // or one the fold will not let stand. What that consequence is comes from the shared decision.
  const setRole = useCallback(async (m, control) => {
    const name = rosterRowShown(m, { viewerId: myWebid, policy: revealPolicy, t });
    await runConfirmGate({
      request: roleChangeConfirm({ control, name, t }),
      present: alertConfirmPresenter(Alert.alert),
      execute: async () => {
        setNotice(null);
        try {
          // THE DOOR (governanceDoors.js): a role change follows this circle's settings rule; an admin stepping down
          // from their own role goes at once
          const r = await changeRoleDoor({ governance, callSkill, circleId: groupId, memberWebid: m.webid, role: control.role, actorRef: myWebid || null });
          setNotice(r.outcome === 'done' ? t(roleChangeNoticeWords(r.result, control).key, { name }) : t(doorNoticeKey(r, { proposed: 'circle.admin.role_proposed' }), { name }));
        } catch { setNotice(t('circle.admin.refused')); }
        load();
      },
    });
  }, [governance, callSkill, groupId, myWebid, load]);
  const postAnnounce = useCallback(async () => {
    const text = announce.trim(); if (!text) return;
    setAnnounce(''); setNotice(null);
    try { const r = await callSkill('pinboard', 'postAnnouncement', { groupId, text }); setNotice(r?.error ? t('circle.admin.refused') : t('circle.admin.announced')); }
    catch { setNotice(t('circle.admin.refused')); }
  }, [announce, callSkill, groupId]);
  // The same projection the web shell paints — a raw key is not a person's name, and the two shells
  // must not disagree about who is on this list or what they are called.
  const blocked = buildBlockedList({ peers: muted, entries: mutedEntries, members });

  const unmute = useCallback(async (key) => {
    // Unblock takes the key as it is listed — the block set stores whatever the block was made on
    // (a webid from a post's author, an address from `/block`), and hands the same string back.
    try { await callSkill('basis', 'unmute', { peer: key.startsWith('webid:') ? key.slice(6) : key }); } catch { /* */ }
    load();
  }, [callSkill, load]);

  // THE SECTIONS ARE DECLARED (`screenSections.js`): one painter per declared id, placed in the declared order — a
  // section the declaration names and this panel does not paint is a red `lint-screen-sections`.
  const PAINT = {
    'admin-members': (d) => (
      <Section key={d.id} id={d.id} title={t(d.titleKey)}>
        {!loaded ? <Text style={styles.muted} testID="admin-loading">{t('circle.loading')}</Text> : members.length === 0 ? <Text style={styles.muted}>{t('circle.admin.no_members')}</Text> : members.map((m) => (
          <View key={m.webid || m.handle} style={styles.row} testID={`admin-member-${m.webid}`}>
            {/* The member's face — the persona picture they DISCLOSED to this circle, so its presence on the
                row is already the permission. web parity: circleAdminPanel.js. */}
            <FaceView row={m} size={28} resolvePicture={resolvePicture} />
            <Text style={styles.name}>{rosterRowShown(m, { viewerId: myWebid, policy: revealPolicy, t })}</Text>
            {m.role && m.role !== 'member' && <Text style={styles.role}>{t(`circle.admin.role.${m.role}`)}</Text>}
            {/* …and HOW they came by it: they made the circle, an admin appointed them, or nobody
                did — the circle was left without an admin and the projection handed it over. web≡mobile. */}
            {(() => {
              const via = m.role && m.role !== 'member' ? memberAdminStatus(m) : null;
              return via ? (
                <Text style={[styles.via, via.via === 'caretaker' ? styles.viaCaretaker : null]} numberOfLines={2}>
                  {t(via.labelKey)}
                </Text>
              ) : null;
            })()}
            {(() => {
              // Next to the role it changes. Present only where the shared decision offers it, which
              // is to an admin and nobody else.
              const control = roleControlFor({ members, member: m, myRef: myWebid });
              // a change that cannot stand (the last admin, alone) is greyed with the reason, never painted as available
              return control ? (
                <Pressable
                  style={[styles.secondary, control.disabled ? { opacity: 0.45 } : null]}
                  disabled={control.disabled}
                  accessibilityState={{ disabled: control.disabled }}
                  accessibilityHint={control.reasonKey ? t(control.reasonKey) : undefined}
                  onPress={() => setRole(m, control)}
                  testID={`admin-role-${m.webid}`}
                >
                  <Text style={styles.secondaryText}>{t(control.labelKey)}</Text>
                </Pressable>
              ) : null;
            })()}
            {(() => {
              // What the row's action IS for this viewer (one shared decision): an admin removes; a member's own row is
              // LEAVING; someone else's row is greyed for a member, with the reason — the skill would refuse it anyway.
              const rc = removeControlFor({ members, member: m, myRef: myWebid });
              return (
                <Pressable
                  style={[styles.secondary, rc.disabled ? { opacity: 0.45 } : null]}
                  disabled={rc.disabled}
                  accessibilityState={{ disabled: rc.disabled }}
                  accessibilityHint={rc.reasonKey ? t(rc.reasonKey) : undefined}
                  onPress={() => (rc.kind === 'leave' ? onLeave?.() : remove(m))}
                  testID={`admin-${rc.kind}-${m.webid}`}
                >
                  <Text style={styles.secondaryText}>{t(rc.labelKey)}</Text>
                </Pressable>
              );
            })()}
          </View>
        ))}
      </Section>
    ),
    'admin-announce': (d) => (
      <Section key={d.id} id={d.id} title={t(d.titleKey)}>
        {(() => {
          // Posting the circle's announcement is the admin's (the skill refuses a member): greyed for anyone else, with why.
          // before the roster is in, nothing is decided yet: closed, but without a reason that may not be true
          const ann = loaded ? announceControlFor({ members, myRef: myWebid }) : { disabled: true };
          return (
            <>
              <ThemedTextInput style={styles.area} value={announce} onChangeText={setAnnounce} editable={!ann.disabled}
                placeholder={t(ann.reasonKey ?? 'circle.admin.announce_placeholder')} placeholderTextColor={theme.color.inkSoft} multiline testID="admin-announce" />
              <Pressable style={[styles.primary, ann.disabled ? { opacity: 0.45 } : null]} disabled={ann.disabled} onPress={postAnnounce} testID="admin-announce-post">
                <Text style={styles.primaryText}>{t('circle.admin.announce_post')}</Text>
              </Pressable>
            </>
          );
        })()}
      </Section>
    ),
    // reports moved to the §8 governance "Decisions" Reports section — see the header note
    'admin-outbound-shares': (d) => (
      typeof outboundFor === 'function' ? (
        <Section key={d.id} id={d.id} title={t(d.titleKey)}>
          {outbound.shares.length === 0 ? <Text style={styles.muted}>{t('circle.share.outbound_empty')}</Text> : outbound.shares.map((s) => (
            <View key={`${s.toCircleId}:${s.itemId}`} style={styles.row} testID={`admin-share-${s.itemId}`}>
              <Text style={styles.name}>{t('circle.share.outbound_row', { item: s.itemId, circle: s.toCircleId })}</Text>
              {outbound.revocable ? (
                <Pressable style={styles.secondary} onPress={() => stop(s)} testID={`admin-share-stop-${s.itemId}`}><Text style={styles.secondaryText}>{t('circle.share.stop')}</Text></Pressable>
              ) : <Text style={styles.muted}>{t('circle.share.not_revocable')}</Text>}
            </View>
          ))}
        </Section>
      ) : null
    ),
    'admin-muted': (d) => (
      <Section key={d.id} id={d.id} title={t(d.titleKey)}>
        {blocked.length === 0 ? <Text style={styles.muted}>{t('circle.admin.no_muted')}</Text> : blocked.map((row) => (
          <View key={row.key} style={styles.row}>
            <Text style={styles.name}>{blockedRowWords(row, { t, lang: lang() })}</Text>
            <Pressable style={styles.secondary} onPress={() => unmute(row.key)}><Text style={styles.secondaryText}>{t('circle.admin.unmute')}</Text></Pressable>
          </View>
        ))}
      </Section>
    ),
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={styles.wrap} contentContainerStyle={styles.content} testID="circle-admin">
      <View style={styles.header}>
        {typeof onBack === 'function' && <Pressable onPress={onBack} testID="admin-back"><Text style={styles.back}>{t('circle.admin.back')}</Text></Pressable>}
        <Text style={styles.title}>{t('circle.admin.title')}</Text>
      </View>
      {notice && <Text style={styles.notice}>{notice}</Text>}
      {outboxLine && <Text style={styles.notice}>{t(outboxLine.key, outboxLine.params)}</Text>}

      {sectionsOf('adminPanel').map((d) => PAINT[d.id]?.(d) ?? null)}
    </ScrollView>
  );
}

function Section({ id = undefined, title, children }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <View style={styles.section} testID={id}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const makeStyles = (theme, insets) => StyleSheet.create({
  wrap: { flex: 1, paddingTop: insets?.top ?? 0, backgroundColor: theme.color.paper },
  content: { padding: 16, gap: 16, paddingBottom: 80 },
  header: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  back: { fontSize: 13, color: theme.color.inkSoft },
  title: { fontFamily: theme.font.serif, fontSize: 22, fontWeight: '600', color: theme.color.ink },
  notice: { fontSize: 13, color: theme.color.accent, paddingVertical: 4 },
  section: { borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, padding: 12, gap: 10, backgroundColor: theme.color.paper },
  sectionTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, color: theme.color.inkSoft },
  // wrap, as web's row does: with `flex: 1` (basis 0) and no floor, the role, its 'via' line and two buttons squeezed
  // the name to one letter per line on a phone (seen on the Samsung and the emulator). The name keeps a floor; what
  // does not fit beside it moves to the next line.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 6 },
  name: { flexGrow: 1, flexShrink: 1, minWidth: 96, fontSize: 14, color: theme.color.ink },
  role: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', color: theme.color.accent },
  // A caretaker holds the circle because nobody else was left to — a state of the circle, not a
  // title someone was given, so it reads softer than the badge beside it.
  via: { fontSize: 12, color: theme.color.inkSoft, flexShrink: 1 },
  viaCaretaker: { fontStyle: 'italic' },
  muted: { fontSize: 13, color: theme.color.inkSoft },
  area: { fontSize: 14, paddingVertical: 9, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, color: theme.color.ink, backgroundColor: theme.color.white, minHeight: 56, textAlignVertical: 'top' },
  primary: { paddingVertical: 9, paddingHorizontal: 16, borderRadius: theme.radius.md, backgroundColor: theme.color.accent, alignSelf: 'flex-start' },
  primaryText: { fontSize: 14, fontWeight: '600', color: theme.color.white },
  secondary: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line },
  secondaryText: { fontSize: 13, color: theme.color.inkSoft },
});
