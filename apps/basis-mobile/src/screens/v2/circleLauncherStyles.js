// The stylesheet of the launcher's screens (CircleLauncherScreen.js and CircleDetailScreen.js).
import { StyleSheet } from 'react-native';
import { chatLineStyles } from './partStyles.js';

/**
 * `insets` — the safe-area insets of the screen this stylesheet is for (`useSafeAreaInsets()`).
 *
 * Every screen in this file is a full-bleed `styles.page` whose FIRST child is a header bar with the
 * `← circles` back button and (on the detail screen) the Chat/Screen toggle. With a flat 12px top pad
 * those controls render level with the system clock: their upper halves are behind the status bar and
 * simply do not receive touches — `← circles` could not be hit at all. So the inset belongs to `page`,
 * the one style all of them share, rather than to each header.
 *
 * Defaults to zero so a caller with no header (the launcher TILE) keeps the exact previous padding.
 */
const makeStyles = (theme, insets = null) => StyleSheet.create({
  // S6.B — chat-triggered screen panel.
  panelBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  panelCard:  { backgroundColor: theme.color.paper, borderTopLeftRadius: 16, borderTopRightRadius: 16, minHeight: '50%', padding: 16 },
  panelHead:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  panelTitle: { fontFamily: theme.font.serif, fontSize: 18, fontWeight: '600', color: theme.color.ink },
  panelClose: { fontSize: 16, color: theme.color.inkSoft, paddingHorizontal: 6 },
  page:       { flex: 1, paddingHorizontal: 16, paddingTop: (insets?.top ?? 0) + 12, backgroundColor: theme.color.paper },
  bar:        { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22 },
  back:       { fontSize: 13, color: theme.color.inkSoft },
  barActions: { flexDirection: 'row', gap: 14, marginLeft: 'auto' },
  availText:  { fontSize: 13, color: theme.color.inkSoft, fontWeight: '600' },
  detailActions:   { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8, marginBottom: 6 },
  // 5.9c — passive Nearby row at the top of the circles list.
  // 5.9d — passive Proof-of-Location row (placeholder; not tappable).
  polRow:          { flexDirection: 'row', gap: 6, alignItems: 'baseline', marginTop: 4, marginBottom: 8, paddingHorizontal: 2 },
  polLabel:        { fontSize: 12, color: theme.color.inkSoft, fontWeight: '600' },
  polValue:        { fontSize: 12, color: theme.color.inkSoft, fontStyle: 'italic' },
  detailAction:    { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.card },
  detailActionText: { fontSize: 12, color: theme.color.inkSoft },
  title:      { fontSize: 24, fontWeight: '600', fontFamily: theme.font.serif, color: theme.color.ink, marginVertical: 10 },
  list:       { gap: 6, paddingBottom: 32 },
  // β.3 — per-kind grouping in the launcher (small-caps muted header,
  // matches the web `.circle-launcher__section-title` look).
  section:        { marginTop: 10, gap: 6 },
  sectionTitle:   { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1.2, color: theme.color.inkSoft, marginBottom: 4, paddingHorizontal: 2 },
  // β.5 — pinned tile gets the accent border + the 📌 indicator in the
  // top-right corner so users see "this floated to the top on purpose".
  tilePinned:        { borderColor: theme.color.accent },
  tilePinIndicator:  { position: 'absolute', top: 4, right: 8, fontSize: 11, opacity: 0.7 },
  tileMeta:   { fontSize: 11, color: theme.color.inkSoft, marginTop: 2 },
  tileRemoved: { opacity: 0.75 },
  tileRemovedMark: { fontSize: 12, color: theme.color.inkSoft, borderWidth: 1, borderColor: theme.color.inkSoft, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  // pending voorstellen badge (uses a yellow-ish hint to
  // separate it visually from the unread-red).
  tileProposals: {
    minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11,
    backgroundColor: theme.color.amber,
    alignItems: 'center', justifyContent: 'center',
  },
  tileProposalsText: { color: theme.color.white, fontSize: 12, fontWeight: '700' },
  // Launcher shortcut button row (Nearby, Mijn dingen).
  shortcut:     { paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: theme.color.line, borderRadius: 16, backgroundColor: theme.color.card, marginBottom: 6, alignSelf: 'flex-start' },
  shortcutText: { fontSize: 13, color: theme.color.ink },
  bootFailed: { color: theme.color.ink, fontSize: 14, marginVertical: 10, lineHeight: 20 },
  bootRetry: { color: theme.color.accent, fontSize: 15, fontWeight: '600', marginBottom: 10 },
  muted:      { color: theme.color.inkSoft, paddingVertical: 10 },   // grey upright letters (EMPTY_LINE_LOOK: no italics)
  inviteBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  inviteCard: { backgroundColor: theme.color.paper, borderRadius: 14, padding: 20, alignItems: 'center', maxWidth: 320 },
  inviteTitle:{ fontSize: 16, fontWeight: '700', color: theme.color.ink, marginBottom: 12 },
  inviteHint: { fontSize: 13, color: theme.color.inkSoft, marginTop: 10, textAlign: 'center' },
  inviteLink: { fontSize: 11, color: theme.color.inkSoft, marginTop: 6, textAlign: 'center', opacity: 0.8 },
  createRow:  { marginTop: 12, flexDirection: 'row', gap: 8, alignItems: 'center' },
  input:      { flex: 1, padding: 11, borderWidth: 1, borderColor: theme.color.accent, borderRadius: 8, backgroundColor: theme.color.white, fontSize: 14 },
  createBtn:  { width: 42, paddingVertical: 11, borderRadius: 8, backgroundColor: theme.color.accent, alignItems: 'center' },
  createBtnText: { color: theme.color.white, fontSize: 16, fontWeight: '700' },
  // Shared row styles used by NearbyScreen + MyThingsScreen + circle stream.
  row:        { padding: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, backgroundColor: theme.color.card, marginBottom: 6 },
  rowName:    { fontSize: 14, fontWeight: '600', color: theme.color.ink },
  rowMeta:    { fontSize: 12, color: theme.color.inkSoft, marginTop: 2 },
  // header overflow `⋯` trigger + collapsible menu.
  moreBtn:        { paddingHorizontal: 10, paddingVertical: 4 },
  moreBtnText:    { fontSize: 22, color: theme.color.inkSoft, lineHeight: 24 },
  // The CONVERSATION stream: the message log straight on the screen, no frame around it (a frame took room before
  // any content; web parity with circle-view__chat-card). A 1:1 bot chat keeps its header strip on top.
  chatHead:  { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  chatDot:   { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.color.green },
  chatName:  { fontSize: 12.5, fontWeight: '700', color: theme.color.ink },
  chatScroll:{ flex: 1 },
  chatListPad:{ paddingHorizontal: 2, paddingVertical: 8 },
  // a line in the chat: the bubble, the small face, the one grey line under it, a file in words, the day — all from the
  // shared look (CHAT_LINE_LOOK through partStyles.js, theme tokens only), the one web's --chat-* properties come from
  ...chatLineStyles(theme),
  // Per-answer transparency badge (web parity, site .msg .src) — one small mono line.
  bubbleProvenance: { marginTop: 5, fontFamily: theme.font.mono, fontSize: 10.5, color: theme.color.inkSoft },
  bubbleKind:       { fontSize: 11, fontWeight: '700', color: theme.color.accent },
  bubbleMore:       { marginTop: 4, fontSize: 12, fontWeight: '700', color: theme.color.accent },
  // embeds[] — cross-object "See also" chips on a circle message.
  bubbleEmbeds:     { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  bubbleEmbed:      { borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.card, borderRadius: 999, paddingVertical: 2, paddingHorizontal: 9 },
  bubbleEmbedText:  { fontSize: 12, color: theme.color.ink },
  composer:         { flexDirection: 'row', gap: 8, alignItems: 'center', paddingTop: 8, paddingBottom: 4, borderTopWidth: 1, borderTopColor: theme.color.line, marginTop: 4 },
  // The "+" affordance and its menu — the composer's attach control (web parity: `circle-view__attach`).
  // send and attach: the theme's `box.control`, the same token as the face beside a chat line (Frits 2026-12-27)
  composerAttach:     { width: theme.box.control, height: theme.box.control, borderRadius: theme.radius.pill, borderWidth: 1.5, borderColor: theme.color.inkSoft, alignItems: 'center', justifyContent: 'center' },
  composerAttachText: { fontSize: 22, lineHeight: 24, fontWeight: '600', color: theme.color.ink },
  // A card riding a message — the shared `cardSummary` reading, painted.
  bubbleCard:         { marginTop: 6, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, padding: 8, backgroundColor: theme.color.card },
  bubbleCardTitle:    { fontSize: 14, fontWeight: '600', color: theme.color.ink },
  bubbleCardDetail:   { fontSize: 12, color: theme.color.inkSoft, marginTop: 2 },
  // Bulletin restyle — composer input on the card fill with a soft placeholder (web parity).
  composerInput:    { flex: 1, paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1, borderColor: theme.color.line, borderRadius: 22, backgroundColor: theme.color.card, fontSize: 14, color: theme.color.ink },
  composerSend:     { width: theme.box.control, height: theme.box.control, borderRadius: theme.radius.pill, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' },
  composerSendText: { color: theme.color.white, fontSize: 18, fontWeight: '700' },
  // Slash-command auto-suggest list above the composer (web↔mobile parity with the classic dropdown).
  suggest:          { borderWidth: 1, borderColor: theme.color.line, borderRadius: 12, backgroundColor: theme.color.card, paddingVertical: 4, marginBottom: 6 },
  suggestItem:      { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingVertical: 6, paddingHorizontal: 12 },
  suggestCmd:       { fontFamily: theme.font?.mono ?? undefined, color: theme.color.accent, fontWeight: '600', fontSize: 13 },
  suggestHint:      { color: theme.color.inkSoft, fontSize: 12, flexShrink: 1 },
  // Permission gate — read-only note shown when the circle's chat feature is off.
  composerDisabled: { paddingTop: 12, paddingBottom: 6, marginTop: 4, borderTopWidth: 1, borderTopColor: theme.color.line, color: theme.color.inkSoft, fontSize: 13, fontStyle: 'italic', textAlign: 'center' },
  // per-circle bottom tab bar + tab-coming placeholder.
  circleTabs:        { flexDirection: 'row', borderTopWidth: 1, borderTopColor: theme.color.line, marginTop: 4 },
  circleTab:         { flex: 1, paddingVertical: 12, alignItems: 'center', borderTopWidth: 2, borderTopColor: 'transparent', marginTop: -1 },
  circleTabActive:   { borderTopColor: theme.color.accent },
  circleTabText:     { fontSize: 11, color: theme.color.inkSoft, textTransform: 'uppercase', letterSpacing: 0.8 },
  circleTabTextActive:{ color: theme.color.accentInk, fontWeight: '600' },
  // Chat ↔ Screen header pill.
  viewToggle:          { flexDirection: 'row', borderWidth: 1, borderColor: theme.color.line, borderRadius: 999, overflow: 'hidden', backgroundColor: theme.color.paper, marginLeft: 'auto', marginRight: 8 },
  viewToggleBtn:       { paddingHorizontal: 12, paddingVertical: 5 },
  viewToggleBtnActive: { backgroundColor: theme.color.accent },
  viewToggleText:      { fontSize: 12, color: theme.color.inkSoft },
  viewToggleTextActive:{ color: theme.color.white, fontWeight: '600' },
  placeholder:      { color: theme.color.inkSoft, fontStyle: 'italic', textAlign: 'center', paddingVertical: 24, paddingHorizontal: 12 },
  memberRow:        { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  memberHandle:     { fontSize: 15, color: theme.color.ink, fontWeight: '600' },
  memberName:       { fontSize: 13, color: theme.color.inkSoft, marginTop: 1 },
  memberRoleLine:   { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  memberRole:       { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, color: theme.color.accent },
  // A caretaker holds the circle because nobody else was left to — a state of the circle, not a
  // title someone was given, so it reads softer than the badge beside it.
  memberVia:        { fontSize: 12, color: theme.color.inkSoft, flexShrink: 1 },
  memberViaCaretaker: { fontStyle: 'italic' },
  memberRules:      { fontSize: 12, color: theme.color.inkSoft, marginTop: 1 },
  memberRulesStale: { color: theme.color.accent },
  rulesBanner:        { padding: 10, borderBottomWidth: 1, borderBottomColor: theme.color.line, gap: 8 },
  rulesBannerText:    { fontSize: 13, color: theme.color.inkSoft },
  rulesBannerBtn:     { alignSelf: 'flex-start', borderWidth: 1, borderColor: theme.color.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  rulesBannerBtnText: { fontSize: 13, color: theme.color.accent, fontWeight: '600' },
  memberYou:        { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, color: theme.color.inkSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: theme.color.card },
  // Per-row action buttons (Ik help / Negeer …) — used by chat bubbles.
  rowActions:     { flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  rowActionBtn:   { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.paper },
  rowActionText:  { fontSize: 12, color: theme.color.ink },
  // Taken (tasks) tab — compose affordance + one card per task (text + status + chips).
  takenAdd:       { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.card, marginBottom: 10 },
  takenAddText:   { fontSize: 13, fontWeight: '600', color: theme.color.ink },
  taskCard:       { padding: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, backgroundColor: theme.color.card, marginBottom: 8 },
  taskText:       { fontSize: 14, color: theme.color.ink },
  taskStatus:     { fontSize: 11, color: theme.color.inkSoft, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 3 },
  taskChipMandate:{ borderColor: theme.color.accentInk },
  // Consent-card button variants (web parity): primary = filled ink, secondary = ink-outline.
  consentBtnPrimary:     { backgroundColor: theme.color.accent, borderColor: theme.color.accent },
  consentBtnPrimaryText: { color: theme.color.accentContrast, fontWeight: '700' },
  consentBtnSecondary:   { backgroundColor: theme.color.card, borderColor: theme.color.ink },
  // δ.2 — per-message delivery state.  Pending = subtle clock-line,
  // Failed = warning pill (tap-to-retry).  Sent renders nothing.
  deliveryUndeliverable: { marginTop: 4, fontSize: 11, color: theme.color.inkSoft },
  ownProfile: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.color.line },
  ownProfileTitle: { fontSize: 13, fontWeight: '600', color: theme.color.ink, marginBottom: 4 },
  // Nearby visibility banner (step E). The alert variant is for the ONE case that matters: the device is
  // announcing itself after being asked not to, so it must not look like the ordinary states.
  nearbyBanner:      { marginTop: 8, marginBottom: 4, padding: 10, borderRadius: 8, backgroundColor: theme.color.paper2, borderWidth: 1, borderColor: theme.color.line },
  nearbyBannerAlert: { borderColor: theme.color.danger, borderWidth: 2 },
  nearbyBannerTitle: { fontSize: 13, fontWeight: '600', color: theme.color.ink, marginBottom: 2 },
  nearbyBannerRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  // the door reads as the ghost text button ("Change"), not a coloured underlined link
  nearbyBannerDoor:  { fontSize: 13, fontWeight: '700', color: theme.color.inkSoft },
  nearbyEphemeral:   { fontSize: 12, color: theme.color.inkSoft, marginTop: 10, marginBottom: 4 },
  nearbyActions:     { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  nearbyAsks:        { marginTop: 12, paddingHorizontal: 2 },
  nearbyAsk:         { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  // a question or an offered circle in the Conversation stream: boxed, with an accent edge, so it is not a chat line
  nearbyStreamCard:  { marginVertical: 8, padding: 10, borderWidth: 1, borderColor: theme.color.line, borderLeftWidth: 3, borderLeftColor: theme.color.accentInk, borderRadius: 8, backgroundColor: theme.color.card },
  nearbyComposer:    { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 6 },
  nearbyInput:       { flexGrow: 1, minWidth: 160, paddingVertical: 6, paddingHorizontal: 8, borderWidth: 1, borderColor: theme.color.line, borderRadius: 6, color: theme.color.ink, marginRight: 6 },
  nearbyAction:      { paddingVertical: 6, paddingHorizontal: 10, marginRight: 6, marginTop: 4, borderRadius: 6, borderWidth: 1, borderColor: theme.color.line },
  nearbyActionText:  { fontSize: 13, color: theme.color.ink },
  // "ON YOUR LIST" section on CircleDetail.
  onYourList:       { marginTop: theme.space.sm, paddingHorizontal: theme.space.xs, paddingVertical: theme.space.sm },
  onYourListTitle:  { fontSize: theme.type.meta, fontWeight: '600', letterSpacing: 1.0, color: theme.color.inkSoft, textTransform: 'uppercase', marginBottom: theme.space.xs },
  onYourListRow:    { paddingVertical: theme.space.xs, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  onYourListText:   { fontSize: theme.type.small, color: theme.color.ink },
  // β.5 — per-tile context menu (Modal-backed sheet).  Backdrop catches
  // outside-tap to dismiss; sheet hugs the bottom for thumb reach.
});

export { makeStyles };
