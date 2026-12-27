/** The phone's shared parts, their look: the header, the window, the section label, the row that opens something and
 *  the empty line and the short choice, from the one declaration (src/v2/uiParts.js) and the theme. Plain JS so a test can read it; painted
 *  by Parts.js and PartWindow.js. Web twin: the `.cc-header`, `.cc-tabs`, `.cc-window`, `.cc-label`, `.cc-row`, `.cc-empty` rules. */
import { SECTION_LABEL_LOOK, EMPTY_LINE_LOOK, SHORT_CHOICE_LOOK, MENU_ROW_TONE, CIRCLE_TABS_LOOK } from '../../../../basis/src/v2/uiParts.js';

export function partStyles(theme) {
  const c = theme.color;
  return {
    header: {
      box: { paddingTop: 8, paddingBottom: 12 },
      back: { alignSelf: 'flex-start', paddingVertical: 6 },
      backText: { fontSize: 14, color: c.inkSoft },
      row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
      title: { flex: 1, fontSize: 22, fontWeight: '700', color: c.ink },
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
    // the short choice (the fifth part): small round shapes, the chosen one in the primary's colours
    pick: {
      box: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4, marginBottom: 8 },
      one: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: c[SHORT_CHOICE_LOOK.off.border] },
      oneOn: { backgroundColor: c[SHORT_CHOICE_LOOK.on.bg], borderColor: c[SHORT_CHOICE_LOOK.on.border] },
      text: { fontSize: 13, color: c[SHORT_CHOICE_LOOK.off.fg] },
      textOn: { color: c[SHORT_CHOICE_LOOK.on.fg] },
    },
    empty: { fontSize: EMPTY_LINE_LOOK.size, fontStyle: EMPTY_LINE_LOOK.italic ? 'italic' : 'normal', color: c[EMPTY_LINE_LOOK.fg], marginVertical: 8 },
  };
}
