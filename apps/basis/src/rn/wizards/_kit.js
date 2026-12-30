/**
 * **Platform: RN** (uses react-native primitives).
 *
 * Shared RN primitives for basis wizards — mirror of
 * `src/web/wizards/_wizardKit.js` (2026-05-26).
 *
 * Each wizard imports its state machine from
 * `src/core/wizards/<name>State.js` (portable, already split per
 * ) and uses these primitives to render via RN. Same
 * component contracts as the web kit so the wizards stay
 * structurally aligned across surfaces.
 *
 * Why live in `apps/basis/`?  The basis-unifier
 * principle: wizards are chat-shell orchestration over substrate
 * apps (pinboard, contact-book, …).  They belong here next to the
 * state machine + web renderer, not in basis-mobile.  RN
 * apps that want to render the same wizards import from this
 * directory.
 *
 * Colours: the theme's own tokens (theme.js), never a palette of the kit's: the host passes its theme (`WizardTheme`),
 * the shared light theme stands in when it passes none. The buttons are the shared parts' (`BUTTON_LOOK`, src/v2/uiParts.js):
 * round, the primary in the theme's accent with its contrast on it, the others quiet (an ink edge).
 *
 * No hardcoded strings policy — callers MUST pass localised
 * strings.  Helpers don't reach into `t()` themselves.
 */
import React from 'react';

import { THEME } from '../../v2/theme.js';
import { BUTTON_LOOK, CLOSE_MARK } from '../../v2/uiParts.js';
import {
  View, Text, TextInput, TouchableOpacity, ActivityIndicator,
  StyleSheet,
} from 'react-native';

export function Steps({ labels, current }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.stepsRow} testID="wizard-steps">
      {labels.map((label, i) => {
        const stepNum  = i + 1;
        const isActive = stepNum === current;
        const isDone   = stepNum < current;
        return (
          <View key={label} style={styles.stepCell}>
            <View
              style={[
                styles.stepBubble,
                isActive && styles.stepBubbleActive,
                isDone   && styles.stepBubbleDone,
              ]}
            >
              <Text style={[
                styles.stepBubbleText,
                (isActive || isDone) && styles.stepBubbleTextActive,
              ]}>
                {stepNum}
              </Text>
            </View>
            <Text style={[styles.stepLabel, isActive && styles.stepLabelActive]}>
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function Body({ title, intro, children }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.body}>
      {title ? <Text style={styles.bodyTitle}>{title}</Text> : null}
      {intro ? <Text style={styles.bodyIntro}>{intro}</Text> : null}
      {children}
    </View>
  );
}

/**
 * THE KIT'S ONE TEXT INPUT: its text, placeholder and cursor from the theme, never from Android (whose app
 * theme paints an EditText's text black: the create-circle form's typed name was near-black on the dark field, walk
 * 2026-12-29). `lint-themed-inputs` fails any other raw TextInput in the shared RN screens.
 */
export function KitTextInput({ style, ...rest }) {
  const c = useWizardColors();
  return (
    <TextInput
      {...rest}
      placeholderTextColor={c.inkSoft}
      selectionColor={c.accent}
      style={[{ color: c.ink }, style]}
    />
  );
}

export function Field({ label, value, onChangeText, placeholder, monospace, hint, testID }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <KitTextInput
        style={[styles.fieldInput, monospace && styles.fieldInputMono]}
        value={value ?? ''}
        onChangeText={onChangeText}
        placeholder={placeholder}
        autoCorrect
        testID={testID}
      />
      {/* web's `appendField` has carried a `hint` since C1; mobile's had no slot for one, so any
          field whose NUMBER needs a sentence lost the sentence on mobile (invariant 2). */}
      {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

/**
 * A person's handle in a circle — the ONE field both wizards ask it with: joining (the handle you show there) and
 * creating (the founder's, when their profile has none). Its words, its monospace, and its suggestions row (shown only
 * when there is something to suggest) live here, so the two cannot drift.
 */
export function HandleField({ t, value, onChange, suggestions = [], label = null, hint = null, testID = 'wizard-handle' }) {
  const styles = makeStyles(useWizardColors());
  return (
    <>
      <Field
        label={label ?? t('circle.join.wizard.handle.label')}
        value={value}
        onChangeText={onChange}
        placeholder={t('circle.join.wizard.handle.placeholder')}
        hint={hint}
        testID={testID}
      />
      {suggestions.length ? (
        <>
          <Text style={styles.fieldLabel}>{t('circle.join.wizard.handle.suggestions')}</Text>
          <Chips items={suggestions} onPress={onChange} />
        </>
      ) : null}
    </>
  );
}

export function Textarea({ label, value, onChangeText, placeholder, rows = 4 }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <KitTextInput
        style={[styles.fieldInput, { height: rows * 24 }]}
        value={value ?? ''}
        onChangeText={onChangeText}
        placeholder={placeholder}
        multiline
        textAlignVertical="top"
      />
    </View>
  );
}

export function RadioGroup({ label, value, options, onChange, consequenceLabel }) {
  const styles = makeStyles(useWizardColors());
  // N2 — when an option carries a `consequence` string (callers attach it
  // via `attachConsequences`), show an ⓘ that toggles the note inline.
  const [openInfo, setOpenInfo] = React.useState(null);
  return (
    <View style={styles.fieldRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {options.map((opt) => {
        const checked = opt.id === value;
        const open = openInfo === opt.id;
        return (
          <View key={opt.id}>
            <View style={styles.radioOptionRow}>
              <TouchableOpacity
                onPress={() => onChange?.(opt.id)}
                style={styles.radioRow}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                testID={`wizard-radio-${opt.id}`}
              >
                <View style={[styles.radioCircle, checked && styles.radioCircleChecked]}>
                  {checked ? <View style={styles.radioInner} /> : null}
                </View>
                <Text style={styles.radioLabel}>{opt.label}</Text>
              </TouchableOpacity>
              {opt.consequence ? (
                <TouchableOpacity
                  onPress={() => setOpenInfo(open ? null : opt.id)}
                  accessibilityRole="button"
                  accessibilityLabel={consequenceLabel}
                  accessibilityState={{ expanded: open }}
                  testID={`wizard-radio-info-${opt.id}`}
                  hitSlop={8}
                >
                  <Text style={styles.radioInfoIcon}>ⓘ</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {opt.consequence && open ? (
              <Text style={styles.radioConsequence}>{opt.consequence}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export function Checkbox({ label, checked, onToggle, testID }) {
  const styles = makeStyles(useWizardColors());
  return (
    <TouchableOpacity
      onPress={() => onToggle?.(!checked)}
      style={styles.checkRow}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: !!checked }}
      testID={testID}
    >
      <View style={[styles.checkBox, checked && styles.checkBoxChecked]}>
        {checked ? <Text style={styles.checkMark}>✓</Text> : null}
      </View>
      <Text style={styles.checkLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

/** A fold: a line that opens the rest (the web `<details>`). Open or shut is the caller's state. */
export function Fold({ label, open, onToggle, children, testID }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.fieldRow}>
      <TouchableOpacity onPress={() => onToggle?.(!open)} accessibilityRole="button"
        accessibilityState={{ expanded: !!open }} testID={testID}>
        <Text style={styles.foldLabel}>{`${open ? '▾' : '▸'} ${label}`}</Text>
      </TouchableOpacity>
      {open ? children : null}
    </View>
  );
}

/** The step's one line, larger than an intro: what will happen when the step's button is pressed. */
export function Lead({ children, testID }) {
  const styles = makeStyles(useWizardColors());
  return <Text style={styles.joinAsLine} testID={testID}>{children}</Text>;
}

/** A plain sentence under a choice. */
export function Hint({ children }) {
  const styles = makeStyles(useWizardColors());
  return <Text style={styles.fieldHint}>{children}</Text>;
}

/** A small bordered button inside a step (the chip's look), for an act that is not the step's own. */
export function SmallButton({ label, onPress, testID }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.chipsRow}>
      <TouchableOpacity onPress={onPress} style={styles.chip} accessibilityRole="button" testID={testID}>
        <Text style={styles.chipText}>{label}</Text>
      </TouchableOpacity>
    </View>
  );
}

export function Chips({ items, onPress }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.chipsRow}>
      {items.map((it, i) => (
        <TouchableOpacity
          key={`${it}-${i}`}
          onPress={() => onPress?.(it)}
          style={styles.chip}
          accessibilityRole="button"
        >
          <Text style={styles.chipText}>{it}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export function ContextCard({ label, quoteText, placeholder }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.contextCard}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.contextQuote}>
        <Text style={styles.contextQuoteText}>
          {quoteText ?? placeholder ?? ''}
        </Text>
      </View>
    </View>
  );
}

export function Actions({ buttons }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.actionsRow}>
      {buttons.map((b, i) => {
        const isPrimary = b.kind === 'primary';
        return (
          <TouchableOpacity
            key={`${b.label}-${i}`}
            onPress={b.onPress}
            disabled={!!b.disabled}
            style={[
              styles.actionBtn,
              isPrimary ? styles.actionBtnPrimary : styles.actionBtnSecondary,
              b.disabled && styles.actionBtnDisabled,
            ]}
            accessibilityRole="button"
            testID={b.testID ?? `wizard-action-${b.label}`}
          >
            <Text
              style={[
                styles.actionBtnText,
                isPrimary ? styles.actionBtnTextPrimary : styles.actionBtnTextSecondary,
                b.disabled && styles.actionBtnTextDisabled,
              ]}
            >
              {b.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * A wizard window's head: its title left and the close mark right, as the shared window's (PartWindow, paintWindow);
 * the close mark is how it closes, so a step carries no Cancel of its own.
 */
export function WizardHead({ title, onClose, closeLabel, testID = 'wizard-head' }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.head} testID={testID}>
      <Text style={styles.headTitle} accessibilityRole="header">{title}</Text>
      <TouchableOpacity onPress={onClose} style={styles.headClose} hitSlop={8} accessibilityRole="button"
        accessibilityLabel={closeLabel} testID={`${testID}-close`}>
        <Text style={styles.headCloseText}>{CLOSE_MARK}</Text>
      </TouchableOpacity>
    </View>
  );
}

/** What a grey next button still needs, in a line above it; nothing when nothing is missing. */
export function Need({ children, testID = 'wizard-need' }) {
  const styles = makeStyles(useWizardColors());
  if (!children) return null;
  return <Text style={styles.need} testID={testID}>{children}</Text>;
}

export function ErrorBanner({ message }) {
  const styles = makeStyles(useWizardColors());
  if (!message) return null;
  return (
    <View style={styles.errorBanner} testID="wizard-error">
      <Text style={styles.errorBannerText}>{message}</Text>
    </View>
  );
}

export function Submitting({ visible, label }) {
  const styles = makeStyles(useWizardColors());
  if (!visible) return null;
  return (
    <View style={styles.submittingRow} testID="wizard-submitting">
      <ActivityIndicator size="small" />
      <Text style={styles.submittingLabel}>{label}</Text>
    </View>
  );
}

export function ReviewList({ items }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.reviewList}>
      {items.map((it, i) => (
        <View key={`${it.label}-${i}`} style={styles.reviewRow}>
          <Text style={styles.reviewLabel}>{it.label}</Text>
          <Text style={[
            styles.reviewValue,
            it.monospace && styles.reviewValueMono,
            it.pre && styles.reviewValuePre,
          ]}>
            {it.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function Warn({ children }) {
  const styles = makeStyles(useWizardColors());
  return (
    <View style={styles.warnBox}>
      <Text style={styles.warnText}>{children}</Text>
    </View>
  );
}

/**
 * The theme's colours, set by the shell: the host wraps the wizard in `WizardTheme` and the kit reads it, so the
 * dependency points from the shell into the shared tree, never the other way. Theming the container and not its
 * contents is worse than theming neither (the join sheet went dark with dark text on it, 2026-07-30): the sheet's own
 * styles read the same `themeColors`.
 */
const WizardThemeContext = React.createContext(THEME.color);

/** The theme's colours; the shared light theme's for a token the host's theme leaves out, or when it passes none. */
export function themeColors(theme) {
  return theme?.color ? { ...THEME.color, ...theme.color } : THEME.color;
}

/** Wrap a wizard so the kit's primitives follow the host's theme. */
export function WizardTheme({ theme, children }) {
  const value = React.useMemo(() => themeColors(theme), [theme]);
  return <WizardThemeContext.Provider value={value}>{children}</WizardThemeContext.Provider>;
}

/** The colours in force. Used by the kit's own components; exported for a wizard's local styles. */
export function useWizardColors() {
  return React.useContext(WizardThemeContext);
}

/** The kit's stylesheet, built from the theme's colours in force. See `WizardTheme`. */
function makeStyles(c) {
  return StyleSheet.create({
  stepsRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line,
  },
  stepCell: { alignItems: 'center', flex: 1 },
  stepBubble: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: c.line,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 4,
  },
  stepBubbleActive: { backgroundColor: c.accent },
  stepBubbleDone:   { backgroundColor: c.inkSoft },
  stepBubbleText:   { fontSize: 12, fontWeight: '700', color: c.inkSoft },
  stepBubbleTextActive: { color: c.accentContrast },
  stepLabel:        { fontSize: 11, color: c.inkSoft },
  stepLabelActive:  { color: c.ink, fontWeight: '600' },

  body:       { padding: 16, gap: 12 },
  bodyTitle:  { fontSize: 18, fontWeight: '700', color: c.ink },
  bodyIntro:  { fontSize: 13, color: c.inkSoft, lineHeight: 18 },

  fieldRow:    { gap: 6, marginTop: 4 },
  fieldLabel:  { fontSize: 12, color: c.inkSoft, fontWeight: '600' },
  fieldHint:   { fontSize: 11, color: c.inkSoft, lineHeight: 15, marginTop: 2 },
  foldLabel:   { fontSize: 13, color: c.accent, paddingVertical: 6 },
  joinAsLine:  { fontSize: 15, color: c.ink, lineHeight: 21, marginBottom: 8 },
  fieldInput: {
    borderWidth: 1, borderColor: c.line, borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 8, fontSize: 14,
    backgroundColor: c.card,
  },
  fieldInputMono: { fontFamily: 'monospace' },

  radioRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, gap: 8, flex: 1 },
  // N2 — option row holds the radio + the ⓘ button; the note sits below.
  radioOptionRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  radioInfoIcon:  { fontSize: 15, color: c.inkSoft, paddingHorizontal: 4 },
  radioConsequence: {
    fontSize: 12, lineHeight: 17, color: c.inkSoft,
    marginLeft: 28, marginBottom: 6, paddingLeft: 8,
    borderLeftWidth: 2, borderLeftColor: c.line,
  },
  radioCircle: {
    width: 18, height: 18, borderRadius: 9,
    borderWidth: 2, borderColor: c.inkSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  radioCircleChecked: { borderColor: c.accent },
  radioInner: {
    width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent,
  },
  radioLabel: { fontSize: 13, color: c.ink, flex: 1 },

  checkRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 8, gap: 10 },
  checkBox: {
    width: 18, height: 18, borderRadius: 4, borderWidth: 2,
    borderColor: c.inkSoft, alignItems: 'center', justifyContent: 'center',
    marginTop: 2,
  },
  checkBoxChecked: { backgroundColor: c.accent, borderColor: c.accent },
  checkMark: { color: c.accentContrast, fontSize: 12, fontWeight: '700' },
  checkLabel: { flex: 1, fontSize: 13, color: c.ink, lineHeight: 18 },

  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: {
    paddingHorizontal: 10, paddingVertical: 4,
    backgroundColor: c.paper2, borderRadius: 14,
  },
  chipText: { color: c.accentInk, fontSize: 12, fontWeight: '600' },

  contextCard: { padding: 10, backgroundColor: c.paper2, borderRadius: 8, gap: 4 },
  contextQuote: { borderLeftWidth: 3, borderLeftColor: c.accent, paddingLeft: 10 },
  contextQuoteText: { fontSize: 13, fontStyle: 'italic', color: c.ink },

  actionsRow: {
    flexDirection: 'row', justifyContent: 'flex-end',
    padding: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.line,
  },
  // the shared button look (BUTTON_LOOK): one round shape, the primary filled, the others quiet; grey while off
  actionBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: 'transparent' },
  actionBtnPrimary:   { backgroundColor: c[BUTTON_LOOK.primary.bg] },
  actionBtnSecondary: { backgroundColor: 'transparent', borderColor: c[BUTTON_LOOK.quiet.border] },
  actionBtnDisabled:  { opacity: 0.5 },
  actionBtnText:      { fontSize: 14, fontWeight: '700' },
  actionBtnTextPrimary:   { color: c[BUTTON_LOOK.primary.fg] },
  actionBtnTextSecondary: { color: c[BUTTON_LOOK.quiet.fg] },
  actionBtnTextDisabled:  {},

  errorBanner: {
    backgroundColor: c.dangerBg, padding: 10, borderRadius: 8,
    borderWidth: 1, borderColor: c.danger, marginTop: 8,
  },
  errorBannerText: { fontSize: 13, color: c.danger },

  submittingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  submittingLabel: { fontSize: 13, color: c.inkSoft },

  reviewList:  { gap: 6, marginTop: 4 },
  reviewRow:   { gap: 2 },
  reviewLabel: { fontSize: 11, color: c.inkSoft, fontWeight: '600' },
  reviewValue: { fontSize: 14, color: c.ink },
  reviewValueMono: { fontFamily: 'monospace', fontSize: 12 },
  reviewValuePre:  { fontFamily: 'monospace', fontSize: 13 },

  warnBox: {
    backgroundColor: c.amberBg, padding: 10, borderRadius: 8,
    borderWidth: 1, borderColor: c.amber, marginTop: 8,
  },
  warnText: { fontSize: 12, color: c.ink },

  head:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, gap: 12 },
  headTitle: { flex: 1, fontSize: THEME.type.lead, fontWeight: '700', color: c.ink },
  headClose: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  headCloseText: { fontSize: 16, color: c.inkSoft },
  need:      { fontSize: 13, color: c.inkSoft, textAlign: 'right', paddingHorizontal: 12, paddingTop: 10 },
  });
}

