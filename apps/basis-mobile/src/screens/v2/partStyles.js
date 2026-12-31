/** The phone's shared parts, their look: the header, the window, the section label, the row that opens something and
 *  the empty line and the short choice, from the one declaration (src/v2/uiParts.js) and the theme. Plain JS so a test can read it; painted
 *  by Parts.js and PartWindow.js. Web twin: the `.cc-header`, `.cc-tabs`, `.cc-window`, `.cc-label`, `.cc-row`, `.cc-empty` rules. */
import { SECTION_LABEL_LOOK, EMPTY_LINE_LOOK, SHORT_CHOICE_LOOK, PAGE_HEADER_LOOK, FOLD_LOOK, MENU_ROW_TONE, CIRCLE_TABS_LOOK, CHAT_LINE_LOOK, SETTINGS_SEARCH_LOOK, PERSONA_CARD_LOOK, TAB_HEAD_LOOK, TAB_HEAD_PLACE } from '../../../../basis/src/v2/uiParts.js';

export function partStyles(theme) {
  const c = theme.color;
  const sp = theme.space, ty = theme.type, wt = theme.weight, rd = theme.radius;
  const H = PAGE_HEADER_LOOK, P = SHORT_CHOICE_LOOK;
  return {
    // the page header (PAGE_HEADER_LOOK): the way back on its own line above the title
    header: {
      box: { paddingTop: sp[H.box.padY], paddingBottom: sp[H.box.between], gap: sp[H.box.gap] },
      back: { alignSelf: 'flex-start', paddingVertical: sp[H.back.padY] },
      backText: { fontSize: ty[H.back.size], fontWeight: wt[H.back.weight], color: c[H.back.fg] },
      row: { flexDirection: 'row', alignItems: 'center', gap: sp[H.title.gap] },
      title: { flex: 1, fontSize: ty[H.title.size], fontWeight: wt[H.title.weight], color: c[H.title.fg] },
    },
    // the tab head (TAB_HEAD_LOOK): every tab's top line, on the fixed persona and settings buttons' line
    tabHead: {
      box: { gap: sp[TAB_HEAD_LOOK.box.gap], marginBottom: sp[TAB_HEAD_LOOK.box.between] },
      row: { flexDirection: 'row', alignItems: 'center', gap: sp[TAB_HEAD_LOOK.box.gap], minHeight: TAB_HEAD_LOOK.box.height, paddingRight: TAB_HEAD_LOOK.box.reserve },
      title: { flex: 1, fontSize: ty[TAB_HEAD_LOOK.title.size], fontWeight: wt[TAB_HEAD_LOOK.title.weight], color: c[TAB_HEAD_LOOK.title.fg] },
      // the one button the height of the line, so its middle is the persona button's
      button: { height: TAB_HEAD_LOOK.box.height, paddingVertical: 0, justifyContent: 'center' },
    },
    // a circle's tabs under its title (CircleTabs): ordinary letters, never shrunk; the row grows to the width and
    // scrolls sideways past it
    tabs: {
      row: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: c.line, marginBottom: 8 },
      content: { flexGrow: 1 },
      tab: { flexGrow: 1, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
      tabOn: { borderBottomColor: c.accent },
      text: { fontSize: 14, fontWeight: '600', color: c.inkSoft, textTransform: CIRCLE_TABS_LOOK.upper ? 'uppercase' : 'none' },
      textOn: { color: c.ink },
    },
    window: {
      backdrop: { flex: 1, backgroundColor: c.scrim, justifyContent: 'flex-end' },
      sheet: { backgroundColor: c.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 24 },
      grip: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: c.line, marginBottom: 8 },
      head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
      title: { flex: 1, fontSize: 17, fontWeight: '700', color: c.ink },
      close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
      closeText: { fontSize: 18, color: c.inkSoft },
      foot: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10, marginTop: 16 },
      message: { fontSize: 15, lineHeight: 21, color: c.ink },
    },
    label: {
      fontSize: SECTION_LABEL_LOOK.size, fontWeight: SECTION_LABEL_LOOK.weight, letterSpacing: SECTION_LABEL_LOOK.spacing,
      textTransform: SECTION_LABEL_LOOK.upper ? 'uppercase' : 'none', color: c[SECTION_LABEL_LOOK.fg], marginTop: 16, marginBottom: 6,
    },
    row: {
      box: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line },
      words: { flex: 1, minWidth: 0 },
      label: { fontSize: 15, color: c.ink },
      sub: { fontSize: 13, color: c.inkSoft, marginTop: 2 },
      mark: { fontSize: 20, color: c.inkSoft, marginLeft: 8 },
    },
    // a menu row (MenuRow): the row, its words in the tone's colour, and room for its own text button ("Pin to +")
    menu: {
      line: { flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: c.line },
      press: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 12, minWidth: 0 },
      tone: Object.fromEntries(Object.entries(MENU_ROW_TONE).map(([k, v]) => [k, { color: c[v] }])),
    },
    // the short choice (SHORT_CHOICE_LOOK): equal parts in one row inside one outline, the app's letter, the chosen
    // one filled in the primary's colours
    pick: {
      box: { flexDirection: 'row', flexWrap: 'nowrap', alignSelf: 'stretch', borderWidth: 1, borderColor: c[P.box.border],
        borderRadius: rd[P.box.radius], overflow: 'hidden', marginTop: sp.xs, marginBottom: sp[P.box.gap] },
      one: { flex: 1, alignItems: 'center', paddingVertical: sp[P.one.padY], paddingHorizontal: sp[P.one.padX], borderRadius: rd[P.box.radius] },
      oneOn: { backgroundColor: c[P.on.bg] },
      text: { fontSize: ty[P.one.size], fontWeight: wt[P.one.weight], color: c[P.off.fg] },
      textOn: { color: c[P.on.fg] },
    },
    // a fold (FOLD_LOOK): one line that opens a group of rows, closed until opened
    fold: {
      head: { flexDirection: 'row', alignItems: 'center', gap: sp[FOLD_LOOK.head.gap], paddingVertical: sp[FOLD_LOOK.head.padY] },
      headText: { flex: 1, fontSize: ty[FOLD_LOOK.head.size], fontWeight: wt[FOLD_LOOK.head.weight], color: c[FOLD_LOOK.head.fg] },
      mark: { fontSize: ty[FOLD_LOOK.head.size], color: c[FOLD_LOOK.mark.fg] },
      body: { paddingLeft: sp[FOLD_LOOK.body.padX], gap: sp[FOLD_LOOK.body.gap] },
    },
    empty: { fontSize: EMPTY_LINE_LOOK.size, fontStyle: EMPTY_LINE_LOOK.italic ? 'italic' : 'normal', color: c[EMPTY_LINE_LOOK.fg], marginVertical: 8 },
  };
}

/**
 * "Name and personas", the person's own editor, as ordinary cards: from the one declaration (PERSONA_CARD_LOOK,
 * src/v2/uiParts.js) and the theme's tokens only. The web twin is the `.cc-mij*` rules of circle.css over the
 * `--persona-*` properties written from the same look. Flat names, so CircleMijScreen spreads them into its styles.
 */
export function personaCardStyles(theme) {
  const c = theme.color, L = PERSONA_CARD_LOOK, sp = theme.space, ty = theme.type, w = theme.weight;
  const box = (part) => ({ borderWidth: 1, borderColor: c[part.border], borderRadius: theme.radius[part.radius], paddingVertical: sp[part.padY], paddingHorizontal: sp[part.padX] });
  return {
    root:        { gap: sp[L.list.between], paddingBottom: sp.xl },
    section:     { gap: sp[L.list.gap] },
    panel:       { backgroundColor: c[L.card.bg], borderWidth: 1, borderColor: c[L.card.border], borderRadius: theme.radius[L.card.radius], paddingVertical: sp[L.card.padY], paddingHorizontal: sp[L.card.padX], gap: sp[L.card.gap] },
    propRow:     { paddingVertical: sp[L.row.padY], borderBottomWidth: 1, borderBottomColor: c[L.row.border], gap: sp.xs },
    propLine:    { flexDirection: 'row', alignItems: 'baseline', gap: sp[L.row.gap], flexWrap: 'wrap' },
    key:         { fontSize: ty[L.key.size], fontWeight: w[L.key.weight], color: c[L.key.fg] },
    value:       { fontSize: ty[L.value.size], fontWeight: w[L.value.weight], color: c[L.value.fg] },
    valueUnset:  { fontWeight: w.regular, color: c[L.value.unsetFg] },
    hint:        { fontSize: ty[L.hint.size], color: c[L.hint.fg] },
    chip:        { ...box(L.chip), flexDirection: 'row', alignItems: 'baseline', gap: sp[L.chip.gap] },
    chipText:    { fontSize: ty[L.chip.size], fontWeight: w.medium, color: c[L.chip.fg] },
    chipTag:     { fontSize: ty[L.hint.size], color: c[L.hint.fg] },
    choice:      box(L.choice),
    choiceOn:    { borderColor: c[L.choice.onBorder] },
    choiceText:  { fontSize: ty[L.choice.size], color: c[L.choice.fg] },
    choiceTextOn: { fontWeight: w.medium },
    input:       { ...box(L.field), flexGrow: 1, fontSize: ty[L.field.size], backgroundColor: c[L.field.bg], color: c[L.field.fg] },
    cardName:    { fontSize: ty[L.name.size], fontWeight: w[L.name.weight], color: c[L.name.fg] },
  };
}

/**
 * A line in a circle's chat, from the one declaration (CHAT_LINE_LOOK, src/v2/uiParts.js) and the theme's tokens only:
 * the bubble, the small face beside someone else's line, the one grey line under it, a file in words, the day. The web
 * twin is the `.circle-view__bubble*` rules of circle.css over the `--chat-*` properties written from the same look.
 * Flat names, so the circle screen spreads them into its own styles.
 */
export function chatLineStyles(theme) {
  const c = theme.color, L = CHAT_LINE_LOOK;
  const size = (k) => theme.type[k];
  const lh = (k, lead = 'body') => Math.round(theme.type[k] * theme.leading[lead]);
  const face = theme.box[L.face.box];
  return {
    chatLine:        { flexDirection: 'row', alignItems: 'flex-end', gap: theme.space[L.face.gap], marginBottom: theme.space[L.list.between], maxWidth: `${L.bubble.maxWidthPct}%`, alignSelf: 'flex-start' },
    chatLineMine:    { alignSelf: 'flex-end' },
    chatLineConsent: { alignSelf: 'stretch', maxWidth: '100%' },
    chatLineCol:     { flexShrink: 1, minWidth: 0 },
    chatLineColMine: { alignItems: 'flex-end' },
    bubble:          { paddingVertical: theme.space[L.bubble.padY], paddingHorizontal: theme.space[L.bubble.padX], borderWidth: 1, borderColor: c[L.bubble.otherBorder], borderRadius: theme.radius[L.bubble.radius], backgroundColor: c[L.bubble.otherBg], alignSelf: 'flex-start' },
    bubbleMine:      { backgroundColor: c[L.bubble.mineBg], borderWidth: 0, alignSelf: 'flex-end' },
    bubbleConsent:   { alignSelf: 'stretch', backgroundColor: c.consentBg, borderWidth: 1.5, borderColor: c.accentInk, borderStyle: 'dashed' },
    bubbleSender:    { fontSize: size(L.sender.size), fontWeight: theme.weight[L.sender.weight], color: c[L.sender.fg], marginBottom: theme.space[L.sender.gap] },
    bubbleText:      { fontSize: size(L.bubble.size), lineHeight: lh(L.bubble.size, L.bubble.leading), color: c[L.bubble.fg] },
    chatFace:        { width: face, height: face, borderRadius: theme.radius[L.face.radius], borderWidth: 1, borderColor: c[L.face.ring], backgroundColor: c.paper2, alignItems: 'center', justifyContent: 'center', marginBottom: lh(L.foot.size) + theme.space[L.foot.gap] },
    chatFaceText:    { fontSize: size(L.face.textSize), fontWeight: theme.weight[L.face.weight], color: c[L.face.fg] },
    chatFoot:        { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.space[L.foot.gap], marginTop: theme.space[L.foot.gap] },
    chatFootEnd:     { justifyContent: 'flex-end' },
    chatFootText:    { fontSize: size(L.foot.size), lineHeight: lh(L.foot.size), color: c[L.foot.fg] },
    chatFileName:    { fontSize: size(L.bubble.size), fontWeight: theme.weight[L.file.nameWeight], color: c[L.bubble.fg] },
    chatFileKind:    { fontSize: size(L.file.kindSize), color: c[L.file.kindFg] },
    chatFileThumb:   { borderRadius: theme.radius[L.file.radius], marginBottom: theme.space[L.file.gap] },
    dayDivider:      { alignSelf: 'center', fontSize: size(L.day.size), color: c[L.day.fg], paddingVertical: theme.space[L.day.padY] },
  };
}

/**
 * "Find a setting", from the one declaration (SETTINGS_SEARCH_LOOK, src/v2/uiParts.js) and the theme's tokens only: the
 * field, the quiet no-match line, the brief mark on the row a result opens. Web twin: the `.cc-settings-search` rules
 * of circle.css over the `--settings-search-*` properties written from the same look.
 */
export function settingsSearchStyles(theme) {
  const c = theme.color, L = SETTINGS_SEARCH_LOOK;
  return {
    field: { fontSize: theme.type[L.field.size], color: c[L.field.fg], backgroundColor: c[L.field.bg], borderWidth: 1, borderColor: c[L.field.border],
      borderRadius: theme.radius[L.field.radius], paddingVertical: theme.space[L.field.padY], paddingHorizontal: theme.space[L.field.padX], marginBottom: theme.space[L.field.gap] },
    none: { fontSize: theme.type[L.none.size], color: c[L.none.fg], paddingVertical: theme.space[L.none.padY] },
    found: { backgroundColor: c[L.found.bg], borderRadius: theme.radius[L.found.radius] },
  };
}

/** Where a tab's page starts its first line: the persona and settings buttons' own top under the status bar, so the tab
 *  head (Parts.js `TabHead`) stands on their line. Every tab's page uses it as its paddingTop. */
export function tabPageTop(insetTop = 0) {
  return (Number(insetTop) || 0) + TAB_HEAD_PLACE.top;
}
